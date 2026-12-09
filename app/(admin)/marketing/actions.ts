"use server";
import { generateText, type AiResult } from "@/lib/ai/generate";

const CHANNEL_LABEL: Record<string, string> = {
  facebook: "โพสต์ Facebook",
  line: "ข้อความ LINE / บรอดแคสต์",
  instagram: "แคปชัน Instagram",
  tiktok: "แคปชัน TikTok",
};

const TONE_LABEL: Record<string, string> = {
  friendly: "เป็นกันเอง สนุก",
  sale: "เร่งปิดการขาย มีโปรโมชัน",
  formal: "ทางการ น่าเชื่อถือ",
};

export async function generateMarketingContent(input: {
  channel: string;
  tone: string;
  topic: string;
  sellingPoints?: string;
}): Promise<AiResult> {
  const topic = (input.topic ?? "").trim();
  if (!topic) return { ok: false, error: "กรุณาใส่หัวข้อ/สิ่งที่อยากโปรโมท" };

  const channel = CHANNEL_LABEL[input.channel] ?? "โพสต์โซเชียล";
  const tone = TONE_LABEL[input.tone] ?? "เป็นกันเอง";

  const system =
    "คุณเป็นนักการตลาดโซเชียลของร้าน PUA SPORT ร้านรับผลิตเสื้อกีฬา/เสื้อทีมพิมพ์ลายซับลิเมชันที่สัตหีบ. " +
    "เขียนคอนเทนต์ภาษาไทยที่ดึงดูด อ่านง่าย เหมาะกับคนไทย ใช้อีโมจิพอดี ไม่เว่อร์. " +
    "ลงท้ายด้วยคำชวนทัก (CTA) และชุดแฮชแท็กที่เกี่ยวข้อง 5-8 ตัว.";

  const prompt =
    `ช่วยเขียน${channel} โทน${tone}\n` +
    `เรื่อง/โปรโมท: ${topic}\n` +
    (input.sellingPoints?.trim() ? `จุดขายที่อยากเน้น: ${input.sellingPoints.trim()}\n` : "") +
    `\nขอ 2 เวอร์ชันให้เลือก (สั้น 1 อัน / ยาว 1 อัน) คั่นด้วยหัวข้อชัดเจน และปิดท้ายด้วยชุดแฮชแท็ก.`;

  return generateText({ system, prompt, maxTokens: 1500, temperature: 0.85 });
}
