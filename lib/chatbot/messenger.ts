import "server-only";
import crypto from "node:crypto";
import { isFacebookImage, PAGE_ID } from "./messenger-events";

// ต้องตั้ง: FB_PAGE_ACCESS_TOKEN, FB_APP_SECRET, FB_APP_ID, FB_VERIFY_TOKEN และ FB_BOT_MODE=on เมื่อพร้อมให้บอทตอบลูกค้าเพจ
const GRAPH = `https://graph.facebook.com/${process.env.FB_GRAPH_VERSION?.trim() || "v26.0"}`;
const MAX_TEXT = 1900; // Messenger จำกัดข้อความละ 2,000 ตัวอักษร

export function verifyMessengerSignature(body: string, header: string | null): boolean {
  const secret = process.env.FB_APP_SECRET?.trim();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(body).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
}

/** ส่งข้อความหาลูกค้า (ได้ภายใน 24 ชม. หลังลูกค้าทักล่าสุด) คืนข้อความผิดพลาดหรือ null */
export async function sendMessenger(psid: string, texts: string[], imageUrls: string[] = []): Promise<string | null> {
  const token = process.env.FB_PAGE_ACCESS_TOKEN?.trim();
  if (!token) return "ยังไม่ได้ตั้งค่า Facebook";
  const messages: Record<string, unknown>[] = imageUrls.map((url) => ({ attachment: { type: "image", payload: { url } } }));
  for (const text of texts) for (let i = 0; i < text.length; i += MAX_TEXT) messages.push({ text: text.slice(i, i + MAX_TEXT) });
  for (const message of messages) {
    try {
      const res = await fetch(`${GRAPH}/${PAGE_ID}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ recipient: { id: psid }, messaging_type: "RESPONSE", message }),
      });
      if (!res.ok) return `Facebook ตอบ ${res.status}: ${(await res.text()).slice(0, 200)}`;
    } catch (e) {
      return e instanceof Error ? e.message : "ส่งไม่สำเร็จ";
    }
  }
  return null;
}

/** ลิงก์รูปจาก Messenger หมดอายุได้ จึงโหลดเก็บตอนได้รับ */
export async function getFacebookImage(url: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  if (!isFacebookImage(url)) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const type = res.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res.ok || !/^image\/(png|jpe?g)$/.test(type)) return null;
  return { body: await res.arrayBuffer(), type };
}

/** ตรวจค่าที่ตั้งใน Vercel ตอนผูก webhook คืนเฉพาะผล ไม่มีค่าลับ */
export async function checkFacebookSetup(): Promise<string> {
  const env = (k: string) => process.env[k]?.trim();
  const missing = ["FB_APP_ID", "FB_APP_SECRET", "FB_PAGE_ACCESS_TOKEN"].filter((k) => !env(k));
  if (missing.length) return `ยังไม่ได้ตั้ง ${missing.join(", ")}`;
  // บอกแค่รูปแบบ เพื่อหาค่าที่วางผิดช่องหรือคัดลอกไม่ครบ
  const shape = [
    `app id ${/^\d{14,17}$/.test(env("FB_APP_ID")!) ? "รูปแบบถูก" : `รูปแบบผิด ยาว ${env("FB_APP_ID")!.length}`}`,
    `secret ${/^[0-9a-f]{32}$/.test(env("FB_APP_SECRET")!) ? "รูปแบบถูก" : `รูปแบบผิด ยาว ${env("FB_APP_SECRET")!.length}`}`,
    `token ${/^EAA\w{80,}$/.test(env("FB_PAGE_ACCESS_TOKEN")!) ? "รูปแบบถูก" : "รูปแบบผิด"} ยาว ${env("FB_PAGE_ACCESS_TOKEN")!.length}`,
    `app id ตรงกับเลขเพจ: ${env("FB_APP_ID") === PAGE_ID ? "ใช่" : "ไม่"}`,
  ].join(", ");
  // อ่านข้อมูลเพจตรงๆ ต้องมีสิทธิ์เพิ่ม จึงให้ Meta ตรวจ token แทน ซึ่งพิสูจน์ app id กับ secret ไปพร้อมกัน
  try {
    const res = await fetch(`${GRAPH}/debug_token?input_token=${encodeURIComponent(env("FB_PAGE_ACCESS_TOKEN")!)}`, {
      headers: { Authorization: `Bearer ${env("FB_APP_ID")}|${env("FB_APP_SECRET")}` }, signal: AbortSignal.timeout(8_000),
    });
    const { data, error } = (await res.json()) as {
      data?: { is_valid?: boolean; app_id?: string; profile_id?: string; type?: string; expires_at?: number; scopes?: string[] }; error?: { code?: number };
    };
    if (!data) return `${shape} / app id หรือ secret ไม่ถูก (error ${error?.code ?? res.status})`;
    return [
      shape, "app id และ secret ถูก", `token ${data.is_valid ? "ใช้ได้" : "ใช้ไม่ได้"} ชนิด ${data.type}`,
      `แอป ${data.app_id === env("FB_APP_ID") ? "ตรง" : "ไม่ตรง"}`, `เพจ ${data.profile_id === PAGE_ID ? "ตรง" : `ไม่ตรง (${data.profile_id})`}`,
      `หมดอายุ ${data.expires_at ? new Date(data.expires_at * 1000).toISOString() : "ไม่มี"}`, `สิทธิ์ ${(data.scopes ?? []).join(" ")}`,
    ].join(" / ");
  } catch { return `${shape} / ติดต่อ Meta ไม่ได้`; }
}

/** ผูก webhook ของแอปและเพจมาที่ SportShop เท่านั้น ทำซ้ำได้ คืนเฉพาะผล ไม่มีค่าลับ */
export async function connectPage(callbackUrl: string): Promise<string> {
  const env = (k: string) => process.env[k]?.trim() ?? "";
  const fields = "messages,message_echoes";
  const call = async (method: "GET" | "POST", path: string, token: string, body?: Record<string, string>) => {
    try {
      const res = await fetch(`${GRAPH}/${path}`, {
        method, headers: { Authorization: `Bearer ${token}` }, body: body && new URLSearchParams(body), signal: AbortSignal.timeout(20_000),
      });
      const r = (await res.json()) as { success?: boolean; data?: unknown; error?: { code?: number; message?: string } };
      // ข้อความของ Meta บางแบบพิมพ์ token กลับมา จึงตัดคำยาวออก
      if (r.error) return `error ${r.error.code} ${(r.error.message ?? "").replace(/[\w|]{30,}/g, "***").slice(0, 250)}`;
      return r.success ? "สำเร็จ" : JSON.stringify(r.data ?? null).slice(0, 600);
    } catch { return "ติดต่อ Meta ไม่ได้"; }
  };
  const app = `${env("FB_APP_ID")}|${env("FB_APP_SECRET")}`, page = env("FB_PAGE_ACCESS_TOKEN");
  const a = await call("POST", `${env("FB_APP_ID")}/subscriptions`, app, { object: "page", callback_url: callbackUrl, verify_token: env("FB_VERIFY_TOKEN"), fields });
  const b = await call("POST", `${PAGE_ID}/subscribed_apps`, page, { subscribed_fields: fields });
  const [c, d] = await Promise.all([call("GET", `${env("FB_APP_ID")}/subscriptions`, app), call("GET", `${PAGE_ID}/subscribed_apps`, page)]);
  return `แอป: ${a} / เพจ: ${b} / ตรวจแอป: ${c} / ตรวจเพจ: ${d}`;
}
