import { createClient } from "@/lib/supabase/server";
import type { PricingProduct, PricingTier, PricingSizeSurcharge, PricingAddon } from "@/lib/types/database";
import type { PricingConfig } from "@/lib/pricing/calc";

/** โหลดชุดราคาทั้งหมด (ประเภท + ช่วงราคา + ไซส์ + ออปชัน) สำหรับหน้าแอดมิน */
export async function getPricingConfig(opts?: { activeOnly?: boolean }): Promise<PricingConfig> {
  const supabase = await createClient();
  const [products, tiers, sizes, addons] = await Promise.all([
    supabase.from("pricing_products").select("*").order("sort_order"),
    supabase.from("pricing_tiers").select("*").order("sort_order"),
    supabase.from("pricing_size_surcharges").select("*").order("sort_order"),
    supabase.from("pricing_addons").select("*").order("sort_order"),
  ]);

  const tiersByProduct = new Map<string, PricingTier[]>();
  for (const t of (tiers.data ?? []) as PricingTier[]) {
    const arr = tiersByProduct.get(t.product_id) ?? [];
    arr.push(t);
    tiersByProduct.set(t.product_id, arr);
  }

  let productRows = (products.data ?? []) as PricingProduct[];
  if (opts?.activeOnly) productRows = productRows.filter((p) => p.is_active);

  return {
    products: productRows.map((p) => ({ ...p, tiers: tiersByProduct.get(p.id) ?? [] })),
    sizes: (sizes.data ?? []) as PricingSizeSurcharge[],
    addons: ((addons.data ?? []) as PricingAddon[]).filter((a) => !opts?.activeOnly || a.is_active),
  };
}
