import "server-only";
import crypto from "node:crypto";
import { isFacebookImage } from "./messenger-events";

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
  const page = process.env.FB_PAGE_ID?.trim() || "me"; // token ของเพจระบุเพจอยู่แล้ว
  const token = process.env.FB_PAGE_ACCESS_TOKEN?.trim();
  if (!token) return "ยังไม่ได้ตั้งค่า Facebook";
  const messages: Record<string, unknown>[] = imageUrls.map((url) => ({ attachment: { type: "image", payload: { url } } }));
  for (const text of texts) for (let i = 0; i < text.length; i += MAX_TEXT) messages.push({ text: text.slice(i, i + MAX_TEXT) });
  for (const message of messages) {
    try {
      const res = await fetch(`${GRAPH}/${page}/messages`, {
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
