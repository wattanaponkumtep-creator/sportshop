// ลำดับงานของบอทขาย: รับข้อความ → ให้ AI ตอบ → ปิดออเดอร์ → เจ้าของออกแบบ → ลูกค้าอนุมัติ → รับสลิป → แจ้งเจ้าของ
// ไม่ผูกกับ LINE, Facebook หรือฐานข้อมูลโดยตรง เพื่อให้ทดสอบได้โดยไม่แตะระบบจริง
import { askedDiscount, think, type BotReply, type Llm, type Stage, type Turn } from "./brain";
import { FABRICS, priceTable, SIZE_CHART_TEXT } from "./catalog";
import { baht, EMPTY_ORDER, isRush, mergeOrder, missingToClose, noLowerPrice, orderKey, quoteOrder, quoteChat, quoteText, type Order, type Quote } from "./order";

export type Channel = "line" | "messenger";
/** เรื่องที่รอเจ้าของตอบ ask = คุยและปิดการขายต่อได้, ai = บอทตอบไม่ได้, ที่เหลือห้ามปิดออเดอร์หรือขอมัดจำจนกว่าเจ้าของจะตอบ */
export type Pending = { kind: "ask" | "ai" | "hold" | "rush" | "price"; q: string };
export type Conversation = {
  id: string;
  ref: number;
  channel: Channel;
  externalId: string;
  name: string | null;
  mode: "bot" | "human";
  stage: Stage;
  order: Order;
  quotedKey: string | null;
  quotationId: string | null;
  lastAlertAt: string | null;
  /** เจ้าของดูเรื่องงานด่วนหรือแบบพิเศษแล้วสั่ง "ต่อ" บอทจึงไม่ส่งต่อด้วยเหตุเดิมซ้ำ */
  ownerCleared: boolean;
  pending: Pending[];
  /** เริ่มรอเจ้าของออกแบบเมื่อไร และทวงเจ้าของล่าสุดเมื่อไร */
  designSince: string | null;
  designChasedAt: string | null;
};
export type JobRef = { id: string; code: string; note?: string };
export type JobEvent =
  | { type: "design_sent"; images: Image[] }
  | { type: "design_changes"; note: string }
  | { type: "approved"; total: number }
  | { type: "deposit"; amount: number }
  | { type: "dropped" };
export type Image = { id: string; url: string; preview: string };
export type QuickButton = { label: string; text: string };
export type Settings = { mode: "off" | "test" | "on"; ownerLineIds: string[]; enabledAt: string | null };
export type Inbound = {
  channel: Channel;
  externalId: string;
  messageId: string;
  kind: string; // text, image, sticker, ...
  /** ลิงก์รูปจาก Messenger (LINE โหลดจาก messageId) */
  imageUrls?: string[];
  text: string;
  /** ส่งคำตอบให้ลูกค้าคนนี้ (LINE ใช้ reply token ก่อน) */
  reply: (texts: string[], buttons?: QuickButton[]) => Promise<void>;
  /** ส่งข้อความภาษาพูดของเจ้าของให้ผู้ช่วย CEO */
  ceo?: (convId: string) => Promise<void>;
  /** แสดงว่ากำลังพิมพ์ ถ้าช่องทางรองรับ */
  typing?: () => Promise<void>;
};

export interface Deps {
  llm: Llm;
  settings(): Promise<Settings>;
  setMode(mode: Settings["mode"]): Promise<void>;
  /** หาหรือสร้างบทสนทนา ลูกค้าที่กำลังคุยกับเจ้าของอยู่ก่อนเปิดบอทจะเริ่มที่ mode human */
  conversation(channel: Channel, externalId: string, s: Settings): Promise<Conversation>;
  byRef(ref: number): Promise<Conversation | null>;
  save(id: string, patch: Partial<Pick<Conversation, "mode" | "stage" | "order" | "quotedKey" | "quotationId" | "lastAlertAt" | "ownerCleared" | "pending" | "designSince" | "designChasedAt">>): Promise<void>;
  /** ย้ายขั้นแบบครั้งเดียว คืน false ถ้าขั้นเปลี่ยนไปแล้ว (กันปิดออเดอร์ซ้ำ) */
  moveStage(id: string, from: Stage[], to: Stage): Promise<boolean>;
  /** บันทึกข้อความ คืน null ถ้าเคยรับแล้ว */
  addMessage(convId: string, role: "customer" | "bot" | "owner", kind: string, body: string, externalId?: string): Promise<number | null>;
  latestCustomerSeq(convId: string): Promise<number>;
  history(convId: string): Promise<Turn[]>;
  /** สร้างใบเสนอราคาและเปิดงานใน SportShop ที่ขั้นออกแบบ หรือแก้ของเดิมถ้าลูกค้าแก้ออเดอร์ job เป็น null ถ้าเปิดงานไม่สำเร็จ */
  saveOrder(c: Conversation, q: Quote): Promise<{ id: string; code: string; job: JobRef | null }>;
  /** เดินงานใน SportShop ตามแชท คืน null ถ้าไม่มีงานผูกอยู่หรือบันทึกไม่สำเร็จ */
  trackJob(quotationId: string, e: JobEvent): Promise<JobRef | null>;
  bankInfo(): Promise<string | null>;
  /** ส่งหาลูกค้าโดยไม่มี reply token คืนข้อความผิดพลาดถ้าส่งไม่ได้ */
  push(c: Conversation, texts: string[], images?: Image[]): Promise<string | null>;
  notifyOwner(s: Settings, text: string, images?: Image[]): Promise<void>;
  /** เก็บรูปจากแชท convId คือลูกค้าที่ส่งมา หรือ null ถ้าเป็นรูปแบบจากเจ้าของ */
  saveImage(messageId: string, convId: string | null, url?: string): Promise<"ok" | "duplicate" | "too_big" | "failed">;
  /** รูปแบบจากเจ้าของชุดล่าสุดที่ยังไม่ได้ส่งให้ใคร เรียงเก่าไปใหม่ */
  waitingDesigns(): Promise<(Image & { messageId: string })[]>;
  /** จองรูปแบบครั้งเดียว คืนเฉพาะรูปที่จองได้ กันส่งซ้ำ convId null = ทิ้ง */
  claimDesigns(ids: string[], convId: string | null): Promise<Image[]>;
  releaseDesigns(ids: string[]): Promise<void>;
  /** รูปของลูกค้าที่ยังไม่ได้ส่งให้เจ้าของดู แล้วถือว่าส่งแล้ว */
  takeCustomerImages(convId: string): Promise<Image[]>;
  /** ลูกค้าที่รอแบบหรือกำลังดูแบบ เรียงรอนานสุดก่อน */
  openDesigns(): Promise<Conversation[]>;
  resetConversation(id: string): Promise<void>;
  /** เจ้าของกำลังลองคุยเป็นลูกค้าอยู่ไหม */
  trying(convId: string): Promise<boolean>;
  setTrying(convId: string, on: boolean): Promise<void>;
  wait(ms: number): Promise<void>;
  now(): Date;
  siteUrl: string;
}

const DEBOUNCE_MS = 2500;
const POLITE = "\\s*(นะ)?\\s*(ครับ(ผม)?|คับ|ครัช|ค่ะ|คะ|ค่า|จ้า|จ้ะ)?\\s*[.!]*$";
const APPROVE = new RegExp(`^(โอเค\\s*)?อนุมัติ(แบบ)?(แล้ว|เลย)?${POLITE}`);
const CONFIRM = new RegExp(`^(โอเค\\s*)?ยืนยัน(ออเดอร์|สั่ง|ตามนี้)?(เลย)?${POLITE}`);
const ASK_CONFIRM = "โอเคตามนี้ไหมครับ ถ้าโอเคตอบ ยืนยัน มาได้เลย เดี๋ยวขึ้นแบบให้ดูฟรีครับ";
const ALERT_EVERY_MS = 60 * 60_000;
const CHASE_EVERY_MS = 30 * 60_000;
const HANDOFF_TEXT = "ขอเช็กกับเจ้าของร้านแป๊บนึงนะครับ เดี๋ยวตอบกลับครับ";

const who = (c: Conversation) =>
  `#${c.ref} ${c.name ?? "ลูกค้า"} (${c.channel === "line" ? "LINE" : "Facebook"})`;

function orderSummary(o: Order): string {
  const q = quoteOrder(o);
  return [
    q.ok ? quoteText(q.quote) : o.items.map((i) => `• ${i.collar || "?"} ${i.fabric} ${i.qty || "?"} ตัว`).join("\n"),
    q.ok && o.discount_asked && !noLowerPrice(o) && "ลูกค้าขอลด จึงใช้ราคาตามจำนวน",
    o.team_name && `ทีม: ${o.team_name}`,
    o.contact_name && `ผู้สั่ง: ${o.contact_name}`,
    o.phone && `โทร: ${o.phone}`,
    o.needed_by && `ต้องใช้: ${o.needed_by}`,
    o.delivery && `จัดส่ง: ${o.delivery}`,
    o.design_brief && `แบบ: ${o.design_brief}`,
  ].filter(Boolean).join("\n");
}

const isBlocking = (p: Pending) => p.kind !== "ask" && p.kind !== "ai";
const HELD_TEXT = "ขอเช็กเรื่องที่ค้างกับเจ้าของร้านก่อนนะครับ เดี๋ยวแจ้งกลับครับ";
const openList = (c: Conversation) => c.pending.map((p) => `- ${p.q}`).join("\n");

const IMAGE_TEXT = "[ลูกค้าส่งรูปภาพ]";

const SEND_DESIGN = "ออกแบบเสร็จแล้ว ส่งรูปมาในแชทนี้ได้เลย บอทส่งให้ลูกค้าเอง";
const titleOf = (c: Conversation) => c.order.team_name || c.order.contact_name || c.name || "ลูกค้า";
const shirts = (c: Conversation) => c.order.items.reduce((n, i) => n + i.qty, 0);

/** รูปจากเจ้าของคือแบบที่ออกแบบเสร็จ ให้เจ้าของแตะเลือกลูกค้าก่อนส่ง คืน false ถ้าไม่มีใครรอแบบ */
async function ownerDesign(m: Inbound, d: Deps): Promise<boolean> {
  const open = await d.openDesigns();
  if (!open.length) return false;
  if (m.kind === "file") { await m.reply(["ส่งเป็นรูปภาพนะครับ ไฟล์แนบส่งต่อให้ลูกค้าไม่ได้"]); return true; }
  const saved = await d.saveImage(m.messageId, null);
  if (saved === "duplicate") return true;
  if (saved !== "ok") {
    await m.reply([saved === "too_big" ? "รูปใหญ่เกิน 10 MB ลดขนาดแล้วส่งใหม่ครับ" : "รับรูปไม่สำเร็จ ยังไม่ได้ส่งให้ลูกค้า ลองส่งใหม่อีกครั้งครับ"]);
    return true;
  }
  await d.wait(DEBOUNCE_MS); // ส่งหลายรูปพร้อมกัน ถามครั้งเดียวหลังรูปสุดท้าย
  const images = await d.waitingDesigns();
  if (images.at(-1)?.messageId !== m.messageId) return true;
  const list = open.slice(0, 12);
  await m.reply([[
    `รับรูปแบบ ${images.length} รูปแล้ว ส่งให้ลูกค้าคนไหน`,
    ...list.map((c) => `ส่งแบบ ${c.ref} = ${titleOf(c)} ${shirts(c)} ตัว`),
    "แตะปุ่มด้านล่าง หรือพิมพ์คำสั่งตามนี้ ถ้าส่งผิดรูป พิมพ์: ทิ้งรูป",
  ].join("\n")], [...list.map((c) => ({ label: `#${c.ref} ${titleOf(c)}`.slice(0, 20), text: `ส่งแบบ ${c.ref}` })), { label: "ทิ้งรูป", text: "ทิ้งรูป" }]);
  return true;
}

const isOwner = (s: Settings, m: Inbound) => m.channel === "line" && s.ownerLineIds.includes(m.externalId);

export async function handleInbound(m: Inbound, d: Deps): Promise<void> {
  const s = await d.settings();
  const owner = isOwner(s, m);
  if (owner && m.kind === "text" && (await ownerCommand(m, s, d))) return;
  if (owner && (m.kind === "image" || m.kind === "file") && (await ownerDesign(m, d))) return;
  // เจ้าของเป็น CEO เสมอ บอทขายคุยด้วยเฉพาะตอนที่พิมพ์ ลองเป็นลูกค้า
  if (owner && m.ceo) {
    const own = await d.conversation(m.channel, m.externalId, s);
    if (!(await d.trying(own.id))) {
      if (m.kind === "sticker") return;
      if (m.kind !== "text") return m.reply(["ตอนนี้ไม่มีลูกค้ารอแบบ จึงยังไม่ได้ส่งให้ใคร และผมเปิดดูรูปหรือไฟล์เองไม่ได้ครับ พิมพ์บอกได้เลยว่าจะให้ทำอะไร"]);
      if ((await d.addMessage(own.id, "owner", "ceo", m.text, m.messageId)) === null) return; // LINE ส่งซ้ำ
      return m.ceo(own.id);
    }
  }
  if (s.mode === "off" || (s.mode === "test" && !owner)) return;

  const conv = await d.conversation(m.channel, m.externalId, s);
  const body = m.kind === "text" ? m.text : m.kind === "image" ? IMAGE_TEXT : `[ลูกค้าส่ง${m.kind === "sticker" ? "สติกเกอร์" : "ไฟล์หรือสื่ออื่น"}]`;
  const seq = await d.addMessage(conv.id, "customer", m.kind, body, m.messageId);
  if (seq === null) return; // ระบบส่งข้อความเดิมซ้ำ

  // รูปอ้างอิงของลูกค้า เก็บไว้ส่งให้เจ้าของพร้อมบรีฟ หลังอนุมัติแบบแล้วรูปมักเป็นสลิป จึงไม่เก็บ
  if (["selling", "designing", "design_review"].includes(conv.stage)) {
    if (m.imageUrls?.length) await Promise.all(m.imageUrls.map((url, i) => d.saveImage(`${m.messageId}:${i}`, conv.id, url)));
    else if (m.kind === "image" && m.channel === "line") await d.saveImage(m.messageId, conv.id);
  }

  if (conv.mode === "human") {
    // ลูกค้าที่เจ้าของคุยเองอยู่แล้วและบอทไม่เคยส่งต่อ ไม่ต้องแจ้งซ้ำ
    if (conv.lastAlertAt) await alertOwner(conv, s, d, `ลูกค้าที่รอคุณตอบส่งข้อความเพิ่ม: ${body.slice(0, 300)}`, true);
    return;
  }

  if (m.kind === "image" && (await d.moveStage(conv.id, ["awaiting_deposit"], "slip_sent"))) {
    const q = quoteOrder(conv.order);
    await send(m, conv, d, ["ได้รับสลิปแล้วครับ ขอเช็กยอดแป๊บนึงนะครับ"]);
    await alertOwner(conv, s, d, [
      `ลูกค้าส่งรูปหลังขอมัดจำ น่าจะเป็นสลิป ยอดที่ต้องได้ ${q.ok ? baht(q.quote.deposit) : "?"} บาท`,
      `เปิดแอปธนาคารเช็กเงินเข้าก่อน แล้วพิมพ์ในแชทนี้: รับเงิน ${conv.ref}`,
    ].join("\n"));
    return;
  }
  if (m.kind === "sticker") return;

  // ลูกค้ามักพิมพ์หลายข้อความติดกัน รอให้จบแล้วตอบครั้งเดียว
  await Promise.all([m.typing?.(), d.wait(DEBOUNCE_MS)]);
  if ((await d.latestCustomerSeq(conv.id)) !== seq) return;

  const turns = await d.history(conv.id);
  const canEdit = conv.stage === "designing" || conv.stage === "design_review";

  // หลังยืนยันออเดอร์ รูปที่มาเดี่ยวๆ อาจเป็นแบบอ้างอิงหรือสลิป บอทมองไม่เห็น จึงไม่ให้ AI เดา
  const waiting = turns.slice(turns.findLastIndex((t) => t.role === "assistant") + 1);
  if (conv.stage !== "selling" && waiting.length && waiting.every((t) => t.text === IMAGE_TEXT)) {
    await send(m, conv, d, ["ได้รับรูปแล้วครับ เดี๋ยวทางร้านเปิดดูให้นะครับ"]);
    await alertOwner(conv, s, d, `ลูกค้าส่งรูปมา อาจเป็นรูปอ้างอิงหรือสลิป${canEdit ? "\nตอนนี้ยังไม่ได้ขอมัดจำ" : " เปิดดูในแชทร้านครับ"}`, false, canEdit ? await d.takeCustomerImages(conv.id) : []);
    return;
  }

  // คำที่บอทบอกให้ลูกค้าตอบเอง ตัดสินในโค้ด ไม่ให้ AI ตีความผิด (เฉพาะเมื่อเป็นข้อความเดียวที่ยังไม่ได้ตอบ)
  if (m.kind === "text" && waiting.length === 1) {
    if (conv.stage === "design_review" && APPROVE.test(body.trim())) {
      await askDeposit(m, conv, s, d);
      return;
    }
    const now = quoteOrder(conv.order);
    if (
      conv.stage === "selling" && CONFIRM.test(body.trim()) && now.ok && conv.quotedKey === orderKey(conv.order) &&
      !missingToClose(conv.order).length && (conv.ownerCleared || !isRush(conv.order, d.now()))
    ) {
      await closeOrder(m, conv, now.quote, s, d);
      return;
    }
  }

  // ราคาตามจำนวนใช้ได้เฉพาะเมื่อลูกค้าพิมพ์ขอลดจริง ไม่เชื่อ AI ฝ่ายเดียว
  const asked = askedDiscount(turns.filter((t) => t.role === "user").map((t) => t.text).join("\n"));
  const guard = (o: Order): Order => ({ ...o, discount_asked: o.discount_asked && asked });

  // แก้แค่ลายหรือสีโดยราคาเท่าเดิม ไม่ต้องให้ลูกค้ายืนยันออเดอร์ซ้ำ
  const priced = (o: Order) => orderKey({ ...o, design_brief: "", items: o.items.map((i) => ({ ...i, design: "" })) });
  const isSelling = (r: BotReply) =>
    conv.stage === "selling" || (canEdit && r.edit_order && priced(mergeOrder(conv.order, guard(r.order))) !== priced(conv.order));
  const merge = (r: BotReply) => (isSelling(r) ? mergeOrder(conv.order, guard(r.order)) : conv.order);
  let out: BotReply | null = null;
  try {
    out = await think(d.llm, conv.order, conv.stage, turns, merge, d.now(), conv.pending.map((p) => p.q));
  } catch (e) {
    console.error("[chatbot] llm", e instanceof Error ? e.message : e);
  }
  if ((await d.latestCustomerSeq(conv.id)) !== seq) return; // มีข้อความใหม่ระหว่างคิด ให้รอบใหม่ตอบ

  if (!out) {
    // บอทยังเปิดอยู่ ข้อความถัดไปจะลองตอบใหม่เอง
    if (conv.pending.some((p) => p.kind === "ai")) {
      await alertOwner(conv, s, d, `บอทยังตอบลูกค้าไม่ได้ ข้อความล่าสุด: ${body.slice(0, 300)}\nพิมพ์: ตอบ ${conv.ref} ข้อความ`, true);
      return;
    }
    await consult(m, conv, s, d, { kind: "ai", q: `บอทตอบข้อความนี้ไม่ได้: ${body.slice(0, 300)}` }, HANDOFF_TEXT);
    return;
  }

  const order = merge(out);
  const fresh = order.discount_asked && !conv.order.discount_asked;
  // ขอลดแต่จำนวนไม่ถึงช่วงที่มีราคาต่ำกว่า ให้เจ้าของตัดสินครั้งเดียว
  if (out.owner === "none" && noLowerPrice(order) && !noLowerPrice(conv.order)) {
    out = { ...out, owner: "hold", customer_confirmed: false, owner_reason: "ลูกค้าขอลดราคา แต่จำนวนนี้ไม่มีราคาที่ต่ำกว่าในตาราง" };
  }
  const q = quoteOrder(order);
  const key = orderKey(order);
  const selling = isSelling(out);

  // คำว่า "ต่อ" ของเจ้าของใช้กับเงื่อนไขที่เห็นตอนนั้น ถ้าวันเร่งขึ้น จำนวนเพิ่ม หรือขอแบบพิเศษใหม่ ต้องถามอีกครั้ง
  const before = quoteOrder(conv.order);
  const qty = (o: Order) => o.items.reduce((n, i) => n + i.qty, 0);
  const rush = isRush(order, d.now());
  const special = q.ok ? undefined : q.needsOwner;
  const cleared = conv.ownerCleared && !(
    (rush && (order.needed_by !== conv.order.needed_by || qty(order) > qty(conv.order))) ||
    (special && (before.ok || before.needsOwner !== special))
  );
  const blocker: Pending | null = !selling || cleared ? null
    : special ? { kind: "price", q: special }
    : q.ok && rush ? { kind: "rush", q: `งานด่วน ต้องใช้ ${order.needed_by} จำนวน ${qty(order)} ตัว` } : null;
  const known = blocker && conv.pending.some((p) => p.kind === blocker.kind && p.q === blocker.q);
  // เรื่องที่หมดเหตุแล้ว เช่น ลูกค้าเลื่อนวันหรือเปลี่ยนแบบคอ ไม่ต้องรอเจ้าของอีก
  const pending = conv.pending.filter((p) => p.kind !== "ai" && (!selling || (p.kind !== "rush" && p.kind !== "price") || (known && p.kind === blocker.kind)));
  const current: Conversation = { ...conv, order, pending, ownerCleared: cleared };

  if (canEdit && selling) {
    // ลูกค้าแก้ออเดอร์ก่อนมัดจำ กลับไปสรุปราคาและยืนยันใหม่
    if (!(await d.moveStage(conv.id, [conv.stage], "selling"))) return;
    await alertOwner(current, s, d, `ลูกค้าขอแก้ออเดอร์ พักงานออกแบบไว้ก่อน บอทกำลังสรุปราคาใหม่: ${body.slice(0, 300)}`);
  } else if (canEdit && out.owner !== "takeover") {
    if (conv.stage === "design_review" && out.design_approved && !out.design_changes && !out.edit_order) {
      await askDeposit(m, current, s, d);
      return;
    }
    const changes = out.design_changes || (out.edit_order ? body.slice(0, 300) : "");
    if (changes) {
      if (await d.moveStage(conv.id, ["design_review"], "designing")) await d.save(conv.id, { designSince: d.now().toISOString(), designChasedAt: null });
      if (conv.quotationId) await d.trackJob(conv.quotationId, { type: "design_changes", note: changes });
      await alertOwner(current, s, d, `ลูกค้าขอแก้หรือเพิ่มในแบบ: ${changes}\n${SEND_DESIGN}`, false, await d.takeCustomerImages(conv.id));
    }
  }

  if (selling) {
    if (out.owner !== "takeover" && blocker && !known) {
      await d.save(conv.id, { order, ownerCleared: cleared });
      const missing = missingToClose(order).filter((x) => x !== special);
      await consult(m, current, s, d, blocker, [
        blocker.kind === "price" ? "แบบนี้ขอเช็กราคากับเจ้าของร้านก่อนนะครับ เดี๋ยวแจ้งกลับครับ" : "วันที่ใช้กระชั้นนิดนึงครับ ขอเช็กคิวผลิตให้ก่อนนะครับ เดี๋ยวแจ้งกลับครับ",
        missing.length ? `ระหว่างนี้ขอ${missing[0]}ไว้ก่อนได้เลยครับ` : "",
      ].filter(Boolean).join("\n"));
      return;
    }
    // ยืนยันได้เฉพาะยอดที่ลูกค้าเห็นล่าสุด ไม่ใช่ยอดที่เพิ่งเปลี่ยนในข้อความนี้
    if (out.owner !== "takeover" && out.customer_confirmed && q.ok && conv.quotedKey === key && !missingToClose(order).length) {
      await d.save(conv.id, { order, pending, ownerCleared: cleared });
      await closeOrder(m, current, q.quote, s, d);
      return;
    }
  }

  if (out.owner === "takeover") {
    await d.save(conv.id, { order });
    await takeover(m, current, s, d, out.owner_reason || "ลูกค้าต้องการให้เจ้าของตอบ", out.reply);
    return;
  }

  const reason = out.owner_reason || body.slice(0, 300);
  const question: Pending | null = (out.owner === "ask" || out.owner === "hold") && !pending.some((p) => p.q === reason) ? { kind: out.owner, q: reason } : null;
  const held = out.owner === "hold" || pending.some(isBlocking);

  const attach = new Set<string>(out.attach);
  // ข้อมูลครบแต่ลูกค้ายังไม่เห็นยอดล่าสุด ให้แนบสรุปเสมอ ไม่อย่างนั้นจะยืนยันไม่ได้
  const ready = selling && !held && q.ok && !missingToClose(order).length;
  if (ready && conv.quotedKey !== key) attach.add("quote");
  if (fresh && q.ok && !noLowerPrice(order)) attach.add("quote"); // ขอลดแล้วต้องเห็นราคาใหม่
  // เว้นบรรทัด = แยกเป็นคนละข้อความ เหมือนคนพิมพ์
  const texts = out.reply.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).slice(0, 2);
  if (attach.has("price_table")) texts.push(priceTable(order.discount_asked));
  if (attach.has("size_chart")) texts.push(SIZE_CHART_TEXT);
  const showQuote = attach.has("quote") && q.ok;
  if (showQuote) texts.push(quoteChat(q.quote));

  if (showQuote && ready) texts.push(ASK_CONFIRM);

  await send(m, current, d, texts);
  await d.save(conv.id, { order, pending, ownerCleared: cleared, ...(showQuote ? { quotedKey: key } : {}) });
  if (conv.stage === "designing" && out.design_chase) {
    await chaseOwner(current, s, d, body);
    return;
  }
  if (question) await askOwner(current, s, d, question);
  else if (pending.length) await alertOwner(current, s, d, `ลูกค้ายังรอคำตอบเรื่อง\n${openList(current)}\nพิมพ์: ตอบ ${conv.ref} ข้อความ`, true);
}

/** ลูกค้าทวงแบบ ทวงเจ้าของต่อ ไม่ถี่กว่าครึ่งชั่วโมงต่อคน */
async function chaseOwner(c: Conversation, s: Settings, d: Deps, body: string) {
  const now = d.now().getTime();
  if (c.designChasedAt && now - Date.parse(c.designChasedAt) < CHASE_EVERY_MS) return;
  const hours = c.designSince ? Math.floor((now - Date.parse(c.designSince)) / 3600_000) : null;
  await alertOwner(c, s, d, [
    `ลูกค้าทวงแบบ: ${body.slice(0, 300)}`,
    hours === null ? null : hours < 1 ? "รอมาไม่ถึง 1 ชั่วโมง" : hours < 48 ? `รอมาแล้ว ${hours} ชั่วโมง` : `รอมาแล้ว ${Math.floor(hours / 24)} วัน`,
    `แบบ: ${c.order.design_brief || "-"}`,
    SEND_DESIGN,
    `ถ้ายังไม่เสร็จ บอกลูกค้าได้ พิมพ์: ตอบ ${c.ref} ข้อความ`,
  ].filter(Boolean).join("\n"));
  await d.save(c.id, { designChasedAt: d.now().toISOString() });
}

/** บันทึกเรื่องที่รอและถามเจ้าของ โดยบอทยังคุยกับลูกค้าต่อ */
async function askOwner(c: Conversation, s: Settings, d: Deps, p: Pending) {
  c.pending = [...c.pending, p].slice(-8);
  await d.save(c.id, { pending: c.pending });
  await alertOwner(c, s, d, [
    `ขอปรึกษา: ${p.q}`,
    isBlocking(p) ? orderSummary(c.order) : null,
    isBlocking(p) ? "บอทยังคุยกับลูกค้าต่อ แต่จะไม่ปิดออเดอร์หรือขอมัดจำจนกว่าคุณจะตอบ" : "บอทยังคุยเรื่องอื่นกับลูกค้าต่อ",
    p.kind === "rush" ? `รับงานได้ พิมพ์: ต่อ ${c.ref}` : isBlocking(p) ? `ขายตามราคาปกติได้ พิมพ์: ต่อ ${c.ref}` : null,
    `ตอบลูกค้า พิมพ์: ตอบ ${c.ref} ข้อความ`,
    `จะคุยเอง พิมพ์: หยุด ${c.ref}`,
  ].filter(Boolean).join("\n"));
}

async function consult(m: Inbound, c: Conversation, s: Settings, d: Deps, p: Pending, reply: string) {
  await send(m, c, d, [reply]);
  await askOwner(c, s, d, p);
}

/** ลูกค้าพร้อมไปขั้นถัดไปแต่ยังมีเรื่องที่เจ้าของต้องตัดสิน คืน true ถ้าต้องรอ */
async function heldBack(m: Inbound, c: Conversation, s: Settings, d: Deps, what: string): Promise<boolean> {
  if (!c.pending.some(isBlocking)) return false;
  await send(m, c, d, [HELD_TEXT]);
  await alertOwner(c, s, d, `${what} แต่ยังรอคุณตอบ\n${openList(c)}\nให้ไปต่อ พิมพ์: ต่อ ${c.ref}\nตอบลูกค้า พิมพ์: ตอบ ${c.ref} ข้อความ`, true);
  return true;
}

async function send(m: Inbound, c: Conversation, d: Deps, texts: string[]) {
  try {
    await m.reply(texts);
  } catch (e) {
    const s = await d.settings();
    await d.notifyOwner(s, `${who(c)}\nบอทส่งข้อความหาลูกค้าไม่สำเร็จ ช่วยตอบเองในแชทร้านครับ`);
    throw e;
  }
  await d.addMessage(c.id, "bot", "text", texts.join("\n\n"));
}

async function closeOrder(m: Inbound, c: Conversation, q: Quote, s: Settings, d: Deps) {
  if (await heldBack(m, c, s, d, "ลูกค้ายืนยันออเดอร์แล้ว")) return;
  if (!(await d.moveStage(c.id, ["selling"], "designing"))) return;
  await d.save(c.id, { designSince: d.now().toISOString(), designChasedAt: null });
  const test = isOwner(s, m);
  const quotation = test ? null : await d.saveOrder(c, q);
  const code = quotation?.job?.code ?? quotation?.code;
  if (quotation) await d.save(c.id, { quotationId: quotation.id });
  await send(m, c, d, [
    `รับออเดอร์แล้วครับ ขอบคุณมากครับ${code ? `\nเลขที่ ${code}` : ""} ยอดรวม ${baht(q.total)} บาท`,
    "ยังไม่ต้องโอนนะครับ เดี๋ยวทางร้านขึ้นแบบให้ดูก่อน แก้ได้จนพอใจเลย",
    "ระหว่างนี้ส่งโลโก้ รูปตัวอย่าง แล้วก็รายชื่อ เบอร์ ไซส์ มาได้เลยครับ",
  ]);
  await alertOwner(c, s, d, [
    `${test ? "[ทดสอบ] " : ""}ลูกค้ายืนยันออเดอร์แล้ว รอคุณออกแบบ ${code ?? ""}`,
    orderSummary(c.order),
    c.pending.length ? `ยังรอคุณตอบลูกค้าเรื่อง\n${openList(c)}` : null,
    quotation && (quotation.job ? `เปิดงานใน SportShop แล้ว ${d.siteUrl}/jobs/${quotation.job.id}`
      : `เปิดงานใน SportShop ไม่สำเร็จ กดเปิดงานเองที่ ${d.siteUrl}/quotations/${quotation.id}`),
    SEND_DESIGN,
  ].filter(Boolean).join("\n"), false, await d.takeCustomerImages(c.id));
}

/** บอกเจ้าของว่างานใน SportShop เดินตามแล้วหรือต้องแก้เอง */
function jobLine(c: Conversation, job: JobRef | null, d: Deps): string {
  if (!c.quotationId) return "";
  if (!job) return `\nอัปเดตงานใน SportShop ไม่สำเร็จ เช็กที่ ${d.siteUrl}/quotations/${c.quotationId}`;
  return `\n${job.note ? `${job.note}\n` : ""}งาน ${job.code}: ${d.siteUrl}/jobs/${job.id}`;
}

/** ลูกค้าอนุมัติแบบแล้ว ส่งยอดมัดจำกับบัญชีร้าน */
async function askDeposit(m: Inbound, c: Conversation, s: Settings, d: Deps) {
  if (await heldBack(m, c, s, d, "ลูกค้าอนุมัติแบบแล้ว")) return;
  const q = quoteOrder(c.order);
  const bank = await d.bankInfo();
  if (!q.ok || !bank) {
    await consult(m, c, s, d, { kind: "hold", q: "ลูกค้าอนุมัติแบบแล้ว แต่บอทขอมัดจำไม่ได้ เพราะไม่มียอดหรือยังไม่ได้ใส่บัญชีร้านในหน้าตั้งค่า" }, HANDOFF_TEXT);
    return;
  }
  if (!(await d.moveStage(c.id, ["design_review"], "awaiting_deposit"))) return;
  const job = c.quotationId ? await d.trackJob(c.quotationId, { type: "approved", total: q.quote.total }) : null;
  await send(m, c, d, [
    `ขอบคุณครับ งั้นใช้แบบนี้เลยนะครับ\nมัดจำ ${baht(q.quote.deposit)} บาท จากยอด ${baht(q.quote.total)} บาท โอนได้ที่\n${bank}`,
    "โอนแล้วส่งสลิปมาได้เลยครับ เช็กยอดเสร็จแล้วเริ่มผลิตให้เลย",
  ]);
  await alertOwner(c, s, d, `ลูกค้าอนุมัติแบบแล้ว บอทส่งบัญชีและขอมัดจำ ${baht(q.quote.deposit)} บาทให้แล้ว${jobLine(c, job, d)}`);
}

async function takeover(m: Inbound, c: Conversation, s: Settings, d: Deps, reason: string, reply: string) {
  await send(m, c, d, [reply]);
  await d.save(c.id, { mode: "human" });
  const summary = orderSummary(c.order);
  await alertOwner(c, s, d, [
    `ต้องให้คุณตอบเอง: ${reason}`,
    m.text && `ข้อความล่าสุด: ${m.text.slice(0, 300)}`,
    summary,
    `บอทหยุดตอบคนนี้แล้ว ตอบในแชทร้านได้เลย เสร็จแล้วพิมพ์: ต่อ ${c.ref}`,
  ].filter(Boolean).join("\n"));
}

async function alertOwner(c: Conversation, s: Settings, d: Deps, text: string, throttle = false, images: Image[] = []) {
  const now = d.now();
  if (throttle && c.lastAlertAt && now.getTime() - Date.parse(c.lastAlertAt) < ALERT_EVERY_MS) return;
  await d.notifyOwner(s, `${who(c)}\n${text}`, images);
  await d.save(c.id, { lastAlertAt: now.toISOString() });
}

/** ร้านตอบลูกค้าเองในกล่องข้อความ Facebook → บอทหยุดตอบคนนั้น */
export async function ownerRepliedElsewhere(channel: Channel, externalId: string, text: string, messageId: string, d: Deps) {
  const s = await d.settings();
  if (s.mode !== "on") return;
  const c = await d.conversation(channel, externalId, s);
  if ((await d.addMessage(c.id, "owner", "text", text, messageId)) === null) return;
  if (c.mode === "bot") await d.save(c.id, { mode: "human" });
}

const HELP = [
  "พิมพ์ถามหรือสั่งงานเป็นภาษาพูดได้เลย เช่น งานไหนเลยกำหนด หรือ ให้บัญชีสรุปยอดค้าง",
  "ถ้าอยากพิมพ์คำสั่งตรงๆ ใช้ตามนี้",
  "บอท เปิด / บอท ทดสอบ / บอท ปิด",
  "ส่งรูปแบบมาในแชทนี้ แล้วแตะเลือกลูกค้า หรือพิมพ์ ส่งแบบ 12 = ส่งแบบให้ลูกค้า #12 และขอคำอนุมัติ",
  "รับเงิน 12 = มัดจำของลูกค้า #12 เข้าแล้ว",
  "ตอบ 12 ข้อความ = ตอบเรื่องที่บอทปรึกษา บอทส่งให้ลูกค้า #12 แล้วคุยต่อ",
  "ไม่สั่ง 12 = ลูกค้า #12 ไม่ทำต่อ ยกเลิกงานใน SportShop",
  "หยุด 12 = คุณคุยเอง   ต่อ 12 = อนุญาตเรื่องที่ค้าง ให้บอทคุยต่อ",
  "ลองเป็นลูกค้า = ทดสอบคุยกับบอทขาย   เลิกลอง = กลับมาเป็น CEO",
].join("\n");

async function ownerCommand(m: Inbound, s: Settings, d: Deps): Promise<boolean> {
  const text = m.text.trim();
  const say = async (t: string) => { await m.reply([t]); return true; };

  if (/^(คำสั่ง|บอท)$/.test(text)) return say(`${HELP}\n\nตอนนี้บอท: ${{ off: "ปิด", test: "ทดสอบ (ตอบเฉพาะคุณ)", on: "เปิด" }[s.mode]}`);
  const mode = text.match(/^บอท\s*(เปิด|ทดสอบ|ปิด)$/)?.[1];
  if (mode) {
    await d.setMode(mode === "เปิด" ? "on" : mode === "ทดสอบ" ? "test" : "off");
    return say({
      เปิด: "เปิดบอทแล้ว ตอบลูกค้าใหม่ทุกคน คนที่คุยกับคุณใน 14 วันที่ผ่านมาบอทจะไม่แทรก",
      ทดสอบ: "โหมดทดสอบ บอทไม่ตอบลูกค้า พิมพ์ ลองเป็นลูกค้า แล้วทักได้เลย",
      ปิด: "ปิดบอทแล้ว",
    }[mode]!);
  }
  if (text === "เริ่มใหม่" || text === "ลองเป็นลูกค้า") {
    const c = await d.conversation(m.channel, m.externalId, s);
    await d.resetConversation(c.id);
    await d.setTrying(c.id, true);
    return say(`เริ่มแชททดสอบใหม่ ตอนนี้บอทขายจะคุยกับคุณเหมือนเป็นลูกค้า\nกลับมาเป็น CEO พิมพ์: เลิกลอง (ถ้าลืม จะกลับเองใน 2 ชั่วโมง)${s.mode === "off" ? "\nแต่บอทขายปิดอยู่ พิมพ์ บอท ทดสอบ ก่อน" : ""}`);
  }
  if (text === "เลิกลอง") {
    const c = await d.conversation(m.channel, m.externalId, s);
    await d.resetConversation(c.id); // ไม่ให้ออเดอร์ทดสอบค้างปนกับงานจริง
    return say("กลับมาเป็น CEO แล้วครับ ถามงานหรือสั่งงานทุกฝ่ายได้เลย");
  }

  if (text === "ทิ้งรูป") {
    const n = (await d.claimDesigns((await d.waitingDesigns()).map((i) => i.id), null)).length;
    return say(n ? `ทิ้ง ${n} รูปแล้ว ไม่ได้ส่งให้ใคร` : "ไม่มีรูปที่รอส่ง");
  }

  const cmd = text.match(/^(ส่งแบบ|รับเงิน|ไม่สั่ง|หยุด|ต่อ|ตอบ)\s*#?(\d+)(?:\s+([\s\S]+))?$/);
  if (!cmd) return false;
  const [, action, ref, rest] = cmd;
  const c = await d.byRef(Number(ref));
  if (!c) return say(`ไม่พบลูกค้า #${ref}`);

  if (action === "หยุด" || action === "ต่อ") {
    await d.save(c.id, action === "ต่อ" ? { mode: "bot", ownerCleared: true, pending: [] } : { mode: "human" });
    if (action === "หยุด") return say(`${who(c)}: บอทหยุดแล้ว คุณคุยเอง`);
    // เจ้าของเช็กให้แล้ว ชวนลูกค้าไปขั้นถัดไปเลย ไม่ต้องรอให้ลูกค้าทักมาก่อน
    const q = quoteOrder(c.order);
    const missing = missingToClose(c.order);
    const waited = c.mode === "human" || c.pending.some(isBlocking);
    if (waited && c.stage === "design_review") {
      const ask = "ขอบคุณที่รอครับ ถ้าโอเคกับแบบแล้วตอบ อนุมัติแบบ มาได้เลยครับ อยากแก้ตรงไหนบอกได้ครับ";
      const error = await d.push(c, [ask]);
      if (error) return say(`บอทคุยต่อแล้ว แต่ส่งข้อความถึง ${who(c)} ไม่สำเร็จ: ${error}`);
      await d.addMessage(c.id, "bot", "text", ask);
      return say(`${who(c)}: บอทคุยต่อแล้ว และชวนลูกค้าอนุมัติแบบ`);
    }
    if (waited && c.stage === "selling" && (q.ok || missing.length)) {
      const ready = q.ok && !missing.length;
      const fabricHint = missing.includes("เนื้อผ้า")
        ? `\n\nผ้าที่ไม่บวกเพิ่มมี ${Object.keys(FABRICS).filter((f) => !FABRICS[f]).join(" ")}\nส่วน ${Object.keys(FABRICS).filter((f) => FABRICS[f]).join(" ")} บวกตัวละ 20 ครับ`
        : "";
      const ask = ready
        ? `ขอบคุณที่รอครับ สรุปให้ตามนี้ครับ\n\n${quoteChat(q.quote)}\n\n${ASK_CONFIRM}`
        : `ขอบคุณที่รอครับ ขอข้อมูลเพิ่มอีกนิดนะครับ ${missing.join(" กับ ")}${fabricHint}`;
      const error = await d.push(c, [ask]);
      if (error) return say(`บอทคุยต่อแล้ว แต่ส่งข้อความถึง ${who(c)} ไม่สำเร็จ: ${error}`);
      await d.addMessage(c.id, "bot", "text", ask);
      if (ready) await d.save(c.id, { quotedKey: orderKey(c.order) });
      return say(`${who(c)}: บอทคุยต่อแล้ว ${ready ? "ส่งสรุปราคาให้ลูกค้ายืนยันแล้ว" : `กำลังขอข้อมูลที่ขาด: ${missing.join(", ")}`}`);
    }
    return say(`${who(c)}: บอทคุยต่อแล้ว จะตอบเมื่อลูกค้าทักมา`);
  }
  if (action === "ตอบ") {
    if (!rest) return say(`พิมพ์ข้อความต่อท้ายด้วย เช่น ตอบ ${ref} ผ้าไมโครใส่สบายครับ`);
    const error = await d.push(c, [rest]);
    if (error) return say(`ส่งไม่สำเร็จ: ${error}`);
    await d.addMessage(c.id, "owner", "text", rest);
    // ราคาพิเศษอยู่นอกตาราง บอทต้องไม่ปิดออเดอร์ด้วยราคาปกติทับคำที่เจ้าของเพิ่งบอกลูกค้า
    const offer = /\d[\d,]*\s*(บาท|฿|%)|(ตัวละ|เหลือ|ลดให้)\s*\d/.test(rest) && ["selling", "designing", "design_review"].includes(c.stage);
    const left = c.pending.filter((p) => p.kind === "rush" || p.kind === "price");
    if (offer) left.push({ kind: "hold", q: `คุณแจ้งราคาลูกค้าเองว่า: ${rest.slice(0, 200)}` });
    await d.save(c.id, { pending: left });
    return say([
      `ส่งถึง ${who(c)} แล้ว${c.mode === "human" ? ` ตอนนี้คุณคุยเองอยู่ ให้บอทคุยต่อ พิมพ์: ต่อ ${ref}` : " บอทคุยต่อให้"}`,
      offer ? `บอทคิดราคาได้เฉพาะตามตาราง จึงจะไม่ปิดออเดอร์นี้เอง ถ้าเป็นราคาพิเศษ พิมพ์ หยุด ${ref} แล้วปิดการขายเอง ถ้าใช้ราคาตามตาราง พิมพ์ ต่อ ${ref}`
        : left.length ? `ยังรอคุณตัดสิน: ${left.map((p) => p.q).join(", ")}\nถ้ารับได้ พิมพ์ ต่อ ${ref}` : null,
    ].filter(Boolean).join("\n"));
  }
  if (action === "ไม่สั่ง") {
    const open = c.stage === "selling" ? !!c.quotationId : await d.moveStage(c.id, ["designing", "design_review", "awaiting_deposit"], "selling");
    if (!open) return say(c.stage === "selling" ? `${who(c)} ยังไม่ได้สั่ง ไม่มีงานให้ยกเลิก` : `${who(c)} ส่งสลิปหรือมัดจำแล้ว เช็กเงินก่อน แล้วยกเลิกงานในเว็บ SportShop เองครับ`);
    const job = c.quotationId ? await d.trackJob(c.quotationId, { type: "dropped" }) : null;
    await d.save(c.id, { order: EMPTY_ORDER, quotedKey: null, quotationId: null, pending: [], ownerCleared: false, designSince: null, designChasedAt: null });
    await d.addMessage(c.id, "bot", "text", "[ปิดออเดอร์ก่อนหน้านี้แล้ว ลูกค้าไม่ทำต่อ ข้อมูลออเดอร์เดิมใช้ไม่ได้แล้ว]");
    return say(`ปิดเคส ${who(c)} แล้ว ไม่ได้ส่งข้อความหาลูกค้า${c.quotationId ? job ? `${job.note ? `\n${job.note}` : `\nยกเลิกงาน ${job.code} ใน SportShop แล้ว`}` : "\nแต่ยกเลิกงานใน SportShop ไม่สำเร็จ ยกเลิกในเว็บเองครับ" : ""}`);
  }
  if (action === "ส่งแบบ") {
    if (!(await d.moveStage(c.id, ["designing", "design_review"], "design_review"))) {
      if (c.stage !== "selling") return say(`${who(c)} อนุมัติแบบไปแล้ว ไม่ต้องส่งแบบซ้ำ`);
      return say(`${who(c)} ยังไม่ได้ยืนยันสั่งซื้อ จึงยังส่งแบบไม่ได้\n${c.mode === "human" || c.pending.some(isBlocking) ? `พิมพ์ ต่อ ${ref} ให้บอทชวนลูกค้ายืนยันก่อน` : "รอลูกค้ายืนยันออเดอร์ก่อน บอทจะแจ้งคุณเอง"}`);
    }
    await d.save(c.id, { mode: "bot" });
    const ask = ["ส่งแบบให้ดูแล้วนะครับ", rest, "โอเคไหมครับ อยากแก้ตรงไหนบอกได้เลย ถ้าโอเคแล้วตอบ อนุมัติแบบ มาได้เลยครับ"].filter(Boolean).join("\n");
    const images = await d.claimDesigns((await d.waitingDesigns()).map((i) => i.id), c.id);
    const error = await d.push(c, [ask], images);
    if (error) {
      await d.releaseDesigns(images.map((i) => i.id));
      return say(`ส่งแบบถึงลูกค้าไม่สำเร็จ ลองพิมพ์ ส่งแบบ ${ref} อีกครั้ง: ${error}`);
    }
    await d.addMessage(c.id, "bot", "text", `${images.length ? `[ส่งรูปแบบ ${images.length} รูป]\n` : ""}${ask}`);
    const job = c.quotationId ? await d.trackJob(c.quotationId, { type: "design_sent", images }) : null;
    return say(images.length
      ? `ส่งแบบ ${images.length} รูปให้ ${who(c)} แล้ว ถ้าอนุมัติ บอทจะขอมัดจำให้เอง${jobLine(c, job, d)}`
      : `แจ้ง ${who(c)} ให้ตรวจแบบที่คุณส่งในแชทร้านแล้ว ถ้าอนุมัติ บอทจะขอมัดจำให้เอง\nถ้ายังไม่ได้ส่งรูป ส่งมาในแชทนี้ได้เลย`);
  }
  // รับเงิน
  if (!(await d.moveStage(c.id, ["awaiting_deposit", "slip_sent"], "deposit_paid"))) {
    return say(`${who(c)} ไม่ได้อยู่ขั้นรอมัดจำ หรือยืนยันไปแล้ว`);
  }
  const paid = quoteOrder(c.order);
  const job = c.quotationId && paid.ok ? await d.trackJob(c.quotationId, { type: "deposit", amount: paid.quote.deposit }) : null;
  const thanks = "ได้รับมัดจำแล้วครับ ขอบคุณมากครับ ถ้ายังไม่ได้ส่งรายชื่อ เบอร์ ไซส์ ส่งมาได้เลยนะครับ เดี๋ยวเช็กให้ครบก่อนผลิต";
  const error = await d.push(c, [thanks]);
  if (!error) await d.addMessage(c.id, "bot", "text", thanks);
  return say([
    `บันทึกมัดจำ ${who(c)} แล้ว${error ? ` แต่ส่งข้อความถึงลูกค้าไม่สำเร็จ: ${error}` : " และแจ้งลูกค้าแล้ว"}${jobLine(c, job, d)}`,
    c.order.design_brief && `บรีฟแบบ: ${c.order.design_brief}`,
  ].filter(Boolean).join("\n"));
}

export { EMPTY_ORDER };
