"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const ok = { ok: true as const };
function fail(error: string) {
  return { ok: false as const, error };
}
function revalidate() {
  revalidatePath("/settings/pricing");
  revalidatePath("/pricing");
}

// ---------- ประเภทสินค้า + ช่วงราคา ----------
const productSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(1, "ใส่ชื่อแบบเสื้อ"),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
  tiers: z
    .array(
      z.object({
        min_qty: z.coerce.number().int().min(1),
        max_qty: z.coerce.number().int().nullable(),
        unit_price: z.coerce.number().min(0),
      }),
    )
    .default([]),
});

export type SaveProductInput = z.input<typeof productSchema>;

/** บันทึกแบบเสื้อ 1 รายการ พร้อมช่วงราคาทั้งหมด (แทนที่ของเดิม) */
export async function saveProduct(input: SaveProductInput) {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง");
  const d = parsed.data;
  const supabase = await createClient();

  let productId = d.id ?? null;
  if (productId) {
    const { error } = await supabase
      .from("pricing_products")
      .update({ name: d.name, is_active: d.is_active, sort_order: d.sort_order } as never)
      .eq("id", productId);
    if (error) return fail(error.message);
  } else {
    const { data: created, error } = await supabase
      .from("pricing_products")
      .insert({ name: d.name, is_active: d.is_active, sort_order: d.sort_order } as never)
      .select("id")
      .single();
    if (error || !created) return fail(error?.message ?? "สร้างไม่สำเร็จ");
    productId = (created as { id: string }).id;
  }

  // แทนที่ช่วงราคาทั้งหมด
  await supabase.from("pricing_tiers").delete().eq("product_id", productId);
  if (d.tiers.length > 0) {
    const rows = d.tiers.map((t, i) => ({
      product_id: productId,
      min_qty: t.min_qty,
      max_qty: t.max_qty,
      unit_price: t.unit_price,
      sort_order: i + 1,
    }));
    const { error } = await supabase.from("pricing_tiers").insert(rows as never);
    if (error) return fail(error.message);
  }

  revalidate();
  return ok;
}

export async function deleteProduct(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("pricing_products").delete().eq("id", id);
  if (error) return fail(error.message);
  revalidate();
  return ok;
}

// ---------- ค่าไซส์ใหญ่ (แทนที่ทั้งชุด) ----------
const sizesSchema = z.array(
  z.object({ size: z.string().trim().min(1), surcharge: z.coerce.number().min(0) }),
);

export async function saveSizeSurcharges(input: z.input<typeof sizesSchema>) {
  const parsed = sizesSchema.safeParse(input);
  if (!parsed.success) return fail("ข้อมูลไซส์ไม่ถูกต้อง");
  const supabase = await createClient();
  const { error: delErr } = await supabase.from("pricing_size_surcharges").delete().not("id", "is", null);
  if (delErr) return fail(delErr.message);
  if (parsed.data.length > 0) {
    const rows = parsed.data.map((s, i) => ({ size: s.size.toUpperCase(), surcharge: s.surcharge, sort_order: i + 1 }));
    const { error } = await supabase.from("pricing_size_surcharges").insert(rows as never);
    if (error) return fail(error.message);
  }
  revalidate();
  return ok;
}

// ---------- ออปชันเสริม (แทนที่ทั้งชุด) ----------
const addonsSchema = z.array(
  z.object({ name: z.string().trim().min(1), price: z.coerce.number().min(0), is_active: z.boolean().default(true) }),
);

export async function saveAddons(input: z.input<typeof addonsSchema>) {
  const parsed = addonsSchema.safeParse(input);
  if (!parsed.success) return fail("ข้อมูลออปชันไม่ถูกต้อง");
  const supabase = await createClient();
  const { error: delErr } = await supabase.from("pricing_addons").delete().not("id", "is", null);
  if (delErr) return fail(delErr.message);
  if (parsed.data.length > 0) {
    const rows = parsed.data.map((a, i) => ({ name: a.name, price: a.price, is_active: a.is_active, sort_order: i + 1 }));
    const { error } = await supabase.from("pricing_addons").insert(rows as never);
    if (error) return fail(error.message);
  }
  revalidate();
  return ok;
}

// ---------- มัดจำเริ่มต้น ----------
export async function saveDefaultDeposit(pct: number) {
  const clean = Math.max(0, Math.min(100, Number(pct) || 0));
  const supabase = await createClient();
  const { error } = await supabase.from("shop_info").update({ default_deposit_pct: clean } as never).eq("id", 1);
  if (error) return fail(error.message);
  revalidate();
  return ok;
}
