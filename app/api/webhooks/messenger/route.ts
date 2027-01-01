import { after, NextResponse, type NextRequest } from "next/server";
import { createDeps } from "@/lib/chatbot/deps";
import { handleInbound, ownerRepliedElsewhere } from "@/lib/chatbot/engine";
import { planPageEvent, shopEvents, type PageEvent } from "@/lib/chatbot/messenger-events";
import { checkFacebookSetup, connectPage, sendMessenger, verifyMessengerSignature } from "@/lib/chatbot/messenger";

export const maxDuration = 60;

/** Meta เรียกครั้งเดียวตอนผูก webhook */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const token = process.env.FB_VERIFY_TOKEN?.trim();
  if (token && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === token) {
    after(async () => console.log("[messenger] setup", await checkFacebookSetup()));
    return new NextResponse(p.get("hub.challenge") ?? "");
  }
  // สั่งผูก webhook จากฝั่งร้าน ที่อยู่ปลายทางตายตัว ไม่รับจากคำขอ และผลดูได้ใน log เท่านั้น
  if (token && p.get("hub.mode") === "connect" && p.get("hub.verify_token") === token) {
    const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
    if (!site.startsWith("https://")) return new NextResponse("no site url", { status: 500 });
    after(async () => console.log("[messenger] connect", await connectPage(`${site}/api/webhooks/messenger`)));
    return new NextResponse("started");
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyMessengerSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  let body: { object?: string; entry?: { id?: string; messaging?: PageEvent[] }[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }
  if (body.object !== "page") return NextResponse.json({ ok: true });

  const events = shopEvents(body.entry);
  // ยังไม่ตั้ง FB_BOT_MODE=on = ลองต่อเพจ ตอบเฉพาะคำทดสอบ
  const live = process.env.FB_BOT_MODE?.trim() === "on";
  after(() => Promise.all(events.map(async (ev) => {
    const p = planPageEvent(ev, live, process.env.FB_APP_ID?.trim());
    if (p.do === "ignore") return;
    try {
      if (p.do === "probe") {
        const error = await sendMessenger(p.psid, ["ต่อเพจกับ SportShop สำเร็จแล้วครับ"]);
        if (error) throw new Error(error);
        return;
      }
      const deps = createDeps();
      if (p.do === "owner") return await ownerRepliedElsewhere("messenger", p.psid, p.text, p.mid, deps);
      await handleInbound({
        channel: "messenger", externalId: p.psid, messageId: p.mid, kind: p.kind, text: p.text, imageUrls: p.imageUrls,
        reply: async (texts) => {
          const error = await sendMessenger(p.psid, texts);
          if (error) throw new Error(error);
        },
      }, deps);
    } catch (e) {
      console.error("[chatbot] messenger", e instanceof Error ? e.message : e);
    }
  })));
  return NextResponse.json({ ok: true });
}
