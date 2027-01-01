"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { after } from "next/server";
import { notifyApprovals } from "@/lib/approvals/store";
import { createClient } from "@/lib/supabase/server";
import { r2PublicUrl, r2Delete } from "@/lib/storage/r2";
import { netAmount } from "@/lib/jobs/payment-status";

const baht = (n: number) => n.toLocaleString("th-TH");

// revalidate ทุกหน้าที่โชว์สถานะเงิน
function revalidatePayments(jobId: string) {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/reports");
  revalidatePath("/reports/receivables");
  revalidatePath("/dashboard");
}

const paymentSchema = z.object({
  amount: z.coerce.number().min(0.01, "จำนวนเงินต้องมากกว่า 0"),
  is_refund: z.coerce.boolean().optional(),
  slip_path: z.string().trim().optional().nullable(),
  paid_at: z.string().trim().optional().nullable(),
  note: z.string().trim().optional().nullable(),
});

export type PaymentInput = z.input<typeof paymentSchema>;

// ---------- กำหนดประเภท (มัดจำ/ชำระเต็ม) อัตโนมัติจากยอด ----------
// รายการที่ไม่ใช่ refund ซึ่งทำให้ยอดสะสม ≥ ยอดสุทธิ = 'full', ก่อนหน้านั้น = 'deposit'
export async function recomputePaymentTypes(jobId: string) {
  const supabase = await createClient();

  const { data: job } = await supabase
    .from("jobs")
    .select("sale_price, discount, customer_shipping_fee")
    .eq("id", jobId)
    .maybeSingle();
  const net = netAmount((job ?? {}) as { sale_price?: number; discount?: number; customer_shipping_fee?: number });

  const { data: rows } = await supabase
    .from("payments")
    .select("id, type, amount, paid_at, created_at")
    .eq("job_id", jobId)
    .order("paid_at", { ascending: true })
    .order("created_at", { ascending: true });

  const pays = (rows ?? []) as { id: string; type: string; amount: number; paid_at: string; created_at: string }[];

  let cumulative = 0;
  for (const p of pays) {
    if (p.type === "refund") {
      cumulative -= Number(p.amount);
      continue;
    }
    cumulative += Number(p.amount);
    const desired = cumulative >= net ? "full" : "deposit";
    if (p.type !== desired) {
      await supabase.from("payments").update({ type: desired }).eq("id", p.id);
    }
  }
}

export async function addPayment(jobId: string, input: PaymentInput) {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  }
  const { amount, is_refund, slip_path, paid_at, note } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // insert ด้วย type ชั่วคราว แล้ว recompute จะแก้ให้ถูก
  const { error } = await supabase.from("payments").insert({
    job_id: jobId,
    type: is_refund ? "refund" : "deposit",
    amount,
    slip_path: slip_path || null,
    paid_at: paid_at || new Date().toISOString(),
    note: note || null,
    recorded_by: user?.id ?? null,
  });
  if (error) return { ok: false as const, error: error.message };

  if (!is_refund) await recomputePaymentTypes(jobId);

  // ข้อความ timeline ตามสถานะหลังบันทึก
  let description: string;
  if (is_refund) {
    description = `คืนเงิน ${baht(amount)} บาท`;
  } else {
    const net = await jobNet(supabase, jobId);
    const paid = await jobPaid(supabase, jobId);
    description =
      paid >= net && net > 0
        ? `รับเงินครบ ${baht(paid)} บาท`
        : `รับเงิน ${baht(amount)} บาท (คงเหลือ ${baht(Math.max(0, net - paid))} บาท)`;
  }
  await supabase.from("job_timeline").insert({
    job_id: jobId,
    event_type: "payment",
    description,
    actor_id: user?.id ?? null,
  });

  revalidatePayments(jobId);
  after(() => notifyApprovals(jobId));
  return { ok: true as const };
}

export async function updatePayment(paymentId: string, jobId: string, input: PaymentInput) {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  }
  const { amount, is_refund, slip_path, paid_at, note } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: old } = await supabase
    .from("payments")
    .select("amount, slip_path")
    .eq("id", paymentId)
    .maybeSingle();
  const oldAmount = Number(old?.amount ?? 0);

  // ถ้าเปลี่ยนสลิปเป็นไฟล์ใหม่ ลบไฟล์เก่าใน R2
  const slipChanged = slip_path !== undefined && slip_path !== old?.slip_path;
  if (slipChanged && old?.slip_path) {
    await r2Delete([old.slip_path]);
  }

  const update: Record<string, unknown> = {
    amount,
    type: is_refund ? "refund" : "deposit", // recompute จะแก้ให้ถูกถ้าไม่ใช่ refund
    paid_at: paid_at || new Date().toISOString(),
    note: note || null,
  };
  if (slip_path !== undefined) update.slip_path = slip_path || null;

  const { error } = await supabase.from("payments").update(update).eq("id", paymentId);
  if (error) return { ok: false as const, error: error.message };

  await recomputePaymentTypes(jobId);

  await supabase.from("job_timeline").insert({
    job_id: jobId,
    event_type: "payment",
    description:
      oldAmount !== amount
        ? `แก้ไขรายการรับเงิน ${baht(oldAmount)} → ${baht(amount)} บาท`
        : `แก้ไขรายการรับเงิน ${baht(amount)} บาท`,
    actor_id: user?.id ?? null,
  });

  revalidatePayments(jobId);
  after(() => notifyApprovals(jobId));
  return { ok: true as const };
}

export async function deletePayment(paymentId: string, jobId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: payment } = await supabase
    .from("payments")
    .select("slip_path, amount")
    .eq("id", paymentId)
    .maybeSingle();

  if (payment?.slip_path) {
    await r2Delete([payment.slip_path]);
  }

  const { error } = await supabase.from("payments").delete().eq("id", paymentId);
  if (error) return { ok: false as const, error: error.message };

  await recomputePaymentTypes(jobId);

  await supabase.from("job_timeline").insert({
    job_id: jobId,
    event_type: "payment",
    description: `ลบรายการรับเงิน ${baht(Number(payment?.amount ?? 0))} บาท`,
    actor_id: user?.id ?? null,
  });

  revalidatePayments(jobId);
  return { ok: true as const };
}

async function jobNet(
  supabase: Awaited<ReturnType<typeof createClient>>,
  jobId: string,
): Promise<number> {
  const { data } = await supabase
    .from("jobs")
    .select("sale_price, discount, customer_shipping_fee")
    .eq("id", jobId)
    .maybeSingle();
  return netAmount((data ?? {}) as { sale_price?: number; discount?: number; customer_shipping_fee?: number });
}

async function jobPaid(
  supabase: Awaited<ReturnType<typeof createClient>>,
  jobId: string,
): Promise<number> {
  const { data } = await supabase.from("payments").select("type, amount").eq("job_id", jobId);
  return ((data ?? []) as { type: string; amount: number }[]).reduce(
    (s, p) => s + (p.type === "refund" ? -Number(p.amount) : Number(p.amount)),
    0,
  );
}

export async function updateJobDiscount(jobId: string, discount: number, note?: string | null) {
  if (!Number.isFinite(discount) || discount < 0) {
    return { ok: false as const, error: "ส่วนลดต้องเป็นเลขบวก (≥ 0)" };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const value = Math.round(discount * 100) / 100;

  const { error } = await supabase
    .from("jobs")
    .update({ discount: value })
    .eq("id", jobId);
  if (error) return { ok: false as const, error: error.message };

  await supabase.from("job_timeline").insert({
    job_id: jobId,
    event_type: "discount_changed",
    description: value > 0
      ? `ตั้งส่วนลด ${baht(value)} บาท${note ? ` (${note})` : ""}`
      : "ลบส่วนลด",
    actor_id: user?.id ?? null,
  });

  // ส่วนลดเปลี่ยน net → ประเภทการชำระอาจเปลี่ยน
  await recomputePaymentTypes(jobId);
  revalidatePayments(jobId);
  return { ok: true as const };
}

export async function createSignedSlipUrl(slipPath: string) {
  return { ok: true as const, url: r2PublicUrl(slipPath) };
}
