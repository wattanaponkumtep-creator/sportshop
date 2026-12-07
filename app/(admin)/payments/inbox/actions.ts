"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { recomputePaymentTypes } from "@/app/(admin)/jobs/payment-actions";
import { getOpenJobsWithRemaining, type OpenJob } from "@/lib/jobs/suggest-slip-job";

const baht = (n: number) => n.toLocaleString("th-TH");

function revalidateAll(jobId?: string) {
  revalidatePath("/payments/inbox");
  revalidatePath("/jobs");
  revalidatePath("/reports");
  revalidatePath("/reports/receivables");
  revalidatePath("/dashboard");
  if (jobId) revalidatePath(`/jobs/${jobId}`);
}

const confirmSchema = z.object({
  candidate_id: z.string().uuid(),
  job_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  amount: z.coerce.number().min(0.01, "จำนวนเงินต้องมากกว่า 0"),
  remember_line: z.coerce.boolean().optional(),
  line_display_name: z.string().trim().optional().nullable(),
});

export type ConfirmSlipInput = z.input<typeof confirmSchema>;

export async function confirmSlip(input: ConfirmSlipInput) {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  }
  const { candidate_id, job_id, customer_id, amount, remember_line, line_display_name } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: candidate } = await supabase
    .from("slip_candidates")
    .select("id, status, line_user_id, image_path, bank, transferred_at")
    .eq("id", candidate_id)
    .maybeSingle();

  const cand = candidate as {
    id: string;
    status: string;
    line_user_id: string | null;
    image_path: string | null;
    bank: string | null;
    transferred_at: string | null;
  } | null;

  if (!cand) return { ok: false as const, error: "ไม่พบรายการสลิป" };
  if (cand.status === "confirmed") return { ok: false as const, error: "สลิปนี้ยืนยันไปแล้ว" };

  // ผูก LINE กับลูกค้า (ครั้งแรก) → ครั้งต่อไปจับคู่เอง
  if (remember_line && cand.line_user_id) {
    const { data: existing } = await supabase
      .from("customer_channels")
      .select("id")
      .eq("channel_type", "line_oa")
      .eq("external_id", cand.line_user_id)
      .maybeSingle();
    if (!existing) {
      await supabase.from("customer_channels").insert({
        customer_id,
        channel_type: "line_oa",
        external_id: cand.line_user_id,
        display_name: line_display_name || null,
      });
      // backfill events + สลิปที่ยังค้างของ LINE คนนี้
      await supabase
        .from("line_webhook_events")
        .update({ customer_id, linked_at: new Date().toISOString() })
        .eq("line_user_id", cand.line_user_id)
        .is("customer_id", null);
      await supabase
        .from("slip_candidates")
        .update({ customer_id })
        .eq("line_user_id", cand.line_user_id)
        .is("customer_id", null);
    }
  }

  // สร้างรายการรับเงิน (type ชั่วคราว — recompute จะกำหนดมัดจำ/ชำระเต็มให้ถูก)
  const note = cand.bank ? `จาก LINE · ${cand.bank}` : "จาก LINE";
  const { data: payment, error: payError } = await supabase
    .from("payments")
    .insert({
      job_id,
      type: "deposit",
      amount,
      slip_path: cand.image_path,
      paid_at: cand.transferred_at || new Date().toISOString(),
      note,
      recorded_by: user?.id ?? null,
    })
    .select("id")
    .maybeSingle();

  if (payError) return { ok: false as const, error: payError.message };
  const paymentId = (payment as { id: string } | null)?.id ?? null;

  await recomputePaymentTypes(job_id);

  const { error: updError } = await supabase
    .from("slip_candidates")
    .update({
      status: "confirmed",
      customer_id,
      amount,
      payment_id: paymentId,
      decided_by: user?.id ?? null,
      decided_at: new Date().toISOString(),
    })
    .eq("id", candidate_id);
  if (updError) return { ok: false as const, error: updError.message };

  await supabase.from("job_timeline").insert({
    job_id,
    event_type: "payment",
    description: `รับเงินจากสลิป LINE ${baht(amount)} บาท`,
    actor_id: user?.id ?? null,
  });

  revalidateAll(job_id);
  return { ok: true as const };
}

export async function rejectSlip(candidateId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("slip_candidates")
    .update({ status: "rejected", decided_by: user?.id ?? null, decided_at: new Date().toISOString() })
    .eq("id", candidateId);
  if (error) return { ok: false as const, error: error.message };
  revalidateAll();
  return { ok: true as const };
}

// ย้อนกลับมาที่ "รอยืนยัน" (เผื่อ AI ตัดเป็น not_slip / ถูก reject ผิด)
export async function restoreSlip(candidateId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("slip_candidates")
    .update({ status: "pending", decided_by: null, decided_at: null })
    .eq("id", candidateId);
  if (error) return { ok: false as const, error: error.message };
  revalidateAll();
  return { ok: true as const };
}

export async function getOpenJobsForCustomer(customerId: string): Promise<OpenJob[]> {
  if (!customerId) return [];
  const supabase = await createClient();
  return getOpenJobsWithRemaining(supabase, customerId);
}
