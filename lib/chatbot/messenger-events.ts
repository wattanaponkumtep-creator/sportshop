// แปลเหตุการณ์จากเพจว่าต้องทำอะไร แยกออกมาเพื่อทดสอบได้โดยไม่ต่อ Facebook
export type PageEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: {
    mid?: string; text?: string; is_echo?: boolean; app_id?: number | string;
    attachments?: { type: string; payload?: { url?: string; sticker_id?: number } }[];
  };
};
export type PagePlan =
  | { do: "ignore" }
  | { do: "probe"; psid: string }
  | { do: "owner"; psid: string; mid: string; text: string }
  | { do: "customer"; psid: string; mid: string; kind: string; text: string; imageUrls: string[] };

/** เพจ PUA SPORT sattahip (เลขสาธารณะ) แอปอาจผูกเพจอื่นของเจ้าของไว้ด้วย จึงรับเฉพาะเพจนี้ */
export const PAGE_ID = process.env.FB_PAGE_ID?.trim() || "437340089456685";
export const shopEvents = (entry: { id?: string; messaging?: PageEvent[] }[] = []) =>
  entry.filter((e) => String(e.id) === PAGE_ID).flatMap((e) => e.messaging ?? []);

/** ระหว่างลองต่อเพจ ตอบเฉพาะคนที่พิมพ์คำนี้ตรงตัว ลูกค้าคนอื่นยังคุยกับ AI ของ Meta ตามเดิม */
export const PROBE_WORD = "ทดสอบต่อเพจ";

export function planPageEvent(ev: PageEvent, live: boolean, appId: string | undefined): PagePlan {
  const m = ev.message;
  if (!m?.mid) return { do: "ignore" };
  if (!live) {
    return !m.is_echo && m.text?.trim() === PROBE_WORD && ev.sender?.id ? { do: "probe", psid: ev.sender.id } : { do: "ignore" };
  }
  if (m.is_echo) {
    // echo ของบอทเองไม่นับ ของคนตอบจากกล่องข้อความเพจ = เจ้าของคุยเอง
    return String(m.app_id ?? "") !== appId && ev.recipient?.id
      ? { do: "owner", psid: ev.recipient.id, mid: m.mid, text: m.text ?? "[ร้านส่งรูปหรือไฟล์]" } : { do: "ignore" };
  }
  if (!ev.sender?.id) return { do: "ignore" };
  const files = m.attachments ?? [];
  const sticker = files.some((a) => a.payload?.sticker_id);
  return {
    do: "customer", psid: ev.sender.id, mid: m.mid, text: m.text ?? "",
    kind: m.text ? "text" : sticker ? "sticker" : files[0]?.type ?? "other",
    imageUrls: sticker ? [] : files.filter((a) => a.type === "image").flatMap((a) => (a.payload?.url ? [a.payload.url] : [])),
  };
}

/** รับรูปจากที่เก็บของ Facebook เท่านั้น */
export function isFacebookImage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(fbcdn\.net|fbsbx\.com)$/.test(u.hostname);
  } catch { return false; }
}
