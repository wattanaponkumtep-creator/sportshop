import "server-only";
import crypto from "node:crypto";

const LINE_API_BASE = "https://api.line.me/v2/bot";

export type QuickReply = { items: { type: "action"; action: { type: "message"; label: string; text: string } }[] };
export type LineMessage =
  | { type: "text"; text: string; quickReply?: QuickReply }
  | { type: "image"; originalContentUrl: string; previewImageUrl: string }
  | { type: "sticker"; packageId: string; stickerId: string }
  | { type: "flex"; altText: string; contents: Record<string, unknown> };

function getEnv(name: string): string | null {
  return process.env[name]?.trim() || null;
}

export function isLineConfigured(): boolean {
  return !!(getEnv("LINE_CHANNEL_ACCESS_TOKEN") && getEnv("LINE_CHANNEL_SECRET"));
}

/**
 * Send a push message to a single LINE user via Messaging API.
 * Returns { ok, error?, status? }.
 */
export async function pushLineMessage(userId: string, messages: LineMessage[]): Promise<{
  ok: boolean;
  error?: string;
  status?: number;
}> {
  const token = getEnv("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) {
    return { ok: false, error: "LINE_CHANNEL_ACCESS_TOKEN not configured" };
  }

  try {
    const res = await fetch(`${LINE_API_BASE}/message/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ to: userId, messages }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { ok: false, status: res.status, error: text || `LINE API error ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

/** ตอบกลับด้วย reply token (ไม่นับโควตาข้อความ แต่ token ใช้ได้ครั้งเดียวและหมดอายุเร็ว) */
export async function replyLineMessage(replyToken: string, messages: LineMessage[]): Promise<{ ok: boolean; error?: string }> {
  const token = getEnv("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) return { ok: false, error: "LINE_CHANNEL_ACCESS_TOKEN not configured" };
  try {
    const res = await fetch(`${LINE_API_BASE}/message/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ replyToken, messages }),
    });
    return res.ok ? { ok: true } : { ok: false, error: (await res.text()) || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

/** ดาวน์โหลดรูปที่ส่งมาในแชท (LINE เก็บไว้ชั่วคราว ต้องโหลดตอนได้รับ) */
export async function getLineImage(messageId: string, preview = false): Promise<{ body: ArrayBuffer; type: string } | null> {
  const token = getEnv("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) return null;
  try {
    const res = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content${preview ? "/preview" : ""}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) { console.error("[line] image", res.status); return null; }
    return { body: await res.arrayBuffer(), type: res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg" };
  } catch (err) {
    console.error("[line] image", err instanceof Error ? err.message : err);
    return null;
  }
}

/** แสดงจุดกำลังพิมพ์ในแชท หายเองเมื่อมีข้อความส่งไป พลาดได้ไม่กระทบการตอบ */
export async function showLineLoading(userId: string): Promise<void> {
  const token = getEnv("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) return;
  try {
    const res = await fetch(`${LINE_API_BASE}/chat/loading/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ chatId: userId, loadingSeconds: 50 }),
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) console.warn("[line] loading", res.status, await res.text());
  } catch (err) {
    console.warn("[line] loading", err instanceof Error ? err.message : err);
  }
}

/**
 * Verify LINE webhook signature.
 * https://developers.line.biz/en/reference/messaging-api/#signature-validation
 */
export function verifyLineSignature(body: string, signature: string | null): boolean {
  if (!signature) return false;
  const secret = getEnv("LINE_CHANNEL_SECRET");
  if (!secret) return false;

  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(body);
  const expected = hmac.digest("base64");

  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch {
    return false;
  }
}

/**
 * Get LINE user profile (display name, picture).
 */
export async function getLineProfile(userId: string): Promise<{
  ok: boolean;
  displayName?: string;
  pictureUrl?: string;
  error?: string;
}> {
  const token = getEnv("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) return { ok: false, error: "Not configured" };

  try {
    const res = await fetch(`${LINE_API_BASE}/profile/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { displayName?: string; pictureUrl?: string };
    return { ok: true, displayName: data.displayName, pictureUrl: data.pictureUrl };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}
