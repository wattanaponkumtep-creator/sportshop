"use server";
import { generateText, type AiResult } from "@/lib/ai/generate";

const SHOP_CONTEXT =
  "คุณเป็นผู้ช่วยของร้าน PUA SPORT ร้านรับผลิตเสื้อกีฬา/เสื้อทีมพิมพ์ลาย (ซับลิเมชัน) ที่สัตหีบ ลูกค้าส่วนใหญ่เป็นทีมกีฬา โรงเรียน หน่วยงาน. ตอบเป็นภาษาไทยที่สุภาพ เป็นกันเอง กระชับ ใช้ได้จริงกับลูกค้าคนไทย.";

const TASK_SYSTEM: Record<string, string> = {
  reply: `${SHOP_CONTEXT} หน้าที่: ช่วยร่างข้อความตอบลูกค้าให้สุภาพ ชัดเจน จบด้วยการชวนคุยต่อ/ปิดการขายแบบไม่กดดัน. ตอบเฉพาะข้อความที่จะส่งให้ลูกค้า ไม่ต้องอธิบายเพิ่ม.`,
  deposit: `${SHOP_CONTEXT} หน้าที่: เขียนข้อความทวง/แจ้งเก็บมัดจำอย่างสุภาพ ไม่ให้ลูกค้ารู้สึกถูกทวง อธิบายว่ามัดจำเพื่อเริ่มผลิต. ตอบเฉพาะข้อความที่จะส่ง.`,
  summarize: `${SHOP_CONTEXT} หน้าที่: สรุป/ย่อข้อความที่ให้มาเป็นหัวข้อสั้นๆ เข้าใจง่าย.`,
  polish: `${SHOP_CONTEXT} หน้าที่: เกลาข้อความที่ให้มาให้สุภาพ อ่านลื่น เป็นมืออาชีพ โดยคงความหมายเดิม. ตอบเฉพาะข้อความที่เกลาแล้ว.`,
  freeform: `${SHOP_CONTEXT} ช่วยทำตามที่ผู้ใช้ขอ.`,
};

export async function runAssistant(input: { task: string; input: string }): Promise<AiResult> {
  const text = (input.input ?? "").trim();
  if (!text) return { ok: false, error: "กรุณาพิมพ์โจทย์/ข้อความก่อน" };
  const system = TASK_SYSTEM[input.task] ?? TASK_SYSTEM.freeform;
  return generateText({ system, prompt: text, maxTokens: 1200 });
}
