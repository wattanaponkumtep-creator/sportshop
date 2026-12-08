import "server-only";

// =========================================================================
// ตัวเชื่อม Claude API (ผู้ช่วย AI + สร้างคอนเทนต์การตลาด)
// ต้องตั้ง env var ANTHROPIC_API_KEY ใน Vercel ก่อนถึงจะใช้ได้
// ใช้โมเดลประหยัด (Haiku) เป็นค่าเริ่มต้น — คุมค่าใช้จ่าย
// =========================================================================

const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";

/** โมเดลเริ่มต้น — Haiku 5.5 ถูกสุด เหมาะกับงานร่างข้อความ/คอนเทนต์ภาษาไทย */
export const DEFAULT_AI_MODEL = "claude-haiku-5-5";

function getKey(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

export function isAiConfigured(): boolean {
  return !!getKey();
}

export type AiResult =
  | { ok: true; text: string }
  | { ok: false; error: string; needsKey?: boolean };

export async function generateText(opts: {
  system?: string;
  prompt: string;
  maxTokens?: number;
  model?: string;
  temperature?: number;
}): Promise<AiResult> {
  const key = getKey();
  if (!key) {
    return { ok: false, error: "ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY ใน Vercel", needsKey: true };
  }

  try {
    const res = await fetch(ANTHROPIC_API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: opts.model ?? DEFAULT_AI_MODEL,
        max_tokens: opts.maxTokens ?? 1024,
        temperature: opts.temperature ?? 0.7,
        ...(opts.system ? { system: opts.system } : {}),
        messages: [{ role: "user", content: opts.prompt }],
      }),
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        if (body?.error?.message) detail = body.error.message;
      } catch { /* ignore */ }
      return { ok: false, error: `เรียก AI ไม่สำเร็จ: ${detail}` };
    }

    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (data.content ?? [])
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n")
      .trim();

    if (!text) return { ok: false, error: "AI ไม่ได้ส่งข้อความกลับมา" };
    return { ok: true, text };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "เกิดข้อผิดพลาดในการเรียก AI" };
  }
}
