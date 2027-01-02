import "server-only";
// เชื่อมบอทขายเข้ากับฐานข้อมูล LINE Facebook และ AI ที่ร้านตั้งไว้
import { createServiceClient } from "@/lib/supabase/server";
import { getLineImage, getLineProfile, pushLineMessage, type LineMessage } from "@/lib/line/client";
import { isR2Configured, r2PathFromUrl, r2PublicUrl, r2PutObject } from "@/lib/storage/r2";
import { generateText } from "@/lib/ai/generate";
import type { ChatBotSettings, ChatConversation } from "@/lib/types/database";
import { EMPTY_ORDER, type Conversation, type Deps, type Image, type Settings } from "./engine";
import { orderSchema } from "./order";
import { getFacebookImage, sendMessenger } from "./messenger";
import { createJobs } from "./jobs";
import { notifyApprovals } from "@/lib/approvals/store";

/** ลูกค้าที่ทักมาภายในกี่วันก่อนเปิดบอท ถือว่าเจ้าของคุยอยู่ */
/** ลืมพิมพ์ เลิกลอง ก็กลับเป็น CEO เอง */
const TRY_MS = 2 * 3600_000;
const EXISTING_CHAT_DAYS = 14;
const MAX_IMAGE = 10 * 1024 * 1024; // ขีดจำกัดของข้อความรูปใน LINE
/** รูปแบบที่ส่งห่างกันเกินนี้ถือเป็นคนละชุด รูปเก่าที่ลืมไว้จะไม่ติดไปด้วย */
const BATCH_GAP_MS = 10 * 60_000;

type ImageRow = { id: string; source_id: string; url: string; preview_url: string; created_at: string };
const IMAGE = "id, source_id, url, preview_url, created_at";
const toImage = (r: ImageRow): Image => ({ id: r.id, url: r.url, preview: r.preview_url });

/** LINE รับครั้งละ 5 ข้อความ รวมไว้ในครั้งเดียวเพื่อประหยัดโควตา */
async function pushLine(to: string, messages: LineMessage[]) {
  for (let i = 0; i < messages.length; i += 5) {
    const r = await pushLineMessage(to, messages.slice(i, i + 5));
    if (!r.ok) return r;
  }
  return { ok: true as const, error: undefined, status: undefined };
}
const imageMessage = (i: Image): LineMessage => ({ type: "image", originalContentUrl: i.url, previewImageUrl: i.preview });

function toConversation(r: ChatConversation): Conversation {
  const order = orderSchema.safeParse(r.order_data ?? {});
  return {
    id: r.id, ref: r.ref, channel: r.channel, externalId: r.external_id, name: r.display_name,
    mode: r.mode, stage: r.stage, order: order.success ? order.data : EMPTY_ORDER,
    quotedKey: r.quoted_key, quotationId: r.quotation_id, lastAlertAt: r.last_alert_at, ownerCleared: r.owner_cleared, pending: r.pending ?? [],
    designSince: r.design_since ?? null, designChasedAt: r.design_chased_at ?? null,
  };
}

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function createDeps(): Deps {
  const db = createServiceClient();
  const jobs = createJobs(db, r2PathFromUrl);

  let deadline: number | undefined;
  const deps: Deps = {
    async llm({ system, turns, jsonSchema }) {
      // Vercel ตัดงานที่ 60 วินาที ต้องเหลือเวลาส่งต่อให้เจ้าของถ้า AI ช้า
      deadline ??= Date.now() + 38_000;
      const r = await generateText({
        system,
        messages: turns.map((t) => ({ role: t.role, text: t.text })),
        jsonSchema, maxTokens: 4096, temperature: 0.3, prefer: "anthropic", deadline,
      });
      if (!r.ok) throw new Error(r.error);
      return r.text;
    },
    async settings(): Promise<Settings> {
      const row = must(await db.from("chat_bot_settings").select("*").eq("id", 1).maybeSingle()) as ChatBotSettings | null;
      return { mode: row?.mode ?? "off", ownerLineIds: row?.owner_line_ids ?? [], enabledAt: row?.enabled_at ?? null };
    },
    async setMode(mode) {
      const now = new Date().toISOString();
      must(await db.from("chat_bot_settings")
        .update({ mode, updated_at: now, ...(mode === "on" ? { enabled_at: now } : {}) } as never).eq("id", 1).select("id"));
    },
    async conversation(channel, externalId, s) {
      const find = async () => must(await db.from("chat_conversations").select("*")
        .eq("channel", channel).eq("external_id", externalId).maybeSingle()) as ChatConversation | null;
      const found = await find();
      if (found) return toConversation(found);

      let human = false;
      let name: string | null = null;
      if (channel === "line") {
        if (!s.ownerLineIds.includes(externalId) && s.enabledAt) {
          const from = new Date(Date.parse(s.enabledAt) - EXISTING_CHAT_DAYS * 86_400_000).toISOString();
          const earlier = must(await db.from("line_webhook_events").select("id").eq("event_type", "message")
            .eq("line_user_id", externalId).gte("created_at", from).lt("created_at", s.enabledAt).limit(1));
          human = (earlier ?? []).length > 0;
        }
        name = (await getLineProfile(externalId)).displayName ?? null;
      }
      const { error } = await db.from("chat_conversations")
        .insert({ channel, external_id: externalId, display_name: name, mode: human ? "human" : "bot" } as never);
      if (error && error.code !== "23505") throw new Error(error.message); // 23505 = อีกข้อความสร้างไปก่อนแล้ว
      return toConversation((await find())!);
    },
    async byRef(ref) {
      const r = must(await db.from("chat_conversations").select("*").eq("ref", ref).maybeSingle()) as ChatConversation | null;
      return r ? toConversation(r) : null;
    },
    async save(id, p) {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (p.mode !== undefined) patch.mode = p.mode;
      if (p.stage !== undefined) patch.stage = p.stage;
      if (p.order !== undefined) patch.order_data = p.order;
      if (p.quotedKey !== undefined) patch.quoted_key = p.quotedKey;
      if (p.quotationId !== undefined) patch.quotation_id = p.quotationId;
      if (p.lastAlertAt !== undefined) patch.last_alert_at = p.lastAlertAt;
      if (p.designSince !== undefined) patch.design_since = p.designSince;
      if (p.designChasedAt !== undefined) patch.design_chased_at = p.designChasedAt;
      if (p.pending !== undefined) patch.pending = p.pending;
      if (p.ownerCleared !== undefined) patch.owner_cleared = p.ownerCleared;
      must(await db.from("chat_conversations").update(patch as never).eq("id", id).select("id"));
    },
    async moveStage(id, from, to) {
      const rows = must(await db.from("chat_conversations")
        .update({ stage: to, updated_at: new Date().toISOString() } as never).eq("id", id).in("stage", from).select("id"));
      return (rows ?? []).length > 0;
    },
    async addMessage(convId, role, kind, body, externalId) {
      const { data, error } = await db.from("chat_messages")
        .insert({ conversation_id: convId, role, kind, body, external_id: externalId ?? null } as never).select("seq").single();
      if (error?.code === "23505") return null;
      if (error) throw new Error(error.message);
      return (data as unknown as { seq: number }).seq;
    },
    async latestCustomerSeq(convId) {
      const row = must(await db.from("chat_messages").select("seq").eq("conversation_id", convId).eq("role", "customer")
        .order("seq", { ascending: false }).limit(1).maybeSingle()) as { seq: number } | null;
      return row?.seq ?? 0;
    },
    async trying(convId) {
      const row = must(await db.from("chat_messages").select("body, created_at").eq("conversation_id", convId).eq("kind", "ceo_try")
        .order("seq", { ascending: false }).limit(1).maybeSingle()) as { body: string; created_at: string } | null;
      return row?.body === "on" && Date.now() - Date.parse(row.created_at) < TRY_MS;
    },
    async setTrying(convId, on) {
      must(await db.from("chat_messages").insert({ conversation_id: convId, role: "owner", kind: "ceo_try", body: on ? "on" : "off" } as never).select("seq"));
    },
    async history(convId) {
      const rows = (must(await db.from("chat_messages").select("role, body").eq("conversation_id", convId).not("kind", "in", "(ceo,ceo_try)")
        .order("seq", { ascending: false }).limit(40)) ?? []) as { role: string; body: string }[];
      const turns: { role: "user" | "assistant"; text: string }[] = [];
      for (const r of rows.reverse()) {
        const role = r.role === "customer" ? "user" : "assistant";
        const last = turns.at(-1);
        // รวมข้อความฝั่งเดียวกันที่ติดกัน และเริ่มด้วยลูกค้าเสมอ
        if (last?.role === role) last.text += `\n${r.body}`;
        else if (last || role === "user") turns.push({ role, text: r.body });
      }
      return turns;
    },
    async saveOrder(c, q) {
      const o = c.order;
      const values = {
        customer_name: o.team_name || o.contact_name || c.name || `ลูกค้าแชท #${c.ref}`,
        customer_phone: o.phone || null,
        product_name: o.items.length === 1 ? q.lines[0].label : `เสื้อพิมพ์ลาย ${o.items.length} แบบ`,
        quantity: q.shirtQty,
        unit_price: q.lines[0].unit,
        items: q.lines,
        subtotal: q.total, discount: 0, total: q.total,
        deposit_pct: 50, deposit_amount: q.deposit,
        note: [
          `ปิดการขายโดย AI ทาง ${c.channel === "line" ? "LINE OA" : "Facebook"} (#${c.ref})`,
          o.contact_name && `ผู้สั่ง: ${o.contact_name}`, `ต้องใช้: ${o.needed_by}`,
          o.delivery && `จัดส่ง: ${o.delivery}`, `แบบ: ${o.design_brief}`, "ยอดยังไม่รวมค่าส่ง",
        ].filter(Boolean).join("\n"),
        status: "accepted",
      };
      const query = c.quotationId
        ? db.from("quotations").update(values as never).eq("id", c.quotationId)
        : db.from("quotations").insert(values as never);
      const row = must(await query.select("id, quote_code").single()) as unknown as { id: string; quote_code: string };
      return { id: row.id, code: row.quote_code, job: await jobs.open(row.id, row.quote_code, c, q) };
    },
    async trackJob(id, e) {
      const job = await jobs.track(id, e);
      if (job && e.type === "deposit") await notifyApprovals(job.id); // มัดจำเข้าแล้ว ให้ฝ่ายประสานโรงงานตรวจต่อ
      return job;
    },
    async bankInfo() {
      const row = must(await db.from("shop_info").select("bank_info").eq("id", 1).maybeSingle()) as { bank_info: string | null } | null;
      return row?.bank_info?.trim() || null;
    },
    async push(c, texts, images = []) {
      if (c.channel === "messenger") return sendMessenger(c.externalId, texts, images.map((i) => i.url));
      const r = await pushLine(c.externalId, [...images.map(imageMessage), ...texts.map((text) => ({ type: "text" as const, text }))]);
      return r.ok ? null : r.error ?? "ไม่ทราบสาเหตุ";
    },
    async notifyOwner(s, text, images = []) {
      for (const id of s.ownerLineIds) {
        const r = await pushLine(id, [{ type: "text", text: text.slice(0, 4900) }, ...images.slice(0, 9).map(imageMessage)]);
        await db.from("notifications").insert({
          customer_id: null, channel: "line_oa", template: "chatbot_alert", payload: { user_id: id, text },
          status: r.ok ? "sent" : "failed", sent_at: r.ok ? new Date().toISOString() : null,
        });
        if (!r.ok) console.error("[chatbot] แจ้งเจ้าของไม่สำเร็จ", r.status, r.error);
      }
      if (!s.ownerLineIds.length) console.error("[chatbot] ยังไม่ได้ตั้ง LINE เจ้าของร้านใน chat_bot_settings");
    },
    async saveImage(messageId, convId, url) {
      try {
        const seen = must(await db.from("chat_images").select("id").eq("source_id", messageId).maybeSingle());
        if (seen) return "duplicate";
        if (!isR2Configured()) throw new Error("ยังไม่ได้ตั้งค่าที่เก็บรูป");
        const [full, small] = url ? [await getFacebookImage(url), null] : await Promise.all([getLineImage(messageId), getLineImage(messageId, true)]);
        if (!full) return "failed";
        if (full.body.byteLength > MAX_IMAGE) return "too_big";
        const ext = (t: string) => (t === "image/png" ? "png" : "jpg");
        const base = `chat/${crypto.randomUUID()}`;
        const path = `${base}.${ext(full.type)}`;
        const previewPath = small ? `${base}-s.${ext(small.type)}` : path;
        const put = await Promise.all([r2PutObject(path, full.body, full.type), small ? r2PutObject(previewPath, small.body, small.type) : true]);
        if (put.includes(false)) throw new Error("อัปโหลดไม่สำเร็จ");
        const { error } = await db.from("chat_images").insert({
          source_id: messageId, role: convId ? "customer" : "owner", conversation_id: convId,
          url: r2PublicUrl(path), preview_url: r2PublicUrl(previewPath),
        } as never);
        if (error?.code === "23505") return "duplicate";
        if (error) throw new Error(error.message);
        return "ok";
      } catch (e) {
        console.error("[chatbot] image", e instanceof Error ? e.message : e);
        return "failed";
      }
    },
    async waitingDesigns() {
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const rows = (must(await db.from("chat_images").select(IMAGE).eq("role", "owner").is("used_at", null)
        .gte("created_at", since).order("created_at", { ascending: false }).limit(20)) ?? []) as unknown as ImageRow[];
      const end = rows.findIndex((r, i) => i > 0 && Date.parse(rows[i - 1].created_at) - Date.parse(r.created_at) > BATCH_GAP_MS);
      return (end < 0 ? rows : rows.slice(0, end)).reverse().map((r) => ({ ...toImage(r), messageId: r.source_id }));
    },
    async claimDesigns(ids, convId) {
      if (!ids.length) return [];
      const rows = (must(await db.from("chat_images").update({ used_at: new Date().toISOString(), conversation_id: convId } as never)
        .in("id", ids).is("used_at", null).select(IMAGE)) ?? []) as unknown as ImageRow[];
      return rows.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toImage);
    },
    async releaseDesigns(ids) {
      if (ids.length) must(await db.from("chat_images").update({ used_at: null, conversation_id: null } as never).in("id", ids).select("id"));
    },
    async takeCustomerImages(convId) {
      const rows = (must(await db.from("chat_images").update({ used_at: new Date().toISOString() } as never)
        .eq("role", "customer").eq("conversation_id", convId).is("used_at", null).select(IMAGE)) ?? []) as unknown as ImageRow[];
      return rows.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toImage);
    },
    async openDesigns() {
      const rows = (must(await db.from("chat_conversations").select("*").in("stage", ["designing", "design_review"])
        .order("design_since", { ascending: true, nullsFirst: true })) ?? []) as unknown as ChatConversation[];
      return rows.map(toConversation);
    },
    async resetConversation(id) {
      must(await db.from("chat_messages").delete().eq("conversation_id", id).select("id"));
      must(await db.from("chat_conversations").update({
        mode: "bot", stage: "selling", order_data: {}, quoted_key: null, quotation_id: null,
        last_alert_at: null, owner_cleared: false, pending: [], design_since: null, design_chased_at: null,
      } as never).eq("id", id).select("id"));
    },
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => new Date(),
    siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, ""),
  };
  return deps;
}
