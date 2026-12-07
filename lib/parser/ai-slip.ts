import "server-only";
import { z } from "zod";

// อ่านสลิปโอนเงินไทย/พร้อมเพย์ด้วย Gemini (รูปแบบเดียวกับ lib/parser/ai-roster.ts)
// ตอบ JSON อย่างเดียว — ไม่บันทึกเงินอัตโนมัติ ผลนี้ไปขึ้นหน้า "สลิปรอยืนยัน" ให้คนตรวจ

const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
];

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  error?: { message?: string };
};

const SYSTEM_PROMPT = `คุณเป็นผู้ช่วยอ่าน "สลิปโอนเงิน" ของธนาคารไทยและพร้อมเพย์ (PromptPay)

งานของคุณ: ดูรูปที่ส่งมา แล้วบอกว่าเป็นสลิปโอนเงินหรือไม่ ถ้าใช่ให้ดึงข้อมูลออกมา

ตอบกลับเป็น JSON object เดียวเท่านั้น ตามรูปแบบนี้ (ห้ามมีข้อความอื่น ห้ามมี markdown):
{
  "is_slip": true/false,            // เป็นสลิปโอนเงินไหม (รูปเสื้อ โลโก้ แบบดีไซน์ สกรีนช็อตแชต = false)
  "amount": 5000.00,                // ยอดเงินที่โอน (ตัวเลขล้วน ไม่มีคอมม่า) null ถ้าอ่านไม่ได้
  "transferred_at": "2024-05-01T14:30:00+07:00",  // วันเวลาโอน ISO 8601 เวลาไทย +07:00, null ถ้าไม่มี
  "bank": "ธนาคารกสิกรไทย",          // ธนาคาร/แอปที่โอน (KBank, SCB, กรุงไทย, พร้อมเพย์ ฯลฯ) null ถ้าไม่ชัด
  "sender_name": "นาย ก",            // ชื่อผู้โอน null ถ้าไม่มี
  "receiver_name": "ร้าน ข",         // ชื่อผู้รับ null ถ้าไม่มี
  "reference": "0123456789",         // เลขอ้างอิง/รหัสอ้างอิง ถ้ามี null ถ้าไม่มี
  "confidence": 0.95                 // ความมั่นใจ 0–1 ว่าอ่านยอดถูก
}

กติกาสำคัญ:
- **ปี พ.ศ. ต้องแปลงเป็น ค.ศ. เสมอ** (เช่น 2567 → 2024) ก่อนใส่ใน transferred_at
- เวลาเป็นเวลาไทย ใส่ offset +07:00 เสมอ
- ยอดเงิน: เอาเฉพาะจำนวนที่ "โอน" ไม่ใช่ค่าธรรมเนียมหรือยอดคงเหลือ ตัดคอมม่าและสัญลักษณ์ ฿/บาท ออก
- ถ้าไม่ใช่สลิป (รูปสินค้า รูปเสื้อ โลโก้ แบบดีไซน์ ภาพแชต) → {"is_slip": false, "amount": null, ... , "confidence": 0}
- ถ้าเป็นสลิปแต่อ่านยอดไม่ชัด → is_slip true, amount null, confidence ต่ำ
- ตอบ JSON object เดียวเท่านั้น`;

const slipSchema = z.object({
  is_slip: z.boolean(),
  amount: z
    .preprocess((v) => {
      if (v == null) return null;
      if (typeof v === "number") return Number.isFinite(v) ? v : null;
      if (typeof v === "string") {
        const n = parseFloat(v.replace(/[^\d.]/g, ""));
        return Number.isFinite(n) ? n : null;
      }
      return null;
    }, z.number().nonnegative().nullable())
    .default(null),
  transferred_at: z.string().trim().min(1).nullable().catch(null).default(null),
  bank: z.string().trim().min(1).nullable().catch(null).default(null),
  sender_name: z.string().trim().min(1).nullable().catch(null).default(null),
  receiver_name: z.string().trim().min(1).nullable().catch(null).default(null),
  reference: z.string().trim().min(1).nullable().catch(null).default(null),
  confidence: z
    .preprocess((v) => {
      if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, Math.min(1, v));
      if (typeof v === "string") {
        const n = parseFloat(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
      }
      return 0;
    }, z.number().min(0).max(1))
    .default(0),
});

export type SlipData = z.infer<typeof slipSchema>;

function extractJsonObject(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // ignored
  }
  const codeBlock = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlock) {
    try {
      return JSON.parse(codeBlock[1]);
    } catch {
      // ignored
    }
  }
  const objMatch = text.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try {
      return JSON.parse(objMatch[0]);
    } catch {
      // ignored
    }
  }
  return null;
}

export async function parseSlipWithAI(
  fileBuffer: ArrayBuffer | Uint8Array,
  mimeType: string,
): Promise<{ ok: true; data: SlipData; raw: unknown } | { ok: false; error: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return { ok: false, error: "ยังไม่ได้ตั้ง GEMINI_API_KEY" };

  const bytes = fileBuffer instanceof Uint8Array ? fileBuffer : new Uint8Array(fileBuffer);
  if (bytes.byteLength > 20 * 1024 * 1024) {
    return { ok: false, error: "ไฟล์ใหญ่เกิน 20MB" };
  }

  const base64 = Buffer.from(bytes).toString("base64");
  const imageMime = mimeType.startsWith("image/") ? mimeType : "image/jpeg";
  const body = JSON.stringify({
    contents: [
      {
        parts: [
          { text: SYSTEM_PROMPT },
          { inlineData: { mimeType: imageMime, data: base64 } },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.1,
      maxOutputTokens: 1024,
    },
  });

  let lastError = "ไม่สามารถเชื่อมต่อ AI ได้";

  for (const model of GEMINI_MODELS) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body },
      );

      if (response.status === 429) { lastError = `${model}: โควต้าหมด`; continue; }
      if (response.status === 404) { lastError = `${model}: ไม่พบ`; continue; }
      if (!response.ok) {
        const t = await response.text();
        lastError = `Gemini ${response.status}: ${t.slice(0, 200)}`;
        continue;
      }

      const data = (await response.json()) as GeminiResponse;
      if (data.error) { lastError = data.error.message ?? "AI error"; continue; }

      const textOut = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      if (!textOut) { lastError = "AI ไม่ตอบข้อมูล"; continue; }

      const parsed = extractJsonObject(textOut);
      if (!parsed || typeof parsed !== "object") { lastError = "AI ตอบผิดรูปแบบ"; continue; }

      const result = slipSchema.safeParse(parsed);
      if (!result.success) { lastError = "AI ตอบไม่ครบฟิลด์"; continue; }

      return { ok: true, data: result.data, raw: parsed };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Unknown error";
    }
  }

  return { ok: false, error: `อ่านสลิปไม่สำเร็จ — ${lastError}` };
}
