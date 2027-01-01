import { after, NextResponse, type NextRequest } from "next/server";
import { createDeps } from "@/lib/chatbot/deps";
import { handleInbound, ownerRepliedElsewhere } from "@/lib/chatbot/engine";
import { sendMessenger, verifyMessengerSignature } from "@/lib/chatbot/messenger";

export const maxDuration = 60;

type Event = {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: { mid?: string; text?: string; is_echo?: boolean; app_id?: number | string; attachments?: { type: string }[] };
};

/** Meta เรียกครั้งเดียวตอนผูก webhook */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const token = process.env.FB_VERIFY_TOKEN?.trim();
  if (token && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === token) {
    return new NextResponse(p.get("hub.challenge") ?? "");
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyMessengerSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  let body: { object?: string; entry?: { messaging?: Event[] }[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }
  if (body.object !== "page") return NextResponse.json({ ok: true });

  const events = (body.entry ?? []).flatMap((e) => e.messaging ?? []);
  after(() => Promise.all(events.map(async (ev) => {
    const msg = ev.message;
    if (!msg?.mid) return;
    try {
      const deps = createDeps();
      if (msg.is_echo) {
        // echo ของบอทเองไม่นับ ของคนตอบจากกล่องข้อความเพจ = เจ้าของคุยเอง
        if (String(msg.app_id ?? "") !== process.env.FB_APP_ID?.trim() && ev.recipient?.id) {
          await ownerRepliedElsewhere("messenger", ev.recipient.id, msg.text ?? "[ร้านส่งรูปหรือไฟล์]", msg.mid, deps);
        }
        return;
      }
      const psid = ev.sender?.id;
      if (!psid) return;
      await handleInbound({
        channel: "messenger", externalId: psid, messageId: msg.mid,
        kind: msg.text ? "text" : msg.attachments?.[0]?.type ?? "other",
        text: msg.text ?? "",
        reply: async (texts) => {
          const error = await sendMessenger(psid, texts);
          if (error) throw new Error(error);
        },
      }, deps);
    } catch (e) {
      console.error("[chatbot] messenger", e instanceof Error ? e.message : e);
    }
  })));
  return NextResponse.json({ ok: true });
}
