import { after, NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { verifyLineSignature, getLineProfile, pushLineMessage, replyLineMessage, showLineLoading } from "@/lib/line/client";
import { broadcastLine, getLineReach } from "@/lib/line/broadcast";
import type { LineMessage } from "@/lib/line/client";
import { createDeps } from "@/lib/chatbot/deps";
import { handleInbound } from "@/lib/chatbot/engine";
import { handleCeo } from "@/lib/approvals/ceo";
import { createCeoChat, createStore, notifyApprovals, ownerIds, statusChanged, writePost } from "@/lib/approvals/store";
import { handleOwner, isOwnerText } from "@/lib/approvals/departments";
import type { Message } from "@/lib/approvals/core";

export const maxDuration = 60;

type LineEvent = {
  type: string;
  mode?: string;
  replyToken?: string;
  source?: { userId?: string; type?: string };
  message?: { id?: string; type: string; text?: string };
  timestamp?: number;
};

type WebhookBody = {
  destination?: string;
  events?: LineEvent[];
};

export async function POST(request: NextRequest) {
  const raw = await request.text();
  const signature = request.headers.get("x-line-signature");

  if (!verifyLineSignature(raw, signature)) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  const supabase = createServiceClient();

  for (const event of body.events ?? []) {
    const lineUserId = event.source?.userId ?? null;
    const messageText = event.message?.type === "text" ? event.message.text ?? null : null;

    let customerId: string | null = null;
    if (lineUserId) {
      const { data: channel } = await supabase
        .from("customer_channels")
        .select("customer_id")
        .eq("channel_type", "line_oa")
        .eq("external_id", lineUserId)
        .maybeSingle();
      customerId = (channel as { customer_id: string } | null)?.customer_id ?? null;
    }

    await supabase.from("line_webhook_events").insert({
      event_type: event.type,
      line_user_id: lineUserId,
      message_text: messageText,
      raw_payload: event as unknown as Record<string, unknown>,
      customer_id: customerId,
      linked_at: customerId ? new Date().toISOString() : null,
    });

    if (event.type === "follow" && lineUserId) {
      const profile = await getLineProfile(lineUserId);
      if (profile.ok && profile.displayName) {
        await supabase.from("line_webhook_events").insert({
          event_type: "profile_fetched",
          line_user_id: lineUserId,
          message_text: `Display name: ${profile.displayName}`,
          raw_payload: { displayName: profile.displayName, pictureUrl: profile.pictureUrl },
          customer_id: customerId,
          linked_at: customerId ? new Date().toISOString() : null,
        });
      }
    }
  }

  // บอทขายทำงานหลังตอบ 200 แล้ว ถ้าบอทพัง การบันทึกด้านบนยังทำงานเหมือนเดิม
  after(() => Promise.all((body.events ?? []).map(runChatbot)));

  return NextResponse.json({ ok: true });
}

async function runChatbot(event: LineEvent) {
  const userId = event.source?.userId;
  if (event.type !== "message" || event.source?.type !== "user" || event.mode === "standby" || !userId || !event.message?.id) return;
  let replyToken = event.replyToken;
  const sendOwner = async (messages: Message[]) => {
    const token = replyToken;
    replyToken = undefined;
    if (token && (await replyLineMessage(token, messages)).ok) return;
    const pushed = await pushLineMessage(userId, messages);
    if (!pushed.ok) throw new Error(pushed.error);
  };
  const ownerIo = {
    reply: sendOwner, typing: () => showLineLoading(userId), write: writePost, jobChanged: notifyApprovals,
    reach: getLineReach, broadcast: broadcastLine, statusChanged,
  };
  const messageId = event.message.id;
  // คำสั่งถึงแต่ละฝ่ายและการอนุมัติของเจ้าของร้าน ข้อความอื่นไปที่ handleInbound ซึ่งส่งของเจ้าของต่อให้ผู้ช่วย CEO
  const text = event.message.type === "text" ? event.message.text ?? "" : "";
  if (isOwnerText(text)) {
    let owner = false;
    try {
      owner = (await ownerIds()).includes(userId);
      if (owner && (await handleOwner(text, event.message.id, createStore(), ownerIo))) return;
    } catch (e) {
      console.error("[approvals] line", e instanceof Error ? e.message : e);
      if (owner) {
        await sendOwner([{ type: "text", text: "ระบบอนุมัติขัดข้อง ยังไม่ได้บันทึก ลองใหม่อีกครั้งครับ" }]).catch(() => {});
        return;
      }
    }
  }
  try {
    await handleInbound({
      channel: "line", externalId: userId, messageId: event.message.id,
      kind: event.message.type, text: event.message.text ?? "",
      typing: () => showLineLoading(userId),
      ceo: (convId) => handleCeo(text, messageId, createStore(), createCeoChat(convId, userId), ownerIo),
      reply: async (texts, buttons) => {
        const messages: LineMessage[] = texts.slice(0, 5).map((text) => ({ type: "text", text: text.slice(0, 5000) }));
        const last = messages.at(-1);
        if (buttons?.length && last?.type === "text") {
          last.quickReply = { items: buttons.slice(0, 13).map((b) => ({ type: "action", action: { type: "message", ...b } })) };
        }
        const token = replyToken;
        replyToken = undefined;
        if (token && (await replyLineMessage(token, messages)).ok) return;
        const pushed = await pushLineMessage(userId, messages); // token หมดอายุ
        if (!pushed.ok) throw new Error(pushed.error);
      },
    }, createDeps());
  } catch (e) {
    console.error("[chatbot] line", e instanceof Error ? e.message : e);
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, info: "LINE webhook endpoint — use POST" });
}
