// ส่งข่าวถึงเพื่อนทุกคนของ LINE ร้าน เรียกเฉพาะหลังเจ้าของกดส่ง
// แยกจาก client.ts ซึ่งใช้ server-only เพื่อให้ทดสอบกับ LINE จำลองได้
const LINE_API_BASE = "https://api.line.me/v2/bot";
const token = () => process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim() || null;

async function getJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${LINE_API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token()}` }, signal: AbortSignal.timeout(6_000), cache: "no-store",
    });
    if (res.ok) return (await res.json()) as Record<string, unknown>;
    console.error("[line]", path.split("?")[0], res.status);
  } catch (err) {
    console.error("[line]", path.split("?")[0], err instanceof Error ? err.message : err);
  }
  return null;
}

/** เพื่อนที่ยังไม่บล็อก และข้อความที่ส่งได้อีกในเดือนนี้ (left null = ไม่จำกัด) คืน null ถ้าดูไม่ได้ */
export async function getLineReach(): Promise<{ audience: number; left: number | null } | null> {
  if (!token()) return null;
  // ยอดเพื่อนสรุปเป็นรายวันตามเวลา UTC+9 ยอดเมื่อวานอาจยังไม่พร้อม จึงถามย้อนสามวันพร้อมกัน
  const day = (back: number) => new Date(Date.now() + 9 * 3600_000 - back * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
  const [quota, used, ...days] = await Promise.all([
    getJson("/message/quota"), getJson("/message/quota/consumption"),
    ...[1, 2, 3].map((b) => getJson(`/insight/followers?date=${day(b)}`)),
  ]);
  const f = days.find((d) => d?.status === "ready" && typeof d.followers === "number");
  if (!f || !quota || !used || typeof used.totalUsage !== "number") return null;
  if (quota.type !== "none" && typeof quota.value !== "number") return null;
  return {
    audience: Math.max(0, Number(f.followers) - Number(f.blocks ?? 0)),
    left: quota.type === "none" ? null : Math.max(0, Number(quota.value) - used.totalUsage),
  };
}

/** ส่งถึงเพื่อนทุกคน retryKey เดิมทำให้ LINE ไม่ส่งซ้ำแม้เรียกอีกครั้ง */
export async function broadcastLine(text: string, retryKey: string): Promise<"sent" | "failed" | "unknown"> {
  const auth = token();
  if (!auth) return "failed";
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(`${LINE_API_BASE}/message/broadcast`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}`, "X-Line-Retry-Key": retryKey },
        body: JSON.stringify({ messages: [{ type: "text", text }] }), signal: AbortSignal.timeout(12_000),
      });
      if (res.ok || res.status === 409) return "sent"; // 409 = คำขอนี้ LINE รับไปแล้ว
      console.error("[line] broadcast", res.status, await res.text().catch(() => ""));
      // รอบสองที่ถูกปฏิเสธไม่ได้บอกว่ารอบแรกไม่ถึง
      if (res.status < 500) return i === 0 ? "failed" : "unknown";
    } catch (err) {
      console.error("[line] broadcast", err instanceof Error ? err.message : err);
    }
  }
  return "unknown";
}
