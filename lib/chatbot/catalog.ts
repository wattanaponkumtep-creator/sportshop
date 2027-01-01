// ราคาและข้อมูลที่ AI ขายใช้ — ที่มา: ไฟล์ข้อมูลร้าน 1 ม.ค. 2570
// ถ้าแก้ราคาที่นี่ ต้องแก้ใน /settings/pricing ด้วย (ราคาเริ่มต้นมาจาก migration 0044)

export const MIN_QTY = 5;
/** ต้องใช้ภายในกี่วันจึงถือว่าเป็นงานด่วนที่เจ้าของต้องเช็กคิว (ผลิต 10-12 วัน + ส่งต่อ) */
export const RUSH_DAYS = 14;
export const DEPOSIT_PCT = 50;
export const LONG_SLEEVE = 50;
export const PANTS = 130;
export const SOCKS = 80;
/** ของเพิ่มที่คิดเงิน (เจ้าของแจ้ง 1 ม.ค. 2570) ชื่อ เบอร์ และออกแบบ ฟรี */
export const LOGO_3D = 45;
export const WOVEN_COLLAR = 40;
export const WOVEN_CUFF = 20;
export const SHOP_PHONE = "098 282 0845";

export const TIER_MIN = [5, 20, 50, 100] as const;

/** ช่องแรกคือราคาเต็มที่ขายทุกจำนวน ช่องถัดไปใช้เฉพาะเมื่อลูกค้าขอลด (เจ้าของสั่ง 2 ม.ค. 2570) */
export const COLLAR_GROUPS: { names: string[]; prices: [number, number, number, number] }[] = [
  { names: ["คอกลม", "คอกลมไขว้", "คอวีปกติ", "คอวีคางหมู", "คอวีไขว้"], prices: [180, 175, 170, 165] },
  { names: ["คอวี 5 เหลี่ยม"], prices: [200, 190, 185, 180] },
  { names: ["คอวาย", "คอคางหมูปิดสาบหน้า", "คอวี 5 เหลี่ยมปิดสาบหน้า"], prices: [220, 210, 205, 200] },
  { names: ["คอ Adidas", "คอไนกี้", "คออาเซนอล"], prices: [230, 220, 215, 210] },
  {
    names: ["คอจีน", "คอปก", "คอปกวินเทจ", "คอวีปกไขว้", "คอวีปกปิดสาบหน้า", "คอวีปกชน", "คอวายปก"],
    prices: [250, 240, 230, 220],
  },
];

export const FABRICS: Record<string, number> = {
  ไมโคร: 0, สายฝน: 0, ดาวกระจาย: 0, รังผึ้ง: 0, ข้าวหลามตัด: 0, ริ้วเงา: 0, ตารางเล็ก: 0, ป๊อปคอร์น: 0,
  ดรายเทค: 20, ลูกกอล์ฟ: 20, ฉลุ: 20, วินเทจ: 20, แจ็คการ์ด: 20,
};

export const COLLARS = COLLAR_GROUPS.flatMap((g) => g.names);

export const priceTable = (discountAsked: boolean) => [
  "ราคาต่อตัว (ไม่รวมค่าส่ง)",
  ...(discountAsked ? ["จำนวน 5-19 / 20-49 / 50-99 / 100 ตัวขึ้นไป"] : []),
  ...COLLAR_GROUPS.map((g) => `• ${g.names.join(", ")}\n   ${discountAsked ? g.prices.join(" / ") : g.prices[0]} บาท`),
  "",
  `แขนยาวบวกตัวละ ${LONG_SLEEVE} · กางเกงตัวละ ${PANTS} · ถุงเท้าคู่ละ ${SOCKS} บาท`,
  `โลโก้ 3D จุดละ ${LOGO_3D} · ปกทอตัวละ ${WOVEN_COLLAR} · ปลายแขนทอตัวละ ${WOVEN_CUFF} บาท`,
  "ใส่ชื่อและเบอร์ฟรี ออกแบบฟรี แก้แบบได้ไม่จำกัด จ่ายมัดจำหลังยืนยันแบบ",
  `ผ้า${Object.keys(FABRICS).filter((f) => FABRICS[f]).join(" ")} บวกตัวละ 20 บาท ผ้าอื่นไม่คิดเพิ่ม`,
  `สั่งขั้นต่ำ ${MIN_QTY} ตัว ราคาเท่ากันทุกไซส์`,
].join("\n");

const KIDS = "CS 26/21 · CM 28/22 · CL 30/23 · CXL 32/24";
const ADULT =
  "SS 34/25 · S 36/26 · M 38/27 · L 40/28 · XL 42/29 · 2XL 44/30 · 3XL 46/31 · 4XL 48/32 · 5XL 50/33 · 6XL 52/34 · 7XL 54/35 · 8XL 56/36 · 9XL 58/37 · 10XL 60/38";
export const SIZE_CHART_TEXT = `ตารางไซส์ (รอบอก/ความยาว นิ้ว)\nเด็ก: ${KIDS}\nผู้ใหญ่: ${ADULT}`;
