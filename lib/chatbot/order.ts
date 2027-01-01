// ออเดอร์จากแชท + การคิดราคา (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล) — AI ไม่ได้คิดเลขเอง
import { z } from "zod";
import { COLLARS, COLLAR_GROUPS, DEPOSIT_PCT, FABRICS, LOGO_3D, LONG_SLEEVE, MIN_QTY, PANTS, RUSH_DAYS, SOCKS, TIER_MIN, WOVEN_COLLAR, WOVEN_CUFF } from "./catalog";

const count = z.coerce.number().int().min(0).max(10_000).catch(0);
const text = (max: number) => z.string().trim().max(max).catch("");

export const orderSchema = z.object({
  items: z
    .array(z.object({ design: text(60), collar: text(60), fabric: text(40), qty: count, long_sleeve_qty: count }))
    .max(20)
    .catch([]),
  pants_qty: count,
  socks_qty: count,
  logo_3d_qty: count,
  woven_collar_qty: count,
  woven_cuff_qty: count,
  team_name: text(120),
  contact_name: text(120),
  phone: text(30),
  needed_by: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2}|ไม่รีบ)$/).catch(""),
  delivery: text(300),
  design_brief: text(1000),
  /** ลูกค้าขอลดราคาแล้ว จึงใช้ราคาตามจำนวนได้ ไม่ขอ = ราคาเต็มทุกจำนวน */
  discount_asked: z.boolean().catch(false),
});
export type Order = z.infer<typeof orderSchema>;
export const EMPTY_ORDER: Order = orderSchema.parse({});

const EXTRA_KEYS = ["pants_qty", "socks_qty", "logo_3d_qty", "woven_collar_qty", "woven_cuff_qty"] as const;

/** รวมข้อมูลใหม่จาก AI เข้ากับของเดิม: ช่องว่างไม่ลบค่าที่ลูกค้าเคยบอก */
export function mergeOrder(prev: Order, next: Order): Order {
  const merged = { ...prev, discount_asked: prev.discount_asked || next.discount_asked };
  for (const key of ["team_name", "contact_name", "phone", "needed_by", "delivery", "design_brief"] as const) {
    if (next[key]) merged[key] = next[key];
  }
  if (next.items.length) {
    merged.items = next.items;
    // ของเพิ่มเชื่อค่าใหม่เฉพาะเมื่อ AI ส่งออเดอร์มาครบ เพื่อให้ลูกค้าลดจำนวนเหลือ 0 ได้
    for (const key of EXTRA_KEYS) merged[key] = next[key];
  }
  return merged;
}

const norm = (s: string) => s.replace(/\s+/g, "").replace(/^ผ้า/, "").toLowerCase();
const COLLAR_ALIASES: Record<string, string> = {
  "คอวี": "คอวีปกติ", "คอโปโล": "คอปก", "คออดิดาส": "คอ Adidas", "คอnike": "คอไนกี้", "คออาร์เซนอล": "คออาเซนอล",
};
export function findCollar(name: string): string | null {
  const n = norm(name);
  return COLLARS.find((c) => norm(c) === n) ?? COLLAR_ALIASES[n] ?? null;
}
export function findFabric(name: string): string | null {
  const n = norm(name);
  return Object.keys(FABRICS).find((f) => norm(f) === n) ?? null;
}

export type Line = { label: string; qty: number; unit: number; amount: number };
export type Quote = { lines: Line[]; shirtQty: number; total: number; deposit: number; balance: number };
export type QuoteResult = { ok: true; quote: Quote } | { ok: false; missing: string[]; needsOwner?: string };

export function quoteOrder(order: Order): QuoteResult {
  const missing: string[] = [];
  if (!order.items.length) return { ok: false, missing: ["แบบคอ", "จำนวน"] };

  const perDesign = new Map<string, number>();
  for (const it of order.items) {
    if (!it.collar) missing.push("แบบคอ");
    else if (!findCollar(it.collar)) return { ok: false, missing: [], needsOwner: `แบบคอ "${it.collar}" ไม่มีในตารางราคา` };
    // ยังไม่เลือกผ้าก็แจ้งราคาเริ่มต้นได้ แต่ต้องเลือกก่อนปิดออเดอร์ (missingToClose)
    if (it.fabric && !findFabric(it.fabric)) return { ok: false, missing: [], needsOwner: `เนื้อผ้า "${it.fabric}" ไม่มีในตารางราคา` };
    if (!it.qty) missing.push("จำนวน");
    if (it.long_sleeve_qty > it.qty) missing.push("จำนวนแขนยาว (มากกว่าจำนวนเสื้อ)");
    perDesign.set(norm(it.design), (perDesign.get(norm(it.design)) ?? 0) + it.qty);
  }
  if (missing.length) return { ok: false, missing: [...new Set(missing)] };
  if ([...perDesign.values()].some((q) => q < MIN_QTY)) {
    return { ok: false, missing: [`จำนวนขั้นต่ำ ${MIN_QTY} ตัวต่อลาย`] };
  }

  const lines: Line[] = [];
  const add = (label: string, qty: number, unit: number) => {
    if (qty > 0) lines.push({ label, qty, unit, amount: qty * unit });
  };
  for (const it of order.items) {
    const collar = findCollar(it.collar)!;
    const fabric = findFabric(it.fabric);
    const designQty = perDesign.get(norm(it.design))!;
    const tier = order.discount_asked ? TIER_MIN.reduce((found, min, i) => (designQty >= min ? i : found), 0) : 0;
    const price = COLLAR_GROUPS.find((g) => g.names.includes(collar))!.prices[tier] + (fabric ? FABRICS[fabric] : 0);
    add(`${collar} ${fabric ? `ผ้า${fabric}` : "(ผ้ากลุ่มไม่บวกเพิ่ม)"}${it.design ? ` (${it.design})` : ""}`, it.qty, price);
  }
  add("แขนยาว บวกเพิ่ม", order.items.reduce((s, i) => s + i.long_sleeve_qty, 0), LONG_SLEEVE);
  add("กางเกง", order.pants_qty, PANTS);
  add("ถุงเท้า", order.socks_qty, SOCKS);
  add("โลโก้ 3D (จุด)", order.logo_3d_qty, LOGO_3D);
  add("ปกทอ", order.woven_collar_qty, WOVEN_COLLAR);
  add("ปลายแขนทอ", order.woven_cuff_qty, WOVEN_CUFF);

  const total = lines.reduce((s, l) => s + l.amount, 0);
  const deposit = Math.ceil((total * DEPOSIT_PCT) / 100);
  const shirtQty = order.items.reduce((s, i) => s + i.qty, 0);
  return { ok: true, quote: { lines, shirtQty, total, deposit, balance: total - deposit } };
}

/** ข้อมูลที่ต้องมีก่อนปิดออเดอร์และส่งให้ออกแบบ */
export function missingToClose(order: Order): string[] {
  const q = quoteOrder(order);
  const out = q.ok ? [] : [...q.missing];
  if (order.items.some((i) => !i.fabric)) out.push("เนื้อผ้า");
  if (!order.contact_name && !order.team_name) out.push("ชื่อผู้สั่งหรือชื่อทีม");
  if (!/^0\d{8,9}$/.test(order.phone.replace(/\D/g, ""))) out.push("เบอร์โทร");
  if (!order.needed_by) out.push("วันที่ต้องใช้เสื้อ");
  if (!order.design_brief) out.push("แบบหรือสีที่อยากได้");
  return out;
}

/** กุญแจของส่วนที่มีผลกับราคา ใช้เช็กว่าลูกค้ายืนยันยอดเดียวกับที่เห็นล่าสุด */
export function orderKey(order: Order): string {
  return JSON.stringify([
    order.items.map((i) => [norm(i.design), findCollar(i.collar), findFabric(i.fabric), i.qty, i.long_sleeve_qty]),
    EXTRA_KEYS.map((k) => order[k]),
    order.discount_asked,
  ]);
}

/** ลูกค้าขอลดแล้ว แต่จำนวนไม่ถึงช่วงที่มีราคาต่ำกว่า ต้องให้เจ้าของตัดสิน */
export function noLowerPrice(order: Order): boolean {
  if (!order.discount_asked) return false;
  const now = quoteOrder(order), full = quoteOrder({ ...order, discount_asked: false });
  return now.ok && full.ok && now.quote.total === full.quote.total;
}

export function bangkokToday(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function isRush(order: Order, now = new Date()): boolean {
  if (!/^\d{4}/.test(order.needed_by)) return false;
  const days = (Date.parse(order.needed_by) - Date.parse(bangkokToday(now))) / 86_400_000;
  return days < RUSH_DAYS;
}

export const baht = (n: number) => n.toLocaleString("en-US");

export function quoteText(q: Quote): string {
  return [
    "สรุปราคา",
    ...q.lines.map((l) => `• ${l.label}: ${l.qty} × ${baht(l.unit)} = ${baht(l.amount)}`),
    `รวม ${baht(q.total)} บาท (ยังไม่รวมค่าส่ง)`,
    `มัดจำ ${DEPOSIT_PCT}% หลังยืนยันแบบ = ${baht(q.deposit)} บาท`,
    `ที่เหลือ ${baht(q.balance)} บาท พร้อมค่าส่ง จ่ายเมื่อเสื้อผลิตเสร็จ ก่อนส่งของ`,
  ].join("\n");
}

/** สรุปราคาแบบที่แอดมินพิมพ์ในแชท (quoteText เป็นแบบละเอียดสำหรับเจ้าของ) */
export function quoteChat(q: Quote): string {
  const unit = (label: string) => (label.startsWith("โลโก้") ? "จุด" : label.startsWith("ถุงเท้า") ? "คู่" : "ตัว");
  return [
    ...q.lines.map((l) => {
      const label = l.label.replace(" (ผ้ากลุ่มไม่บวกเพิ่ม)", "").replace(" (จุด)", "");
      return `${label} ${l.qty} ${unit(label)} ${unit(label)}ละ ${baht(l.unit)} = ${baht(l.amount)}`;
    }),
    `รวม ${baht(q.total)} บาทครับ ยังไม่รวมค่าส่ง`,
    "",
    `มัดจำ ${baht(q.deposit)} หลังโอเคกับแบบแล้ว ที่เหลือจ่ายตอนเสื้อเสร็จก่อนส่งครับ`,
  ].join("\n");
}
