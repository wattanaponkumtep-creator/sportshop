// ตัวช่วยสร้าง "รายการสินค้า + ราคา" สำหรับแจ้งลูกค้า (ใช้ร่วมหลายหน้า)

export type BillLineInput = {
  product_type: string | null;
  collar_type: string | null;
  description: string | null;
  quantity: number;
  unit_sale_price: number;
};

export type BillItem = {
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

/**
 * สร้างรายการสินค้าจาก line items
 * ถ้าไม่มี line items → ใช้ fallback (ทั้งออเดอร์เป็น 1 บรรทัด)
 */
export function buildBillItems(
  lineItems: BillLineInput[] | null | undefined,
  fallback?: { name: string; quantity: number; total: number },
): { items: BillItem[]; total: number } {
  const valid = (lineItems ?? []).filter((it) => (it.quantity ?? 0) > 0);

  if (valid.length > 0) {
    const items: BillItem[] = valid.map((it) => {
      const name =
        [it.product_type, it.collar_type].filter((s) => s && s.trim()).join(" ") ||
        (it.description ?? "").trim() ||
        "รายการ";
      const unit = Number(it.unit_sale_price || 0);
      return { name, quantity: it.quantity, unitPrice: unit, subtotal: it.quantity * unit };
    });
    return { items, total: items.reduce((s, i) => s + i.subtotal, 0) };
  }

  if (fallback && fallback.quantity > 0 && fallback.total > 0) {
    return {
      items: [
        {
          name: fallback.name,
          quantity: fallback.quantity,
          unitPrice: fallback.total / fallback.quantity,
          subtotal: fallback.total,
        },
      ],
      total: fallback.total,
    };
  }

  return { items: [], total: 0 };
}
