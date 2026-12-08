// =========================================================================
// เครื่องคำนวณราคา — ตรรกะกลาง (ใช้ทั้งหน้าคำนวณ + ตอนบันทึกใบเสนอราคา)
// สูตร: ราคาต่อตัว(ตามจำนวน) + ออปชันต่อตัว  → × จำนวน  + ค่าไซส์ใหญ่  − ส่วนลด
// =========================================================================
import type {
  PricingProduct,
  PricingTier,
  PricingSizeSurcharge,
  PricingAddon,
  QuotationItem,
} from "@/lib/types/database";

export type PricingConfig = {
  products: (PricingProduct & { tiers: PricingTier[] })[];
  sizes: PricingSizeSurcharge[];
  addons: PricingAddon[];
};

export type QuoteInput = {
  productId: string | null;
  /** ราคาต่อตัวที่กรอกเอง (ทับ tier) — ใช้เวลาไม่มี product/อยากตั้งเอง */
  manualUnitPrice?: number | null;
  productNameOverride?: string | null;
  quantity: number;
  addonIds: string[];
  /** จำนวนเสื้อไซส์ใหญ่แต่ละไซส์ เช่น { "3XL": 2, "4XL": 1 } */
  sizeCounts: Record<string, number>;
  discount: number;
  depositPct: number;
};

export type QuoteResult = {
  productName: string;
  quantity: number;
  unitBase: number; // ราคาต่อตัวฐาน (จาก tier/manual)
  addonPerPiece: number;
  unitWithAddon: number; // ต่อตัว รวมออปชัน
  items: QuotationItem[]; // รายการย่อยสำหรับใบเสนอราคา
  baseSubtotal: number;
  addonSubtotal: number;
  sizeSurchargeTotal: number;
  subtotal: number;
  discount: number;
  total: number;
  depositPct: number;
  depositAmount: number;
  remaining: number;
  /** tier ที่ match (ไว้โชว์ช่วงถัดไปให้เห็นราคาถูกลง) */
  matchedTier: PricingTier | null;
  nextTier: PricingTier | null;
};

/** หา tier ที่ครอบจำนวนนี้ (min_qty..max_qty); ถ้าเกินทุกช่วง ใช้ช่วงสูงสุด */
export function tierForQty(tiers: PricingTier[], qty: number): PricingTier | null {
  if (!tiers.length) return null;
  const sorted = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  for (const t of sorted) {
    const lo = t.min_qty;
    const hi = t.max_qty ?? Infinity;
    if (qty >= lo && qty <= hi) return t;
  }
  // น้อยกว่าช่วงแรก → ใช้ช่วงแรก; มากกว่าช่วงท้าย → ใช้ช่วงท้าย
  if (qty < sorted[0].min_qty) return sorted[0];
  return sorted[sorted.length - 1];
}

/** tier ถัดไป (จำนวนมากขึ้น ราคาถูกลง) ไว้โชว์ "สั่งเพิ่มอีก N ตัว เหลือ ฿X/ตัว" */
function nextCheaperTier(tiers: PricingTier[], current: PricingTier | null): PricingTier | null {
  if (!current) return null;
  const sorted = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  const idx = sorted.findIndex((t) => t.id === current.id);
  for (let i = idx + 1; i < sorted.length; i++) {
    if (sorted[i].unit_price < current.unit_price) return sorted[i];
  }
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function calcQuote(input: QuoteInput, config: PricingConfig): QuoteResult {
  const qty = Math.max(0, Math.floor(input.quantity || 0));
  const product = input.productId
    ? config.products.find((p) => p.id === input.productId) ?? null
    : null;

  const matchedTier = product ? tierForQty(product.tiers, qty) : null;
  const nextTier = product ? nextCheaperTier(product.tiers, matchedTier) : null;

  const unitBase = round2(
    input.manualUnitPrice != null && input.manualUnitPrice > 0
      ? input.manualUnitPrice
      : matchedTier?.unit_price ?? 0,
  );

  const selectedAddons = config.addons.filter((a) => input.addonIds.includes(a.id));
  const addonPerPiece = round2(selectedAddons.reduce((s, a) => s + Number(a.price), 0));
  const unitWithAddon = round2(unitBase + addonPerPiece);

  const baseSubtotal = round2(unitBase * qty);
  const addonSubtotal = round2(addonPerPiece * qty);

  // ค่าไซส์ใหญ่ — ต่อตัวตามจำนวนไซส์ที่ระบุ
  let sizeSurchargeTotal = 0;
  const sizeLines: QuotationItem[] = [];
  for (const sz of config.sizes) {
    const count = Math.max(0, Math.floor(input.sizeCounts?.[sz.size] || 0));
    if (count > 0 && Number(sz.surcharge) > 0) {
      const amount = round2(Number(sz.surcharge) * count);
      sizeSurchargeTotal += amount;
      sizeLines.push({ label: `ไซส์ ${sz.size} (+฿${Number(sz.surcharge)}/ตัว)`, qty: count, unit: Number(sz.surcharge), amount });
    }
  }
  sizeSurchargeTotal = round2(sizeSurchargeTotal);

  const subtotal = round2(baseSubtotal + addonSubtotal + sizeSurchargeTotal);
  const discount = round2(Math.max(0, input.discount || 0));
  const total = round2(Math.max(0, subtotal - discount));
  const depositPct = Math.max(0, Math.min(100, input.depositPct || 0));
  const depositAmount = round2((total * depositPct) / 100);
  const remaining = round2(total - depositAmount);

  const productName = (input.productNameOverride?.trim() || product?.name || "สินค้า").trim();

  // รายการย่อยสำหรับใบเสนอราคา
  const items: QuotationItem[] = [];
  items.push({ label: productName, qty, unit: unitBase, amount: baseSubtotal });
  for (const a of selectedAddons) {
    items.push({ label: a.name, qty, unit: Number(a.price), amount: round2(Number(a.price) * qty) });
  }
  items.push(...sizeLines);

  return {
    productName,
    quantity: qty,
    unitBase,
    addonPerPiece,
    unitWithAddon,
    items,
    baseSubtotal,
    addonSubtotal,
    sizeSurchargeTotal,
    subtotal,
    discount,
    total,
    depositPct,
    depositAmount,
    remaining,
    matchedTier,
    nextTier,
  };
}
