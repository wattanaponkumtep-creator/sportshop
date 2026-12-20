import "server-only";

// =========================================================================
// ตัวสร้างข้อความ AI (ผู้ช่วย/ที่ปรึกษา) — รองรับหลายเจ้า + คุยโต้ตอบหลายรอบ
//
// ลำดับการเลือก (อัตโนมัติจาก env var ที่ตั้งไว้):
//   1) Google Gemini  — ตั้ง GEMINI_API_KEY  → ✅ มีโควตาฟรีจริง (แนะนำ)
//   2) Anthropic Claude — ตั้ง ANTHROPIC_API_KEY → เสียเงินตามใช้งาน (ทางเลือกอัปเกรด)
//
// ตั้งแค่คีย์เดียวก็พอ ถ้าตั้ง Gemini ไว้จะใช้ Gemini (ฟรี) ก่อนเสมอ
// =========================================================================

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";

/**
 * โมเดล Gemini ฟรีเริ่มต้น — ใช้ alias `gemini-flash-latest`
 * ซึ่งชี้ไปที่รุ่น Flash ล่าสุดที่ยังมีโควตาฟรี (กันพังเวลา Google เปลี่ยนชื่อรุ่น)
 * ถ้าอยากล็อกรุ่นเอง ตั้ง env var GEMINI_MODEL
 */
export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";

/** โมเดล Claude เริ่มต้น (เฉพาะกรณีอัปเกรดไปใช้คีย์ Anthropic แบบเสียเงิน) */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

export type AiProvider = "gemini" | "anthropic";

/** ข้อความหนึ่งรอบในบทสนทนา */
export type ChatMessage = { role: "user" | "assistant"; text: string };

function geminiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || null;
}

function anthropicKey(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

/** เจ้าที่จะถูกใช้งานจริง (Gemini ฟรีมาก่อน) หรือ null ถ้ายังไม่ได้ตั้งคีย์ */
export function activeProvider(): AiProvider | null {
  if (geminiKey()) return "gemini";
  if (anthropicKey()) return "anthropic";
  return null;
}

export function isAiConfigured(): boolean {
  return activeProvider() !== null;
}

export type AiResult =
  | { ok: true; text: string }
  | { ok: false; error: string; needsKey?: boolean };

export type GenerateOpts = {
  system?: string;
  /** คำถามรอบเดียว (ถ้าส่ง messages มาด้วย จะใช้ messages แทน) */
  prompt?: string;
  /** บทสนทนาหลายรอบ (user/assistant สลับกัน รอบสุดท้ายควรเป็น user) */
  messages?: ChatMessage[];
  maxTokens?: number;
  model?: string;
  temperature?: number;
};

function resolveTurns(opts: GenerateOpts): ChatMessage[] {
  if (opts.messages && opts.messages.length > 0) {
    return opts.messages.filter((m) => m.text.trim().length > 0);
  }
  if (opts.prompt && opts.prompt.trim()) return [{ role: "user", text: opts.prompt }];
  return [];
}

export async function generateText(opts: GenerateOpts): Promise<AiResult> {
  const provider = activeProvider();
  if (!provider) {
    return {
      ok: false,
      error: "ยังไม่ได้ตั้งค่า AI — แนะนำตั้ง GEMINI_API_KEY (ฟรี) ใน Vercel",
      needsKey: true,
    };
  }
  const turns = resolveTurns(opts);
  if (turns.length === 0) return { ok: false, error: "ยังไม่มีข้อความให้ AI ตอบ" };

  try {
    return provider === "gemini"
      ? await callGemini(opts, turns)
      : await callClaude(opts, turns);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "เกิดข้อผิดพลาดในการเรียก AI" };
  }
}

// ---------------------------------------------------------------- Gemini (ฟรี)
async function callGemini(opts: GenerateOpts, turns: ChatMessage[]): Promise<AiResult> {
  const key = geminiKey()!;
  const model = (process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL).replace(/^models\//, "");
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": key,
    },
    body: JSON.stringify({
      ...(opts.system ? { system_instruction: { parts: [{ text: opts.system }] } } : {}),
      contents: turns.map((t) => ({
        role: t.role === "assistant" ? "model" : "user",
        parts: [{ text: t.text }],
      })),
      generationConfig: {
        temperature: opts.temperature ?? 0.7,
        maxOutputTokens: opts.maxTokens ?? 1024,
      },
    }),
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      /* ignore */
    }
    return { ok: false, error: `เรียก AI (Gemini) ไม่สำเร็จ: ${detail}` };
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: { blockReason?: string };
  };

  if (data.promptFeedback?.blockReason) {
    return { ok: false, error: `AI ปฏิเสธคำขอ (${data.promptFeedback.blockReason})` };
  }

  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) return { ok: false, error: "AI ไม่ได้ส่งข้อความกลับมา" };
  return { ok: true, text };
}

// ------------------------------------------------------- Claude (อัปเกรด/เสียเงิน)
async function callClaude(opts: GenerateOpts, turns: ChatMessage[]): Promise<AiResult> {
  const key = anthropicKey()!;
  const res = await fetch(ANTHROPIC_API, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: opts.model ?? DEFAULT_CLAUDE_MODEL,
      max_tokens: opts.maxTokens ?? 1024,
      temperature: opts.temperature ?? 0.7,
      ...(opts.system ? { system: opts.system } : {}),
      messages: turns.map((t) => ({ role: t.role, content: t.text })),
    }),
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      /* ignore */
    }
    return { ok: false, error: `เรียก AI (Claude) ไม่สำเร็จ: ${detail}` };
  }

  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (data.content ?? [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n")
    .trim();

  if (!text) return { ok: false, error: "AI ไม่ได้ส่งข้อความกลับมา" };
  return { ok: true, text };
}
