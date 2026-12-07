import { NextResponse, type NextRequest, after } from "next/server";
import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/server";
import {
  verifyLineSignature,
  getLineProfile,
  getLineMessageContent,
  pushLineMessage,
} from "@/lib/line/client";
import { r2PutObject, isR2Configured } from "@/lib/storage/r2";
import { parseSlipWithAI } from "@/lib/parser/ai-slip";
import { suggestJobForSlip } from "@/lib/jobs/suggest-slip-job";

type LineMessage = { id?: string; type: string; text?: string };
type LineEvent = {
  type: string;
  source?: { userId?: string; type?: string };
  message?: LineMessage;
  timestamp?: number;
};

type WebhookBody = {
  destination?: string;
  events?: LineEvent[];
};

type ServiceClient = ReturnType<typeof createServiceClient>;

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

    // รูปภาพ = อาจเป็นสลิปโอนเงิน → เก็บรูป + ให้ AI อ่าน (ทำหลังตอบ LINE)
    if (event.type === "message" && event.message?.type === "image" && event.message.id) {
      const messageId = event.message.id;

      // insert แถวใหม่ status 'processing' — ถ้าชน unique (event ซ้ำ) จะไม่ได้แถวกลับมา → ข้าม
      const { data: inserted } = await supabase
        .from("slip_candidates")
        .upsert(
          {
            line_message_id: messageId,
            line_user_id: lineUserId,
            customer_id: customerId,
            status: "processing",
          },
          { onConflict: "line_message_id", ignoreDuplicates: true },
        )
        .select("id")
        .maybeSingle();

      const candidateId = (inserted as { id: string } | null)?.id ?? null;
      if (candidateId) {
        after(async () => {
          await processSlip(supabase, candidateId, messageId, lineUserId, customerId);
        });
      }
    }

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

  return NextResponse.json({ ok: true });
}

// ดาวน์โหลดรูป → sha256 → เก็บ R2 → AI อ่านสลิป → อัปเดตแถว (ไม่บันทึกเงินเอง)
async function processSlip(
  supabase: ServiceClient,
  candidateId: string,
  messageId: string,
  lineUserId: string | null,
  customerId: string | null,
) {
  try {
    const content = await getLineMessageContent(messageId);
    if (!content.ok) {
      await supabase
        .from("slip_candidates")
        .update({ status: "error", error: content.error })
        .eq("id", candidateId);
      return;
    }

    const bytes = new Uint8Array(content.buffer);
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");

    // กันสลิปเดิมส่งซ้ำ: มี sha เดียวกันในแถวที่ pending/confirmed อยู่แล้ว → ติดธง
    const { data: dup } = await supabase
      .from("slip_candidates")
      .select("id")
      .eq("image_sha256", sha)
      .neq("id", candidateId)
      .in("status", ["pending", "confirmed"])
      .limit(1)
      .maybeSingle();
    const duplicateOf = (dup as { id: string } | null)?.id ?? null;

    // เก็บรูปลง R2 (uuid สุ่ม เพราะ R2 เปิดสาธารณะ)
    let imagePath: string | null = null;
    if (isR2Configured()) {
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const candidatePath = `line-slips/${ym}/${crypto.randomUUID()}.jpg`;
      const ok = await r2PutObject(candidatePath, bytes, content.contentType || "image/jpeg");
      if (ok) imagePath = candidatePath;
    }

    const ai = await parseSlipWithAI(content.buffer, content.contentType);
    if (!ai.ok) {
      await supabase
        .from("slip_candidates")
        .update({ status: "error", error: ai.error, image_path: imagePath, image_sha256: sha })
        .eq("id", candidateId);
      return;
    }

    const d = ai.data;
    const aiRaw: Record<string, unknown> = {
      ...(ai.raw && typeof ai.raw === "object" ? (ai.raw as Record<string, unknown>) : {}),
      ...(duplicateOf ? { duplicate_of: duplicateOf } : {}),
    };

    if (!d.is_slip) {
      await supabase
        .from("slip_candidates")
        .update({
          status: "not_slip",
          is_slip: false,
          image_path: imagePath,
          image_sha256: sha,
          ai_raw: aiRaw,
        })
        .eq("id", candidateId);
      return;
    }

    const suggestedJobId = await suggestJobForSlip(supabase, customerId, d.amount);

    let transferredAt: string | null = null;
    if (d.transferred_at) {
      const dt = new Date(d.transferred_at);
      if (!Number.isNaN(dt.getTime())) transferredAt = dt.toISOString();
    }

    await supabase
      .from("slip_candidates")
      .update({
        status: "pending",
        is_slip: true,
        amount: d.amount,
        transferred_at: transferredAt,
        bank: d.bank,
        sender_name: d.sender_name,
        receiver_name: d.receiver_name,
        reference: d.reference,
        ai_raw: aiRaw,
        suggested_job_id: suggestedJobId,
        image_path: imagePath,
        image_sha256: sha,
      })
      .eq("id", candidateId);

    // (ปิดไว้เป็นค่าเริ่มต้น) ตอบลูกค้าว่าได้รับสลิปแล้ว
    if (lineUserId && d.amount) {
      const { data: shop } = await supabase
        .from("shop_info")
        .select("slip_auto_reply")
        .eq("id", 1)
        .maybeSingle();
      if ((shop as { slip_auto_reply?: boolean } | null)?.slip_auto_reply) {
        await pushLineMessage(lineUserId, [
          {
            type: "text",
            text: `ได้รับสลิป ${Number(d.amount).toLocaleString("th-TH")} บาทแล้วครับ รอร้านตรวจสอบสักครู่ 🙏`,
          },
        ]);
      }
    }
  } catch (err) {
    await supabase
      .from("slip_candidates")
      .update({ status: "error", error: err instanceof Error ? err.message : "Unknown error" })
      .eq("id", candidateId);
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, info: "LINE webhook endpoint — use POST" });
}
