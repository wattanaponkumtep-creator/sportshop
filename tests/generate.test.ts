import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import type { GenerateOpts, AiResult } from "@/lib/ai/generate";

// "server-only" มีเฉพาะตอน Next build จึงข้ามในเทสต์
const loader = Module as unknown as { _load: (id: string, ...rest: unknown[]) => unknown };
const load = loader._load;
loader._load = (id, ...rest) => (id === "server-only" ? {} : load(id, ...rest));
const generateText = async (o: GenerateOpts): Promise<AiResult> => (await import("@/lib/ai/generate")).generateText(o);

type Call = { model: string; config: Record<string, unknown> };

/** จำลอง Gemini: รุ่นใน slow ไม่ตอบเลยจนถูกตัดเวลา */
function fakeGemini(slow: string[]) {
  const calls: Call[] = [];
  delete process.env.ANTHROPIC_API_KEY;
  process.env.GEMINI_API_KEY = "test";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const model = url.match(/models\/([^:?]+):/)?.[1];
    if (!model) return Response.json({ models: ["gemini-3.8-flash", "gemini-2.5-flash"].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ["generateContent"] })) });
    calls.push({ model, config: JSON.parse(String(init.body)).generationConfig });
    if (!slow.includes(model)) return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] });
    return new Promise((_, no) => {
      const keep = setInterval(() => {}, 50);
      init.signal?.addEventListener("abort", () => { clearInterval(keep); no(init.signal!.reason); });
    });
  }) as typeof fetch;
  return calls;
}

test("AI ช้าทุกรุ่น ต้องคืน error ก่อน deadline ไม่ค้าง", async () => {
  fakeGemini(["gemini-3.8-flash", "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.0-flash"]);
  const start = Date.now();
  const r = await generateText({ prompt: "x", deadline: start + 300 });
  assert.equal(r.ok, false);
  assert.ok(Date.now() - start < 1500);
});

test("มี deadline: คิดสั้นตามแบบของแต่ละรุ่น ไม่มี deadline: เหมือนเดิม", async () => {
  const calls = fakeGemini([]);
  assert.equal((await generateText({ prompt: "x", deadline: Date.now() + 5000 })).ok, true);
  assert.equal(calls[0].model, "gemini-2.5-flash");
  assert.deepEqual(calls[0].config.thinkingConfig, { thinkingBudget: 0 });
  assert.equal(calls[0].config.temperature, undefined);
  process.env.GEMINI_MODEL = "gemini-3.8-flash";
  await generateText({ prompt: "x", deadline: Date.now() + 5000 });
  delete process.env.GEMINI_MODEL;
  assert.deepEqual(calls[1].config.thinkingConfig, { thinkingLevel: "low" });
  await generateText({ prompt: "x" });
  assert.equal(calls[2].config.thinkingConfig, undefined);
  assert.equal(calls[2].config.temperature, 0.7);
});

test("แชท: ใช้ Claude ก่อน ถ้า Claude ใช้ไม่ได้ให้ Gemini ตอบแทน", async () => {
  const calls = fakeGemini([]);
  const gemini = globalThis.fetch;
  process.env.ANTHROPIC_API_KEY = "test";
  let claudeOk = true;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).includes("anthropic")) return gemini(url, init);
    return claudeOk
      ? Response.json({ content: [{ type: "text", text: "claude" }] })
      : Response.json({ error: { message: "credit balance is too low" } }, { status: 400 });
  }) as typeof fetch;
  const ask = () => generateText({ prompt: "x", prefer: "anthropic", deadline: Date.now() + 5000 });
  assert.deepEqual(await ask(), { ok: true, text: "claude" });
  assert.equal(calls.length, 0);
  claudeOk = false;
  assert.deepEqual(await ask(), { ok: true, text: "ok" });
  delete process.env.ANTHROPIC_API_KEY;
});

test("คีย์ Claude ที่วางเกินมา ต้องดึงเฉพาะตัวคีย์ และไม่โชว์คีย์ในผลเช็ก", async () => {
  const realFetch = globalThis.fetch;
  let sent = "";
  globalThis.fetch = (async (_u: string, init: RequestInit) => {
    sent = (init.headers as Record<string, string>)["x-api-key"];
    return new Response("{}", { status: 401 });
  }) as typeof fetch;
  process.env.ANTHROPIC_API_KEY = ' ANTHROPIC_API_KEY="sk-ant-api03-ab_c\n-9" ';
  try {
    const r = await (await import("@/lib/ai/generate")).checkClaudeKey();
    assert.equal(sent, "sk-ant-api03-ab_c-9");
    assert.match(r, /^rejected 401 length=19 prefix=api$/);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
  }
});
