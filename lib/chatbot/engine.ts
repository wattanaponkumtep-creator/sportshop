// ลำดับงานของบอทขาย: รับข้อความ → ให้ AI ตอบ → ปิดออเดอร์ → เจ้าของออกแบบ → ลูกค้าอนุมัติ → รับสลิป → แจ้งเจ้าของ
// ไม่ผูกกับ LINE, Facebook หรือฐานข้อมูลโดยตรง เพื่อให้ทดสอบได้โดยไม่แตะระบบจริง
import { think, type BotReply, type Llm, type Stage, type Turn } from "./brain";
import { FABRICS, PRICE_TABLE_TEXT, SIZE_CHART_TEXT } from "./catalog";
import { baht, EMPTY_ORDER, isRush, mergeOrder, missingToClose, orderKey, quoteOrder, quoteChat, quoteText, type Order, type Quote } from "./order";

export type Channel = "line" | "messenger";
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
};
export type Settings = { mode: "off" | "test" | "on"; ownerLineIds: string[]; enabledAt: string | null };
export type Inbound = {
  channel: Channel;
  externalId: string;
  messageId: string;
  kind: string; // text, image, sticker, ...
  text: string;
  /** ส่งคำตอบให้ลูกค้าคนนี้ (LINE ใช้ reply token ก่อน) */
  reply: (texts: string[]) => Promise<void>;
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
  save(id: string, patch: Partial<Pick<Conversation, "mode" | "stage" | "order" | "quotedKey" | "quotationId" | "lastAlertAt" | "ownerCleared">>): Promise<void>;
  /** ย้ายขั้นแบบครั้งเดียว คืน false ถ้าขั้นเปลี่ยนไปแล้ว (กันปิดออเดอร์ซ้ำ) */
  moveStage(id: string, from: Stage[], to: Stage): Promise<boolean>;
  /** บันทึกข้อความ คืน null ถ้าเคยรับแล้ว */
  addMessage(convId: string, role: "customer" | "bot" | "owner", kind: string, body: string, externalId?: string): Promise<number | null>;
  latestCustomerSeq(convId: string): Promise<number>;
  history(convId: string): Promise<Turn[]>;
  /** สร้างใบเสนอราคา หรือแก้ใบเดิมถ้าลูกค้าแก้ออเดอร์ */
  saveQuotation(c: Conversation, q: Quote): Promise<{ id: string; code: string }>;
  noteQuotation(id: string, note: string): Promise<void>;
  bankInfo(): Promise<string | null>;
  /** ส่งหาลูกค้าโดยไม่มี reply token คืนข้อความผิดพลาดถ้าส่งไม่ได้ */
  push(c: Conversation, texts: string[]): Promise<string | null>;
  notifyOwner(s: Settings, text: string): Promise<void>;
  resetConversation(id: string): Promise<void>;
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
const HANDOFF_TEXT = "ขอเช็กกับเจ้าของร้านแป๊บนึงนะครับ เดี๋ยวตอบกลับครับ";

const who = (c: Conversation) =>
  `#${c.ref} ${c.name ?? "ลูกค้า"} (${c.channel === "line" ? "LINE" : "Facebook"})`;

function orderSummary(o: Order): string {
  const q = quoteOrder(o);
  return [
    q.ok ? quoteText(q.quote) : o.items.map((i) => `• ${i.collar || "?"} ${i.fabric} ${i.qty || "?"} ตัว`).join("\n"),
    o.team_name && `ทีม: ${o.team_name}`,
    o.contact_name && `ผู้สั่ง: ${o.contact_name}`,
    o.phone && `โทร: ${o.phone}`,
    o.needed_by && `ต้องใช้: ${o.needed_by}`,
    o.delivery && `จัดส่ง: ${o.delivery}`,
    o.design_brief && `แบบ: ${o.design_brief}`,
  ].filter(Boolean).join("\n");
}

const IMAGE_TEXT = "[ลูกค้าส่งรูปภาพ]";

const isOwner = (s: Settings, m: Inbound) => m.channel === "line" && s.ownerLineIds.includes(m.externalId);

export async function handleInbound(m: Inbound, d: Deps): Promise<void> {
  const s = await d.settings();
  const owner = isOwner(s, m);
  if (owner && m.kind === "text" && (await ownerCommand(m, s, d))) return;
  if (s.mode === "off" || (s.mode === "test" && !owner)) return;

  const conv = await d.conversation(m.channel, m.externalId, s);
  const body = m.kind === "text" ? m.text : m.kind === "image" ? IMAGE_TEXT : `[ลูกค้าส่ง${m.kind === "sticker" ? "สติกเกอร์" : "ไฟล์หรือสื่ออื่น"}]`;
  const seq = await d.addMessage(conv.id, "customer", m.kind, body, m.messageId);
  if (seq === null) return; // ระบบส่งข้อความเดิมซ้ำ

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
    await alertOwner(conv, s, d, `ลูกค้าส่งรูปมา อาจเป็นรูปอ้างอิงหรือสลิป เปิดดูในแชทร้านครับ${canEdit ? "\nตอนนี้ยังไม่ได้ขอมัดจำ" : ""}`);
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

  // แก้แค่ลายหรือสีโดยราคาเท่าเดิม ไม่ต้องให้ลูกค้ายืนยันออเดอร์ซ้ำ
  const priced = (o: Order) => orderKey({ ...o, design_brief: "", items: o.items.map((i) => ({ ...i, design: "" })) });
  const isSelling = (r: BotReply) =>
    conv.stage === "selling" || (canEdit && r.edit_order && priced(mergeOrder(conv.order, r.order)) !== priced(conv.order));
  const merge = (r: BotReply) => (isSelling(r) ? mergeOrder(conv.order, r.order) : conv.order);
  let out: BotReply | null = null;
  try {
    out = await think(d.llm, conv.order, conv.stage, turns, merge, d.now());
  } catch (e) {
    console.error("[chatbot] llm", e instanceof Error ? e.message : e);
  }
  if ((await d.latestCustomerSeq(conv.id)) !== seq) return; // มีข้อความใหม่ระหว่างคิด ให้รอบใหม่ตอบ

  if (!out) {
    await takeover(m, conv, s, d, "AI ตอบไม่ได้หรือคำตอบไม่ผ่านการตรวจ", HANDOFF_TEXT);
    return;
  }

  const order = merge(out);
  const q = quoteOrder(order);
  const key = orderKey(order);
  const current: Conversation = { ...conv, order };
  const selling = isSelling(out);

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
      await d.moveStage(conv.id, ["design_review"], "designing");
      await alertOwner(current, s, d, `ลูกค้าขอแก้หรือเพิ่มในแบบ: ${changes}\nส่งแบบในแชทร้านแล้วพิมพ์: ส่งแบบ ${conv.ref}`);
    }
  }

  if (selling) {
    if (out.owner !== "takeover" && !conv.ownerCleared && !q.ok && q.needsOwner) {
      await d.save(conv.id, { order });
      await takeover(m, current, s, d, q.needsOwner, "แบบนี้ขอเช็กราคากับเจ้าของร้านก่อนนะครับ เดี๋ยวแจ้งกลับครับ");
      return;
    }
    if (out.owner !== "takeover" && !conv.ownerCleared && q.ok && isRush(order, d.now())) {
      await d.save(conv.id, { order });
      await takeover(m, current, s, d, `งานด่วน ต้องใช้ ${order.needed_by}`, "วันที่ใช้กระชั้นนิดนึงครับ ขอเช็กคิวผลิตให้ก่อนนะครับ เดี๋ยวแจ้งกลับครับ");
      return;
    }
    // ยืนยันได้เฉพาะยอดที่ลูกค้าเห็นล่าสุด ไม่ใช่ยอดที่เพิ่งเปลี่ยนในข้อความนี้
    if (out.owner !== "takeover" && out.customer_confirmed && q.ok && conv.quotedKey === key && !missingToClose(order).length) {
      await d.save(conv.id, { order });
      await closeOrder(m, current, q.quote, s, d);
      return;
    }
  }

  if (out.owner === "takeover") {
    await d.save(conv.id, { order });
    await takeover(m, current, s, d, out.owner_reason || "ลูกค้าต้องการให้เจ้าของตอบ", out.reply);
    return;
  }

  const attach = new Set<string>(out.attach);
  // ข้อมูลครบแต่ลูกค้ายังไม่เห็นยอดล่าสุด ให้แนบสรุปเสมอ ไม่อย่างนั้นจะยืนยันไม่ได้
  const ready = selling && q.ok && !missingToClose(order).length;
  if (ready && conv.quotedKey !== key) attach.add("quote");
  // เว้นบรรทัด = แยกเป็นคนละข้อความ เหมือนคนพิมพ์
  const texts = out.reply.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).slice(0, 2);
  if (attach.has("price_table")) texts.push(PRICE_TABLE_TEXT);
  if (attach.has("size_chart")) texts.push(SIZE_CHART_TEXT);
  const showQuote = attach.has("quote") && q.ok;
  if (showQuote) texts.push(quoteChat(q.quote));

  if (showQuote && ready) texts.push(ASK_CONFIRM);

  await send(m, current, d, texts);
  await d.save(conv.id, { order, ...(showQuote ? { quotedKey: key } : {}) });
  if (out.owner === "ask") {
    await alertOwner(current, s, d, `ลูกค้าถาม: ${out.owner_reason || body}\nตอบผ่านบอทได้ พิมพ์: ตอบ ${conv.ref} ข้อความ`);
  }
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
  if (!(await d.moveStage(c.id, ["selling"], "designing"))) return;
  const test = isOwner(s, m);
  const quotation = test ? null : await d.saveQuotation(c, q);
  if (quotation) await d.save(c.id, { quotationId: quotation.id });
  await send(m, c, d, [
    `รับออเดอร์แล้วครับ ขอบคุณมากครับ${quotation ? `\nเลขที่ ${quotation.code}` : ""} ยอดรวม ${baht(q.total)} บาท`,
    "ยังไม่ต้องโอนนะครับ เดี๋ยวทางร้านขึ้นแบบให้ดูก่อน แก้ได้จนพอใจเลย",
    "ระหว่างนี้ส่งโลโก้ รูปตัวอย่าง แล้วก็รายชื่อ เบอร์ ไซส์ มาได้เลยครับ",
  ]);
  await alertOwner(c, s, d, [
    `${test ? "[ทดสอบ] " : ""}ลูกค้ายืนยันออเดอร์แล้ว รอคุณออกแบบ ${quotation?.code ?? ""}`,
    orderSummary(c.order),
    quotation && `${d.siteUrl}/quotations/${quotation.id}`,
    `ส่งรูปแบบในแชทร้านแล้วพิมพ์: ส่งแบบ ${c.ref}`,
  ].filter(Boolean).join("\n"));
}

/** ลูกค้าอนุมัติแบบแล้ว ส่งยอดมัดจำกับบัญชีร้าน */
async function askDeposit(m: Inbound, c: Conversation, s: Settings, d: Deps) {
  const q = quoteOrder(c.order);
  const bank = await d.bankInfo();
  if (!q.ok || !bank) {
    await takeover(m, c, s, d, "ลูกค้าอนุมัติแบบแล้ว แต่บอทขอมัดจำไม่ได้ เพราะไม่มียอดหรือยังไม่ได้ใส่บัญชีร้านในหน้าตั้งค่า", HANDOFF_TEXT);
    return;
  }
  if (!(await d.moveStage(c.id, ["design_review"], "awaiting_deposit"))) return;
  if (c.quotationId) await d.noteQuotation(c.quotationId, "ลูกค้าอนุมัติแบบแล้วในแชท");
  await send(m, c, d, [
    `ขอบคุณครับ งั้นใช้แบบนี้เลยนะครับ\nมัดจำ ${baht(q.quote.deposit)} บาท จากยอด ${baht(q.quote.total)} บาท โอนได้ที่\n${bank}`,
    "โอนแล้วส่งสลิปมาได้เลยครับ เช็กยอดเสร็จแล้วเริ่มผลิตให้เลย",
  ]);
  await alertOwner(c, s, d, `ลูกค้าอนุมัติแบบแล้ว บอทส่งบัญชีและขอมัดจำ ${baht(q.quote.deposit)} บาทให้แล้ว`);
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

async function alertOwner(c: Conversation, s: Settings, d: Deps, text: string, throttle = false) {
  const now = d.now();
  if (throttle && c.lastAlertAt && now.getTime() - Date.parse(c.lastAlertAt) < ALERT_EVERY_MS) return;
  await d.notifyOwner(s, `${who(c)}\n${text}`);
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
  "คำสั่งของเจ้าของร้าน",
  "บอท เปิด / บอท ทดสอบ / บอท ปิด",
  "ส่งแบบ 12 = ส่งรูปแบบในแชทร้านแล้ว ให้บอทขอคำอนุมัติ",
  "รับเงิน 12 = มัดจำของลูกค้า #12 เข้าแล้ว",
  "ตอบ 12 ข้อความ = ส่งข้อความถึงลูกค้า #12",
  "หยุด 12 = คุณคุยเอง   ต่อ 12 = ให้บอทคุยต่อ",
  "เริ่มใหม่ = ล้างแชททดสอบของคุณ",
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
      ทดสอบ: "โหมดทดสอบ บอทตอบเฉพาะคุณ ลองทักเหมือนเป็นลูกค้าได้เลย",
      ปิด: "ปิดบอทแล้ว",
    }[mode]!);
  }
  if (text === "เริ่มใหม่") {
    const c = await d.conversation(m.channel, m.externalId, s);
    await d.resetConversation(c.id);
    return say("ล้างแชททดสอบแล้ว");
  }

  const cmd = text.match(/^(ส่งแบบ|รับเงิน|หยุด|ต่อ|ตอบ)\s*#?(\d+)(?:\s+([\s\S]+))?$/);
  if (!cmd) return false;
  const [, action, ref, rest] = cmd;
  const c = await d.byRef(Number(ref));
  if (!c) return say(`ไม่พบลูกค้า #${ref}`);

  if (action === "หยุด" || action === "ต่อ") {
    await d.save(c.id, action === "ต่อ" ? { mode: "bot", ownerCleared: true } : { mode: "human" });
    if (action === "หยุด") return say(`${who(c)}: บอทหยุดแล้ว คุณคุยเอง`);
    // เจ้าของเช็กให้แล้ว ชวนลูกค้าไปขั้นถัดไปเลย ไม่ต้องรอให้ลูกค้าทักมาก่อน
    const q = quoteOrder(c.order);
    const missing = missingToClose(c.order);
    if (c.mode === "human" && c.stage === "selling" && (q.ok || missing.length)) {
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
    return say(`ส่งถึง ${who(c)} แล้ว`);
  }
  if (action === "ส่งแบบ") {
    if (!(await d.moveStage(c.id, ["designing", "design_review"], "design_review"))) {
      if (c.stage !== "selling") return say(`${who(c)} อนุมัติแบบไปแล้ว ไม่ต้องส่งแบบซ้ำ`);
      return say(`${who(c)} ยังไม่ได้ยืนยันสั่งซื้อ จึงยังส่งแบบไม่ได้\n${c.mode === "human" ? `พิมพ์ ต่อ ${ref} ให้บอทชวนลูกค้ายืนยันก่อน` : "รอลูกค้ายืนยันออเดอร์ก่อน บอทจะแจ้งคุณเอง"}`);
    }
    await d.save(c.id, { mode: "bot" });
    const ask = ["ส่งแบบให้ดูแล้วนะครับ", rest, "โอเคไหมครับ อยากแก้ตรงไหนบอกได้เลย ถ้าโอเคแล้วตอบ อนุมัติแบบ มาได้เลยครับ"].filter(Boolean).join("\n");
    const error = await d.push(c, [ask]);
    if (error) return say(`ส่งข้อความถึงลูกค้าไม่สำเร็จ: ${error}`);
    await d.addMessage(c.id, "bot", "text", ask);
    return say(`แจ้ง ${who(c)} ให้ตรวจแบบแล้ว ถ้าอนุมัติ บอทจะขอมัดจำให้เอง`);
  }
  // รับเงิน
  if (!(await d.moveStage(c.id, ["awaiting_deposit", "slip_sent"], "deposit_paid"))) {
    return say(`${who(c)} ไม่ได้อยู่ขั้นรอมัดจำ หรือยืนยันไปแล้ว`);
  }
  if (c.quotationId) await d.noteQuotation(c.quotationId, "ได้รับมัดจำแล้ว (เจ้าของยืนยันทาง LINE)");
  const thanks = "ได้รับมัดจำแล้วครับ ขอบคุณมากครับ ถ้ายังไม่ได้ส่งรายชื่อ เบอร์ ไซส์ ส่งมาได้เลยนะครับ เดี๋ยวเช็กให้ครบก่อนผลิต";
  const error = await d.push(c, [thanks]);
  if (!error) await d.addMessage(c.id, "bot", "text", thanks);
  return say([
    `บันทึกมัดจำ ${who(c)} แล้ว${error ? ` แต่ส่งข้อความถึงลูกค้าไม่สำเร็จ: ${error}` : " และแจ้งลูกค้าแล้ว"}`,
    c.quotationId && `กดแปลงเป็นงานได้ที่ ${d.siteUrl}/quotations/${c.quotationId}`,
    c.order.design_brief && `บรีฟแบบ: ${c.order.design_brief}`,
  ].filter(Boolean).join("\n"));
}

export { EMPTY_ORDER };
