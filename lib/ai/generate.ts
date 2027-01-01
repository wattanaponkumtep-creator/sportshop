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
 * รุ่น Gemini สำรอง (เผื่อ ListModels ล้มเหลว) — เรียงจากใหม่ไปเก่า
 * ปกติระบบจะ "ค้นหารุ่น Flash ฟรีล่าสุดจากคีย์เอง" อัตโนมัติ เพราะชื่อรุ่นเปลี่ยนบ่อย
 * (เช่น gemini-flash-latest / gemini-2.5-flash เคยใช้ไม่ได้มาแล้ว)
 * ถ้าอยากล็อกรุ่นเอง ตั้ง env var GEMINI_MODEL
 */
const GEMINI_FALLBACK_MODELS = [
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];
export const DEFAULT_GEMINI_MODEL = GEMINI_FALLBACK_MODELS[0];

/** โมเดล Claude เริ่มต้น (เฉพาะกรณีอัปเกรดไปใช้คีย์ Anthropic แบบเสียเงิน) */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

export type AiProvider = "gemini" | "anthropic";

/** ข้อความหนึ่งรอบในบทสนทนา */
export type ChatMessage = { role: "user" | "assistant"; text: string };

function geminiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || null;
}

function anthropicKey(): string | null {
  // วางจากมือถือมักมีช่องว่าง ขึ้นบรรทัด เครื่องหมายคำพูด หรือชื่อตัวแปรติดมา
  const raw = process.env.ANTHROPIC_API_KEY?.replace(/\s+/g, "");
  return raw?.match(/sk-ant-[\w-]+/)?.[0] ?? (raw || null);
}

/** เช็กว่าคีย์ Claude ใช้ได้ไหมโดยไม่เสียเครดิต บอกแค่รูปร่างของคีย์ ห้ามใส่ตัวคีย์ใน log */
export async function checkClaudeKey(): Promise<string> {
  const key = anthropicKey();
  if (!key) return "no key";
  const shape = `length=${key.length} prefix=${/^sk-ant-api\d\d-/.test(key) ? "api" : key.startsWith("sk-ant-") ? "other-sk-ant" : "wrong"}`;
  try {
    const res = await fetch("https://api.anthropic.com/v1/models?limit=1", {
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      signal: AbortSignal.timeout(2000),
    });
    return `${res.ok ? "ok" : `rejected ${res.status}`} ${shape}`;
  } catch {
    return `unreachable ${shape}`;
  }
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
  /** ให้ AI ตอบเป็น JSON ตาม schema นี้ (ผู้เรียกต้องตรวจซ้ำเอง) */
  jsonSchema?: Record<string, unknown>;
  /** เลือกเจ้าเอง ถ้ามีคีย์ (ไม่ระบุ = Gemini ก่อน) */
  prefer?: AiProvider;
  /** งานที่มีคนรอ: คิดสั้นลง และต้องจบก่อนเวลานี้ (epoch ms) ไม่งั้นคืน error */
  deadline?: number;
};

/** รุ่นหนึ่งใช้ได้นานสุดเท่านี้เมื่อมี deadline แล้วสลับไปรุ่นถัดไป */
const PER_MODEL_MS = 12_000;
/** Claude ได้เวลานานกว่า แต่ยังเหลือให้ Gemini ตอบแทน */
const CLAUDE_MS = 20_000;

function timeLimit(opts: GenerateOpts, capMs = Infinity): { signal?: AbortSignal } {
  if (!opts.deadline) return {};
  return { signal: AbortSignal.timeout(Math.max(1, Math.min(capMs, opts.deadline - Date.now()))) };
}

const isTimeout = (e: unknown) => e instanceof Error && e.name === "TimeoutError";

/** Gemini 3 ขึ้นไปใช้ thinkingLevel ส่วน 2.5 ใช้ thinkingBudget (0 = ไม่คิด) ส่งผิดแบบไม่ได้ */
function quickThinking(model: string): Record<string, unknown> {
  const v = versionOf(model);
  if (v >= 3 || model === "gemini-flash-latest") return { thinkingConfig: { thinkingLevel: "low" } };
  if (v === 2.5) return { thinkingConfig: { thinkingBudget: 0 } };
  return {};
}

function resolveTurns(opts: GenerateOpts): ChatMessage[] {
  if (opts.messages && opts.messages.length > 0) {
    return opts.messages.filter((m) => m.text.trim().length > 0);
  }
  if (opts.prompt && opts.prompt.trim()) return [{ role: "user", text: opts.prompt }];
  return [];
}

export async function generateText(opts: GenerateOpts): Promise<AiResult> {
  const provider = opts.prefer === "anthropic" && anthropicKey() ? "anthropic" : activeProvider();
  if (!provider) {
    return {
      ok: false,
      error: "ยังไม่ได้ตั้งค่า AI — แนะนำตั้ง GEMINI_API_KEY (ฟรี) ใน Vercel",
      needsKey: true,
    };
  }
  const turns = resolveTurns(opts);
  if (turns.length === 0) return { ok: false, error: "ยังไม่มีข้อความให้ AI ตอบ" };

  const first = await callProvider(provider, opts, turns);
  // งานที่มีคนรอ: Claude ล่ม ช้า หรือเครดิตหมด ให้ Gemini ตอบแทนถ้ามีคีย์
  if (!first.ok && provider === "anthropic" && opts.deadline && geminiKey()) {
    return callProvider("gemini", opts, turns);
  }
  return first;
}

async function callProvider(provider: AiProvider, opts: GenerateOpts, turns: ChatMessage[]): Promise<AiResult> {
  const start = Date.now();
  let result: AiResult;
  try {
    result = provider === "gemini" ? await callGemini(opts, turns) : await callClaude(opts, turns);
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : "เกิดข้อผิดพลาดในการเรียก AI" };
  }
  if (opts.deadline) {
    const line = `[ai] ${provider} ${Date.now() - start}ms`;
    if (result.ok) console.info(line, "ok");
    else console.warn(line, result.error);
  }
  return result;
}

// ---------------------------------------------------------------- Gemini (ฟรี)

/** จำรุ่นที่ใช้ได้ล่าสุด (ต่อ instance) กันเรียก ListModels ซ้ำ */
let cachedGeminiModel: string | null = null;

function versionOf(name: string): number {
  const m = name.match(/gemini-(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : 0;
}

/** ค้นรุ่น Flash (เสถียร) ที่คีย์นี้ใช้ generateContent ได้จริง เรียงดีสุดก่อน */
async function listGeminiFlashModels(key: string, opts: GenerateOpts): Promise<string[]> {
  try {
    const res = await fetch(`${GEMINI_API_BASE}?pageSize=1000`, {
      headers: { "x-goog-api-key": key },
      ...timeLimit(opts, 4_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    const usable = (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m) => (m.name ?? "").replace(/^models\//, ""))
      // เอาเฉพาะรุ่น flash/flash-lite เสถียร (ตัด preview/exp/thinking/image ฯลฯ ออก)
      .filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n));
    return usable.sort((a, b) => {
      const liteA = a.includes("lite") ? 1 : 0;
      const liteB = b.includes("lite") ? 1 : 0;
      if (liteA !== liteB) return liteA - liteB; // flash ปกติมาก่อน flash-lite
      return versionOf(b) - versionOf(a); // เวอร์ชันใหม่กว่ามาก่อน
    });
  } catch {
    return [];
  }
}

/** รายชื่อรุ่นที่จะลองเรียกตามลำดับ (flash ใหม่สุด → flash-lite → รุ่นสำรอง) */
async function geminiCandidates(key: string, opts: GenerateOpts): Promise<string[]> {
  const override = process.env.GEMINI_MODEL?.trim();
  if (override) return [override.replace(/^models\//, "")];
  // มีคนรออยู่และรู้แล้วว่ารุ่นไหนใช้ได้ ไม่ต้องค้นใหม่
  const discovered = opts.deadline && cachedGeminiModel ? [] : await listGeminiFlashModels(key, opts);
  const flashes = discovered.filter((n) => !n.includes("lite"));
  const lites = discovered.filter((n) => n.includes("lite"));
  const ordered = [
    ...(cachedGeminiModel ? [cachedGeminiModel] : []),
    // มีคนรอ: เริ่มที่ 2.5 ที่ปิดการคิดได้ วัดจริงตอบราว 1 วินาที ส่วนรุ่นใหม่สุดช้าเกิน 12 วินาทีบ่อย
    ...(opts.deadline ? ["gemini-2.5-flash", flashes[0]] : [flashes[0], flashes[1]]),
    lites[0], // เผื่อ flash โหลดเต็ม → flash-lite มักว่างกว่า
    ...GEMINI_FALLBACK_MODELS,
  ].filter(Boolean) as string[];
  return Array.from(new Set(ordered)).slice(0, 5);
}

/** error ชั่วคราว (โหลดเต็ม/เซิร์ฟเวอร์ล่ม) → ควรสลับรุ่น/ลองใหม่ ไม่ใช่ปัญหาถาวร */
function isTransient(status: number, detail: string): boolean {
  if (status === 429 || status >= 500) return true;
  return /overload|high demand|unavailable|temporar|try again/i.test(detail);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function geminiErrorHint(status: number, detail: string): string {
  if (status === 400 && /api[_ ]?key|invalid/i.test(detail)) {
    return "คีย์ GEMINI_API_KEY ไม่ถูกต้อง — ตรวจสอบค่าที่ตั้งไว้ใน Vercel แล้ว Redeploy";
  }
  if (status === 429) return "โควตาฟรีของ Gemini เต็มชั่วคราว ลองใหม่อีกสักครู่";
  if (status === 403) return `Gemini ปฏิเสธการเข้าถึง: ${detail}`;
  return `เรียก AI (Gemini) ไม่สำเร็จ: ${detail}`;
}

async function callGemini(opts: GenerateOpts, turns: ChatMessage[]): Promise<AiResult> {
  const key = geminiKey()!;
  const candidates = await geminiCandidates(key, opts);
  const bodyFor = (model: string) => JSON.stringify({
    ...(opts.system ? { system_instruction: { parts: [{ text: opts.system }] } } : {}),
    contents: turns.map((t) => ({
      role: t.role === "assistant" ? "model" : "user",
      parts: [{ text: t.text }],
    })),
    generationConfig: {
      ...(opts.deadline ? quickThinking(model) : { temperature: opts.temperature ?? 0.7 }),
      maxOutputTokens: opts.maxTokens ?? 1024,
      ...(opts.jsonSchema ? { responseMimeType: "application/json" } : {}),
    },
  });

  let lastModelErr = "ไม่พบรุ่น Gemini ที่ใช้งานได้กับคีย์นี้";
  let sawTransient = false;

  // ลองไล่ทีละรุ่น: ได้ผล→ตอบเลย, รุ่นเลิกใช้/โหลดเต็ม→ลองรุ่นถัดไป, คีย์/สิทธิ์ผิด→หยุด
  const tryModel = async (model: string): Promise<AiResult | "next"> => {
    if (opts.deadline && Date.now() >= opts.deadline) return { ok: false, error: "AI ตอบไม่ทันเวลา" };
    let res: Response;
    try {
      res = await fetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: bodyFor(model),
        ...timeLimit(opts, PER_MODEL_MS),
      });
    } catch (e) {
      if (!isTimeout(e)) throw e;
      console.warn(`[ai] ${model} ตอบช้าเกินกำหนด`);
      lastModelErr = `รุ่น ${model} ตอบช้าเกินกำหนด`;
      if (cachedGeminiModel === model) cachedGeminiModel = null;
      return "next";
    }

    if (res.status === 404) {
      lastModelErr = `รุ่น ${model} ไม่พร้อมใช้งาน`;
      if (cachedGeminiModel === model) cachedGeminiModel = null;
      return "next";
    }

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const err = (await res.json()) as { error?: { message?: string } };
        if (err?.error?.message) detail = err.error.message;
      } catch {
        /* ignore */
      }
      if (isTransient(res.status, detail)) {
        lastModelErr = detail;
        sawTransient = true;
        if (cachedGeminiModel === model) cachedGeminiModel = null;
        return "next"; // รุ่นนี้โหลดเต็ม → ลองรุ่นอื่นที่อาจว่าง
      }
      return { ok: false, error: geminiErrorHint(res.status, detail) };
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

    cachedGeminiModel = model; // จำรุ่นที่ใช้ได้
    return { ok: true, text };
  };

  for (const model of candidates) {
    const r = await tryModel(model);
    if (r !== "next") return r;
  }

  // ทุกรุ่นโหลดเต็มพร้อมกัน → รอสั้นๆ แล้วลองรุ่นแรกอีกครั้ง
  if (sawTransient) {
    await sleep(900);
    const r = await tryModel(candidates[0]);
    if (r !== "next") return r;
    return {
      ok: false,
      error: "Gemini กำลังมีผู้ใช้เยอะ (รุ่นฟรีโหลดเต็มชั่วคราว) — กดส่งใหม่อีกครั้งในอีกสักครู่ ระบบจะสลับรุ่นให้อัตโนมัติ",
    };
  }

  return {
    ok: false,
    error: `${lastModelErr} — ลองตั้ง env GEMINI_MODEL เป็นรุ่นที่บัญชีมี (ดูได้ที่ aistudio.google.com)`,
  };
}

// ------------------------------------------------------- Claude (อัปเกรด/เสียเงิน)
async function callClaude(opts: GenerateOpts, turns: ChatMessage[]): Promise<AiResult> {
  const key = anthropicKey()!;
  const res = await fetch(ANTHROPIC_API, {
    method: "POST",
    ...timeLimit(opts, CLAUDE_MS),
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: opts.model ?? DEFAULT_CLAUDE_MODEL,
      // ไม่ส่ง temperature: Claude รุ่นปัจจุบันตอบ 400 ถ้าไม่ใช่ค่าเริ่มต้น
      // และการคิดก่อนตอบนับรวมใน max_tokens จึงเผื่อไว้
      max_tokens: Math.max(opts.maxTokens ?? 1024, 4096),
      output_config: {
        effort: "low",
        ...(opts.jsonSchema ? { format: { type: "json_schema", schema: opts.jsonSchema } } : {}),
      },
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
