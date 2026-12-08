"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getPricingConfig } from "@/lib/pricing/data";
import { calcQuote } from "@/lib/pricing/calc";

const quoteSchema = z.object({
  customer_name: z.string().trim().min(1, "กรุณาใส่ชื่อลูกค้า/ทีม"),
  customer_phone: z.string().trim().optional().nullable(),
  product_id: z.string().uuid().optional().nullable(),
  product_name_override: z.string().trim().optional().nullable(),
  manual_unit_price: z.coerce.number().min(0).optional().nullable(),
  quantity: z.coerce.number().int().min(0).default(0),
  addon_ids: z.array(z.string().uuid()).default([]),
  size_counts: z.record(z.string(), z.coerce.number().int().min(0)).default({}),
  discount: z.coerce.number().min(0).default(0),
  deposit_pct: z.coerce.number().min(0).max(100).default(50),
  note: z.string().trim().optional().nullable(),
  valid_until: z.string().trim().optional().nullable(),
});

export type CreateQuoteInput = z.input<typeof quoteSchema>;

export async function createQuotation(input: CreateQuoteInput) {
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  }
  const d = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // คำนวณใหม่ฝั่งเซิร์ฟเวอร์ (ไม่เชื่อยอดจากฝั่ง client)
  const config = await getPricingConfig();
  const result = calcQuote(
    {
      productId: d.product_id ?? null,
      manualUnitPrice: d.manual_unit_price ?? null,
      productNameOverride: d.product_name_override ?? null,
      quantity: d.quantity,
      addonIds: d.addon_ids,
      sizeCounts: d.size_counts,
      discount: d.discount,
      depositPct: d.deposit_pct,
    },
    config,
  );

  // ผูกลูกค้าเดิมถ้าชื่อตรง (ไม่สร้างใหม่ตอนนี้ — สร้างตอนแปลงเป็นงาน)
  const { data: existingCust } = await supabase
    .from("customers")
    .select("id")
    .ilike("name", d.customer_name.trim())
    .limit(1)
    .maybeSingle();

  const { data: quote, error } = await supabase
    .from("quotations")
    .insert({
      customer_name: d.customer_name.trim(),
      customer_phone: d.customer_phone?.trim() || null,
      customer_id: (existingCust as { id: string } | null)?.id ?? null,
      product_name: result.productName,
      quantity: result.quantity,
      unit_price: result.unitBase,
      items: result.items,
      subtotal: result.subtotal,
      discount: result.discount,
      total: result.total,
      deposit_pct: result.depositPct,
      deposit_amount: result.depositAmount,
      note: d.note?.trim() || null,
      valid_until: d.valid_until || null,
      status: "draft",
      created_by: user?.id ?? null,
    } as never)
    .select("id")
    .single();

  if (error || !quote) {
    return { ok: false as const, error: error?.message ?? "บันทึกใบเสนอราคาไม่สำเร็จ" };
  }

  revalidatePath("/quotations");
  redirect(`/quotations/${(quote as { id: string }).id}`);
}

export async function setQuotationStatus(id: string, status: "draft" | "sent" | "accepted" | "expired" | "cancelled") {
  const supabase = await createClient();
  const { error } = await supabase.from("quotations").update({ status } as never).eq("id", id);
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/quotations/${id}`);
  revalidatePath("/quotations");
  return { ok: true as const };
}

export async function deleteQuotation(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("quotations").delete().eq("id", id);
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/quotations");
  redirect("/quotations");
}

/** แปลงใบเสนอราคา → เปิด JOB (ตั้งราคาขาย = ยอดรวมในใบเสนอราคา) */
export async function convertQuotationToJob(id: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: q } = await supabase.from("quotations").select("*").eq("id", id).maybeSingle();
  if (!q) return { ok: false as const, error: "ไม่พบใบเสนอราคา" };
  const quote = q as {
    id: string; customer_name: string; customer_phone: string | null; customer_id: string | null;
    product_name: string; quantity: number; total: number; quote_code: string; converted_job_id: string | null;
  };

  if (quote.converted_job_id) {
    redirect(`/jobs/${quote.converted_job_id}`);
  }

  // หา/สร้างลูกค้า
  let customerId = quote.customer_id;
  if (!customerId) {
    const { data: existing } = await supabase
      .from("customers")
      .select("id")
      .ilike("name", quote.customer_name.trim())
      .limit(1)
      .maybeSingle();
    if (existing) {
      customerId = (existing as { id: string }).id;
    } else {
      const { data: newCust, error: custErr } = await supabase
        .from("customers")
        .insert({
          name: quote.customer_name.trim(),
          phone: quote.customer_phone?.trim() || null,
          primary_channel: quote.customer_phone ? "phone" : "other",
          created_by: user?.id ?? null,
        } as never)
        .select("id")
        .single();
      if (custErr || !newCust) return { ok: false as const, error: custErr?.message ?? "สร้างลูกค้าไม่สำเร็จ" };
      customerId = (newCust as { id: string }).id;
    }
  }

  const { data: job, error: jobErr } = await supabase
    .from("jobs")
    .insert({
      customer_id: customerId,
      job_label: `${quote.product_name} ${quote.quantity} ตัว`,
      product_type: quote.product_name,
      quantity: quote.quantity,
      sale_price: quote.total,
      note: `จากใบเสนอราคา ${quote.quote_code}`,
      created_by: user?.id ?? null,
    } as never)
    .select("id")
    .single();

  if (jobErr || !job) return { ok: false as const, error: jobErr?.message ?? "เปิดงานไม่สำเร็จ" };
  const jobId = (job as { id: string }).id;

  await supabase
    .from("quotations")
    .update({ status: "converted", converted_job_id: jobId, customer_id: customerId } as never)
    .eq("id", id);

  revalidatePath("/quotations");
  revalidatePath("/jobs");
  redirect(`/jobs/${jobId}`);
}
