import "server-only";
import crypto from "node:crypto";

// ต้องตั้ง: FB_PAGE_ID, FB_PAGE_ACCESS_TOKEN, FB_APP_SECRET, FB_APP_ID, FB_VERIFY_TOKEN
const GRAPH = `https://graph.facebook.com/${process.env.FB_GRAPH_VERSION?.trim() || "v23.0"}`;
const MAX_TEXT = 1900; // Messenger จำกัดข้อความละ 2,000 ตัวอักษร

export function verifyMessengerSignature(body: string, header: string | null): boolean {
  const secret = process.env.FB_APP_SECRET?.trim();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(body).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
}

/** ส่งข้อความหาลูกค้า (ได้ภายใน 24 ชม. หลังลูกค้าทักล่าสุด) คืนข้อความผิดพลาดหรือ null */
export async function sendMessenger(psid: string, texts: string[]): Promise<string | null> {
  const page = process.env.FB_PAGE_ID?.trim();
  const token = process.env.FB_PAGE_ACCESS_TOKEN?.trim();
  if (!page || !token) return "ยังไม่ได้ตั้งค่า Facebook";
  for (const text of texts) {
    for (let i = 0; i < text.length; i += MAX_TEXT) {
      try {
        const res = await fetch(`${GRAPH}/${page}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ recipient: { id: psid }, messaging_type: "RESPONSE", message: { text: text.slice(i, i + MAX_TEXT) } }),
        });
        if (!res.ok) return `Facebook ตอบ ${res.status}: ${(await res.text()).slice(0, 200)}`;
      } catch (e) {
        return e instanceof Error ? e.message : "ส่งไม่สำเร็จ";
      }
    }
  }
  return null;
}
