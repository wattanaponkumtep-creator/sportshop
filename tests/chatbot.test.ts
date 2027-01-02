import { test } from "node:test";
import assert from "node:assert/strict";
import { checkReply, type BotReply } from "../lib/chatbot/brain";
import { handleInbound, ownerRepliedElsewhere, type Conversation, type Deps, type Settings } from "../lib/chatbot/engine";
import { EMPTY_ORDER, isRush, mergeOrder, quoteOrder, type Order } from "../lib/chatbot/order";

const OWNER = "Uowner";
const NOW = new Date("2027-01-01T05:00:00Z");
const order = (o: Partial<Order>): Order => ({ ...EMPTY_ORDER, ...o });
const item = (collar: string, qty: number, fabric = "ไมโคร", long_sleeve_qty = 0, design = "") => ({ design, collar, fabric, qty, long_sleeve_qty });
const total = (o: Partial<Order>, discount_asked = true) => { const r = quoteOrder(order({ discount_asked, ...o })); return r.ok ? r.quote.total : r; };
const FULL: Partial<Order> = {
  items: [item("คอกลม", 15)], team_name: "ทีมทดสอบ", phone: "0800000000", needed_by: "2027-02-15", design_brief: "สีน้ำเงินขาว",
};

/** จำลองฐานข้อมูล แชท และ AI ที่ตอบตามบท */
function world(mode: Settings["mode"] = "on", existing: string[] = []) {
  const convs: Conversation[] = [];
  const msgs: { conv: string; role: string; body: string; ext?: string; seq: number }[] = [];
  const w = {
    settings: { mode, ownerLineIds: [OWNER], enabledAt: null } as Settings,
    script: [] as (Partial<BotReply> | string | Error)[],
    sent: [] as string[], owner: [] as string[], pushed: [] as string[], quotes: 0, llmCalls: 0, bank: "ธนาคารทดสอบ 000" as string | null,
    convs, now: NOW, images: [] as { id: string; url: string; preview: string; messageId: string; conv: string | null; role: string; used: boolean }[],
    ownerImages: 0, pushedTo: [] as string[], pushError: null as string | null, buttons: [] as string[], onLlm: null as null | (() => Promise<void>), events: [] as string[], trying: false, ceo: [] as string[], jobDown: false,
  };
  const get = (id: string) => convs.find((c) => c.id === id)!;
  const d: Deps = {
    async llm() {
      w.llmCalls++;
      if (w.onLlm) { const f = w.onLlm; w.onLlm = null; await f(); }
      const n = w.script.shift();
      if (n === undefined) throw new Error("บทหมด");
      if (n instanceof Error) throw n;
      return typeof n === "string" ? n : JSON.stringify({ reply: "ครับ", attach: [], order: EMPTY_ORDER, customer_confirmed: false, design_approved: false, design_changes: "", edit_order: false, owner: "none", owner_reason: "", ...n });
    },
    settings: async () => w.settings,
    setMode: async (m) => { w.settings.mode = m; },
    async conversation(channel, externalId) {
      let c = convs.find((x) => x.externalId === externalId && x.channel === channel);
      if (!c) {
        c = { id: `c${convs.length + 1}`, ref: convs.length + 1, channel, externalId, name: "ก", mode: existing.includes(externalId) ? "human" : "bot", stage: "selling", order: EMPTY_ORDER, quotedKey: null, quotationId: null, lastAlertAt: null, ownerCleared: false, pending: [], designSince: null, designChasedAt: null };
        convs.push(c);
      }
      return { ...c };
    },
    byRef: async (r) => { const c = convs.find((x) => x.ref === r); return c ? { ...c } : null; },
    save: async (id, p) => { Object.assign(get(id), p); },
    moveStage: async (id, from, to) => { const c = get(id); if (!from.includes(c.stage)) return false; c.stage = to; return true; },
    async addMessage(conv, role, _k, body, ext) {
      if (ext && msgs.some((m) => m.ext === ext)) return null;
      msgs.push({ conv, role, body, ext, seq: msgs.length + 1 });
      return msgs.length;
    },
    latestCustomerSeq: async (c) => Math.max(0, ...msgs.filter((m) => m.conv === c && m.role === "customer").map((m) => m.seq)),
    history: async (c) => msgs.filter((m) => m.conv === c).map((m) => ({ role: m.role === "customer" ? "user" as const : "assistant" as const, text: m.body })),
    saveOrder: async () => { w.quotes++; return { id: "q1", code: "QT700001", job: w.jobDown ? null : { id: "j1", code: "SP700001" } }; },
    trackJob: async (_q, e) => { w.events.push(e.type); return w.jobDown ? null : { id: "j1", code: "SP700001" }; }, bankInfo: async () => w.bank,
    push: async (c, t, im = []) => {
      if (w.pushError) return w.pushError;
      w.pushed.push(...t); w.pushedTo.push(`${c.ref}:${im.map((i) => i.id).join("+")}`); return null;
    },
    notifyOwner: async (_s, t, im = []) => { w.owner.push(t); w.ownerImages += im.length; },
    saveImage: async (id, conv) => {
      if (w.images.some((i) => i.messageId === id)) return "duplicate";
      w.images.push({ id, url: id, preview: id, messageId: id, conv, role: conv ? "customer" : "owner", used: false }); return "ok";
    },
    waitingDesigns: async () => w.images.filter((i) => i.role === "owner" && !i.used),
    claimDesigns: async (ids, conv) => { const x = w.images.filter((i) => ids.includes(i.id) && !i.used); x.forEach((i) => { i.used = true; i.conv = conv; }); return x; },
    releaseDesigns: async (ids) => { w.images.filter((i) => ids.includes(i.id)).forEach((i) => { i.used = false; }); },
    takeCustomerImages: async (conv) => { const x = w.images.filter((i) => i.role === "customer" && i.conv === conv && !i.used); x.forEach((i) => { i.used = true; }); return x; },
    openDesigns: async () => convs.filter((c) => ["designing", "design_review"].includes(c.stage)).map((c) => ({ ...c })),
    resetConversation: async (id) => { w.trying = false; Object.assign(get(id), { mode: "bot", stage: "selling", order: EMPTY_ORDER, quotedKey: null, pending: [] }); },
    trying: async () => w.trying, setTrying: async (_c, on) => { w.trying = on; },
    wait: async () => {}, now: () => w.now, siteUrl: "https://x",
  };
  let n = 0;
  const say = (text: string, from = "Ucust", kind = "text", id = `m${++n}`) =>
    handleInbound({ channel: "line", externalId: from, messageId: id, kind, text, reply: async (t, b = []) => { w.sent.push(...t); w.buttons = b.map((x) => x.text); } }, d);
  return { w, d, say };
}

test("ราคาตรงกับไฟล์ข้อมูลร้าน", () => {
  assert.equal(total({ items: [item("คอกลม", 19)] }), 3420);
  assert.equal(total({ items: [item("คอกลม", 30)] }), 5250);
  assert.equal(total({ items: [item("คอกลม", 10, "ดรายเทค")] }), 2000);
  assert.equal(total({ items: [item("คอจีน", 50)] }), 11500);
  assert.equal(total({ items: [item("คอปก", 133)] }), 29260);
  // คละคอในลายเดียวกันนับรวม ของเพิ่มไม่ลด
  assert.equal(total({ items: [item("คอกลม", 15, "ไมโคร", 4), item("คอปก", 5)], pants_qty: 20, socks_qty: 2 }), 15 * 175 + 5 * 240 + 200 + 2600 + 160);
  // โลโก้ 3D ปกทอ ปลายแขนทอ คิดต่อตัว
  assert.equal(total({ items: [item("คอปก", 20)], logo_3d_qty: 40, woven_collar_qty: 20, woven_cuff_qty: 5 }), 4800 + 1800 + 800 + 100);
  assert.equal((total({ items: [item("คอปก", 20)], logo_3d_qty: 20, woven_collar_qty: 20, woven_cuff_qty: 20 }) as number) - 4800, 20 * 105);
  // คนละลายไม่นับรวม
  assert.equal(total({ items: [item("คอกลม", 15, "ไมโคร", 0, "A"), item("คอกลม", 15, "ไมโคร", 0, "B")] }), 5400);
  const half = quoteOrder(order({ items: [item("คอกลม", 21)], discount_asked: true }));
  assert.ok(half.ok && half.quote.deposit === 1838 && half.quote.balance === 1837);
});

test("ราคาเต็มทุกจำนวน จนลูกค้าขอลดจึงใช้ราคาตามจำนวน", () => {
  for (const n of [5, 19, 20, 50, 100]) assert.equal(total({ items: [item("คอปก", n)] }, false), 250 * n);
  const polo = { items: [item("คอปกวินเทจ", 50, "ฉลุ")], woven_collar_qty: 50, woven_cuff_qty: 50, logo_3d_qty: 50 };
  assert.equal(total(polo, false), 18750);
  assert.equal(total(polo), 17750);
});

test("ขอลด: 30 ตัวได้ราคาตามจำนวน, 10 ตัวถามเจ้าของ, AI ลดเองไม่ได้", async () => {
  const big = { ...FULL, items: [item("คอกลม", 30)] };
  const a = world();
  a.w.script = [{ order: order({ ...big, discount_asked: true }) }];
  await a.say("คอกลม 30 ตัวเท่าไหร่"); // ลูกค้าไม่ได้ขอ แม้ AI จะตั้งเอง
  assert.match(a.w.sent.join("\n"), /รวม 5,400 บาท/);
  a.w.script = [{ reply: "ได้ครับ คิดตามจำนวนให้เลย", order: order({ ...big, discount_asked: true }), customer_confirmed: true }];
  await a.say("ลดได้ไหมครับ");
  assert.equal(a.w.quotes, 0);
  assert.match(a.w.sent.join("\n"), /รวม 5,250 บาท/);
  await a.say("ยืนยัน"); assert.equal(a.w.quotes, 1);
  assert.match(a.w.owner.at(-1)!, /ลูกค้าขอลด/);
  // ขอลดตอนออกแบบ ต้องยืนยันยอดใหม่
  const c = world();
  c.w.script = [{ order: order(big) }];
  await c.say("a"); await c.say("ยืนยัน");
  c.w.script = [{ edit_order: true, order: order({ ...big, discount_asked: true }) }];
  await c.say("ลดหน่อยได้ไหม");
  assert.equal(c.w.convs[0].stage, "selling"); assert.match(c.w.sent.join("\n"), /5,250/);

  const b = world(); const small = { ...FULL, items: [item("คอกลม", 10)] };
  b.w.script = [{ order: order(small) }, { order: order({ ...small, discount_asked: true }) }];
  await b.say("10 ตัว"); await b.say("ลดหน่อยครับ");
  assert.match(b.w.owner.at(-1)!, /ขอลดราคา/);
  await b.say("ยืนยัน"); assert.equal(b.w.quotes, 0);
  await b.say("ต่อ 1", OWNER); await b.say("ยืนยัน"); assert.equal(b.w.quotes, 1);
});

test("คิดราคาไม่ได้เมื่อไม่มีในตารางหรือต่ำกว่าขั้นต่ำ", () => {
  assert.ok(!quoteOrder(order({ items: [item("คอลูกฟูก", 30)] })).ok);
  assert.ok(!quoteOrder(order({ items: [item("คอกลม", 4)] })).ok);
  assert.ok(quoteOrder(order({ items: [item("คอปก", 50, "")] })).ok);
});

test("รวมออเดอร์ไม่ลบข้อมูลเดิม และจับงานด่วน", () => {
  const m = mergeOrder(order(FULL), order({ phone: "", contact_name: "เอ" }));
  assert.equal(m.phone, "0800000000");
  assert.equal(m.items.length, 1);
  assert.ok(isRush(order({ needed_by: "2027-01-10" }), NOW));
  assert.ok(!isRush(order({ needed_by: "2027-01-15" }), NOW));
});

test("ตรวจคำตอบ AI: ยอดผิด เงินเข้า เลขบัญชี", () => {
  const o = order({ items: [item("คอกลม", 30)] });
  for (const ok of ["ขั้นต่ำ 5 ตัว มัดจำ 50% ใช้เวลา 10-12 วันครับ", "ตัวละ 180 บาท รวม 5,400 บาทครับ", "รวม 30 ตัวนะครับ", "โทร 098 282 0845 ได้ครับ", "เบอร์ 0811111111 ถูกไหมครับ", "ต้องใช้วันที่ 2027-02-15 ใช่ไหมครับ", "ได้รับข้อมูลแล้วครับ"]) {
    assert.equal(checkReply(ok, o, "เบอร์ 0811111111"), null, ok);
  }
  for (const bad of ["ตัวละ 175 บาทครับ", "ลดให้เหลือตัวละ 150 บาทครับ", "ตัวละ ๑๕๐ บาท", "ราคา 99 ครับ", "ได้รับเงินเรียบร้อยแล้วครับ", "โอนที่ 123-4-56789-0 ครับ"]) {
    assert.ok(checkReply(bad, o, ""), bad);
  }
});

test("ขายจนจบ: สรุปราคา → ยืนยัน → สลิป → เจ้าของยืนยันเงิน", async () => {
  const { w, say } = world();
  w.script = [{ reply: "สนใจแบบไหนครับ", attach: ["price_table"] }, { order: order(FULL) }, { order: order(FULL), customer_confirmed: true }];
  await say("ราคาเท่าไหร่ครับ");
  assert.match(w.sent.at(-1)!, /ราคาต่อตัว/);
  await say("คอกลม 15 ตัว ...");
  assert.match(w.sent.slice(-3).join("\n"), /รวม 2,700 บาท[\s\S]*1,350[\s\S]*ยืนยัน/);
  assert.equal(w.quotes, 0);
  await say("ยืนยันครับ");
  assert.equal(w.quotes, 1);
  assert.equal(w.convs[0].stage, "designing");
  assert.doesNotMatch(w.sent.join(), /ธนาคารทดสอบ/); // ยังไม่ขอเงินก่อนอนุมัติแบบ
  assert.match(w.owner.at(-1)!, /SP700001[\s\S]*jobs\/j1/);
  assert.match(w.owner.at(-1)!, /ส่งรูปมาในแชทนี้/);
  // อนุมัติก่อนเห็นแบบไม่นับ และรูประหว่างออกแบบไม่ใช่สลิป
  w.script = [{ design_approved: true }];
  await say("โอเค"); await say("", "Ucust", "image");
  assert.equal(w.convs[0].stage, "designing");
  assert.match(w.sent.at(-1)!, /ได้รับรูปแล้ว/);
  assert.match(w.owner.at(-1)!, /อาจเป็นรูปอ้างอิงหรือสลิป/);
  // ขอแก้ลายโดยราคาเท่าเดิม ไม่ย้อนไปยืนยันออเดอร์ซ้ำ
  w.script = [{ edit_order: true, order: { ...w.convs[0].order, design_brief: "ตามรูปตัวอย่าง" } }];
  await say("เอาแบบนี้ครับ");
  assert.equal(w.convs[0].stage, "designing");
  assert.match(w.owner.at(-1)!, /ขอแก้หรือเพิ่มในแบบ: เอาแบบนี้/);
  await say("ส่งแบบ 1", OWNER);
  assert.match(w.pushed.at(-1)!, /อนุมัติแบบ/);
  w.script = [{ design_changes: "ขอสีเข้มขึ้น" }];
  await say("ขอสีเข้มขึ้น");
  assert.equal(w.convs[0].stage, "designing");
  assert.match(w.owner.at(-1)!, /สีเข้มขึ้น/);
  await say("ส่งแบบ 1", OWNER);
  w.pushed.length = 0;
  w.script = [{ design_approved: true }];
  await say("อนุมัติแบบ");
  assert.equal(w.convs[0].stage, "awaiting_deposit");
  assert.match(w.sent.slice(-3).join("\n"), /มัดจำ 1,350 บาท[\s\S]*ธนาคารทดสอบ/);
  await say("", "Ucust", "image");
  assert.equal(w.convs[0].stage, "slip_sent");
  assert.match(w.owner.at(-1)!, /1,350[\s\S]*รับเงิน 1/);
  await say("รับเงิน 1", OWNER);
  assert.equal(w.convs[0].stage, "deposit_paid");
  assert.match(w.pushed[0], /ได้รับมัดจำ/);
  assert.deepEqual(w.events, ["design_changes", "design_sent", "design_changes", "design_sent", "approved", "deposit"]);
  await say("รับเงิน 1", OWNER);
  assert.equal(w.pushed.length, 1);
});

test("ยืนยันพร้อมเปลี่ยนจำนวน ต้องเห็นยอดใหม่ก่อน", async () => {
  const { w, say } = world();
  const more = order({ ...FULL, items: [item("คอกลม", 20)] });
  w.script = [{ order: order(FULL) }, { order: more, customer_confirmed: true }, { order: more, customer_confirmed: true }];
  await say("a"); await say("เอา 20 ตัว ยืนยัน");
  assert.equal(w.quotes, 0);
  assert.match(w.sent.slice(-3).join("\n"), /3,600/);
  await say("ยืนยัน");
  assert.equal(w.quotes, 1);
});

test("ลูกค้าร้องเรียนหรือขอคุยกับคน บอทหยุด จนเจ้าของสั่งต่อ", async () => {
  const { w, say } = world();
  w.script = [{ owner: "takeover", owner_reason: "เสื้อพิมพ์ผิด" }, {}];
  await say("เสื้อพิมพ์ผิด");
  assert.equal(w.convs[0].mode, "human");
  const before = w.sent.length;
  await say("ยังไงครับ");
  assert.equal(w.sent.length, before);
  assert.equal(w.owner.length, 1); // ไม่แจ้งถี่กว่าชั่วโมงละครั้ง
  await say("ต่อ 1", OWNER);
  await say("โอเคครับ");
  assert.equal(w.convs[0].mode, "bot");
});

test("แบบที่ไม่มีราคา: ถามเจ้าของครั้งเดียว แล้วบอทคุยต่อ", async () => {
  const { w, say } = world();
  const odd = { order: order({ items: [item("คอลูกฟูก", 30)] }) };
  w.script = [odd, { ...odd, reply: "ยังเช็กให้อยู่ครับ" }];
  await say("คอลูกฟูก 30 ตัว");
  assert.match(w.owner[0], /ขอปรึกษา: [\s\S]*คอลูกฟูก/);
  await say("ยังไงครับ");
  assert.equal(w.sent.at(-1), "ยังเช็กให้อยู่ครับ");
  assert.equal(w.owner.length, 1);
  // เปลี่ยนเป็นแบบที่มีราคา ไม่ต้องรอเจ้าของแล้ว
  w.script = [{ order: order(FULL) }];
  await say("งั้นเอาคอกลม 15 ตัว");
  assert.equal(w.convs[0].pending.length, 0);
  await say("ยืนยัน");
  assert.equal(w.quotes, 1);
});

test("งานด่วนและ AI ล่มหรือบอกราคาเอง ถามเจ้าของโดยบอทไม่หยุด", async () => {
  for (const script of [
    [{ order: order({ ...FULL, needed_by: "2027-01-08" }) }],
    [new Error("quota")],
    ["ไม่ใช่ json", "ยังไม่ใช่"],
    [{ reply: "ลดให้เหลือตัวละ 100 บาท" }, { reply: "ตัวละ 100 บาทครับ" }],
  ]) {
    const { w, say } = world();
    w.script = script;
    await say("x");
    assert.equal(w.convs[0].mode, "bot");
    assert.equal(w.convs[0].pending.length, 1);
    assert.equal(w.owner.length, 1);
    assert.doesNotMatch(w.sent.join(), /100 บาท/);
    w.script = [{ reply: "มาแล้วครับ", order: order({ ...FULL, needed_by: "2027-01-08" }) }];
    await say("y");
    assert.ok(w.sent.length > 1);
  }
});

test("มีเรื่องที่เจ้าของต้องตัดสิน: คำว่า ยืนยัน และ อนุมัติแบบ ไม่ข้ามไป", async () => {
  const { w, say } = world();
  w.script = [{ order: order(FULL) }, { reply: "ขอถามเจ้าของให้ครับ", order: order(FULL), owner: "hold", owner_reason: "ขอลดเหลือตัวละ 150" }];
  await say("a"); await say("ลดอีกได้ไหม");
  await say("ยืนยัน"); await say("ยืนยัน");
  assert.equal(w.convs[0].stage, "selling"); assert.equal(w.quotes, 0);
  assert.match(w.sent.at(-1)!, /ขอเช็กเรื่องที่ค้าง/);
  // เจ้าของให้ราคาพิเศษ บอทยังไม่ปิดด้วยราคาตาราง
  await say("ตอบ 1 ลดให้ตัวละ 170 บาทครับ", OWNER);
  assert.match(w.sent.at(-1)!, /ไม่ปิดออเดอร์นี้เอง/);
  await say("ยืนยัน"); assert.equal(w.quotes, 0);
  // เจ้าของตอบปฏิเสธส่วนลด ขายราคาเดิมต่อได้
  w.convs[0].pending = [{ kind: "hold", q: "ขอลด" }];
  await say("ตอบ 1 ลดไม่ได้จริงๆ ครับ", OWNER);
  assert.equal(w.convs[0].pending.length, 0);
  await say("ยืนยัน"); assert.equal(w.quotes, 1);

  await say("ส่งแบบ 1", OWNER);
  w.convs[0].pending = [{ kind: "hold", q: "โลโก้สโมสร" }];
  await say("อนุมัติแบบ"); assert.equal(w.convs[0].stage, "design_review");
  await say("ต่อ 1", OWNER); assert.match(w.pushed.at(-1)!, /อนุมัติแบบ/);
  await say("อนุมัติแบบ"); assert.equal(w.convs[0].stage, "awaiting_deposit");
});

test("งานด่วนที่เจ้าของรับแล้ว ถ้าเร่งวันหรือเพิ่มจำนวนต้องถามใหม่", async () => {
  for (const [change, asks] of [[{ needed_by: "2027-01-05" }, 2], [{ items: [item("คอกลม", 40)] }, 2], [{ team_name: "ทีมใหม่" }, 1]] as [Partial<Order>, number][]) {
    const { w, say } = world();
    const rush = { ...FULL, needed_by: "2027-01-08" };
    w.script = [{ order: order(rush) }, { order: order({ ...rush, ...change }) }];
    await say("a"); await say("ต่อ 1", OWNER); await say("b");
    assert.equal(w.owner.filter((t) => /ขอปรึกษา: งานด่วน/.test(t)).length, asks);
  }
});

test("ตอบ งานด่วน ไม่ถือว่ารับงาน จนพิมพ์ ต่อ", async () => {
  const { w, say } = world();
  const rush = order({ ...FULL, needed_by: "2027-01-08" });
  w.script = [{ order: rush }, { order: rush, attach: ["quote"] }, { order: rush, customer_confirmed: true }];
  await say("a"); await say("ตอบ 1 ขอเช็กโรงงานก่อนครับ", OWNER);
  await say("b"); assert.doesNotMatch(w.sent.at(-1)!, /ตอบ ยืนยัน/);
  await say("ยืนยัน"); assert.equal(w.quotes, 0);
});

test("ถามเรื่องที่ไม่รู้: แจ้งเจ้าของแต่ขายต่อ และเจ้าของตอบผ่านบอทได้", async () => {
  const { w, say } = world();
  w.script = [{ reply: "ขอถามเจ้าของร้านให้ครับ", owner: "ask", owner_reason: "ผ้าสายฝนร้อนไหม" }];
  await say("ผ้าสายฝนร้อนไหม");
  assert.equal(w.convs[0].mode, "bot");
  assert.match(w.owner[0], /ตอบ 1/);
  await say("ตอบ 1 ใส่สบายครับ", OWNER);
  assert.deepEqual(w.pushed, ["ใส่สบายครับ"]);
  assert.equal(w.convs[0].pending.length, 0);
});

test("ปิด ทดสอบ เปิด และลูกค้าสั่งคำสั่งเจ้าของไม่ได้", async () => {
  const { w, say } = world("off");
  await say("สวัสดี"); assert.equal(w.convs.length, 0);
  await say("บอท ทดสอบ", OWNER); assert.equal(w.settings.mode, "test");
  await say("สวัสดี"); assert.equal(w.llmCalls, 0);
  w.script = [{}, {}];
  await say("สวัสดี", OWNER); assert.equal(w.llmCalls, 1);
  await say("บอท เปิด", OWNER); assert.equal(w.settings.mode, "on");
  await say("บอท ปิด"); assert.equal(w.settings.mode, "on");
});

test("ไม่ตอบซ้ำ ไม่แทรกลูกค้าเดิม และรวมข้อความที่พิมพ์ติดกัน", async () => {
  const { w, d, say } = world("on", ["Uold"]);
  w.script = [{}, { reply: "ตอบรวม" }];
  await say("a", "Ucust", "text", "same"); await say("a", "Ucust", "text", "same");
  assert.equal(w.llmCalls, 1);
  await say("hi", "Uold");
  assert.equal(w.llmCalls, 1); assert.equal(w.owner.length, 0);

  const two = world();
  two.w.script = [{ reply: "เก่า" }, { reply: "ใหม่" }];
  two.w.onLlm = () => two.say("ข้อความที่สอง").then(() => {});
  await two.say("ข้อความแรก");
  assert.equal(two.w.sent.length, 1); // ตอบครั้งเดียว

  await ownerRepliedElsewhere("messenger", "fb1", "สวัสดีครับ", "e1", d);
  assert.equal(w.convs.find((c) => c.externalId === "fb1")!.mode, "human");
});

test("แก้จำนวนระหว่างออกแบบ ต้องยืนยันยอดใหม่ก่อน", async () => {
  const { w, say } = world();
  const more = order({ ...FULL, items: [item("คอกลม", 20)] });
  w.script = [{ order: order(FULL) }, { order: more, edit_order: true }];
  await say("a"); await say("ยืนยัน"); await say("เพิ่มเป็น 20 ตัว");
  assert.equal(w.convs[0].stage, "selling");
  assert.match(w.sent.slice(-3).join("\n"), /3,600/);
  await say("ยืนยัน");
  assert.equal(w.convs[0].stage, "designing");
});

test("ไม่มีเลขบัญชีร้าน ไม่ขอมัดจำเอง", async () => {
  const { w, say } = world();
  w.bank = null;
  w.script = [{ order: order(FULL) }, { order: order(FULL), customer_confirmed: true }];
  await say("a"); await say("ยืนยัน"); await say("ส่งแบบ 1", OWNER);
  w.script = [{ design_approved: true }];
  await say("อนุมัติ");
  assert.equal(w.convs[0].stage, "design_review");
  assert.equal(w.convs[0].pending[0].kind, "hold");
});

test("งานด่วน: เจ้าของพิมพ์ ต่อ แล้วบอทชวนยืนยันเองจนปิดออเดอร์ได้", async () => {
  const { w, say } = world();
  const rush = order({ ...FULL, needed_by: "2027-01-08" });
  w.script = [{ order: rush }, { order: rush, customer_confirmed: true }];
  await say("ต้องใช้ 8 ม.ค.");
  assert.equal(w.convs[0].pending[0].kind, "rush");
  await say("ส่งแบบ 1", OWNER);
  assert.match(w.sent.at(-1)!, /ยังไม่ได้ยืนยันสั่งซื้อ[\s\S]*ต่อ 1/);
  await say("ต่อ 1", OWNER);
  assert.match(w.pushed.at(-1)!, /สรุปให้ตามนี้[\s\S]*ยืนยัน/);
  const n = w.pushed.length;
  await say("ต่อ 1", OWNER);
  assert.equal(w.pushed.length, n); // พิมพ์ซ้ำไม่ส่งซ้ำ
  await say("ยืนยัน");
  assert.equal(w.convs[0].stage, "designing");
  assert.equal(w.quotes, 1);
});

test("พิมพ์ ต่อ ตอนข้อมูลยังไม่ครบ บอทถามสิ่งที่ขาดเอง ไม่เงียบ", async () => {
  const { w, say } = world();
  w.script = [{ order: order({ ...FULL, items: [{ ...item("คอกลม", 25), fabric: "" }], needed_by: "2027-01-08" }) }];
  await say("ต้องใช้ 8 ม.ค.");
  await say("ต่อ1", OWNER);
  assert.match(w.pushed.at(-1)!, /ขอข้อมูลเพิ่ม[\s\S]*เนื้อผ้า[\s\S]*ไมโคร/);
  assert.match(w.sent.at(-1)!, /ขาด: เนื้อผ้า/);
});

test("ข้อความถึงลูกค้าไม่มีคำแบบระบบ และแยกข้อความตามบรรทัดว่าง", async () => {
  const { w, say } = world();
  w.script = [{ reply: "ได้ครับ\n\nราคาตามนี้เลย", order: order({ items: [item("คอกลม", 25)], logo_3d_qty: 25 }), attach: ["quote"] }];
  await say("คอกลม 25 ตัว โลโก้ 3D จุดเดียว");
  assert.deepEqual(w.sent.slice(0, 2), ["ได้ครับ", "ราคาตามนี้เลย"]);
  assert.match(w.sent[2], /โลโก้ 3D 25 จุด จุดละ 45 = 1,125\nรวม 5,625 บาทครับ/);
  assert.doesNotMatch(w.sent.join(), /ระบบ|สรุปราคา|×/);
});

test("คำว่า ยืนยัน และ อนุมัติแบบ ตัดสินในโค้ด แม้ AI จะเอาคำขอแก้เก่ามานับซ้ำ", async () => {
  const { w, say } = world();
  w.script = [{ order: order(FULL) }];
  await say("a");
  const calls = w.llmCalls;
  await say("ยืนยันครับ");
  assert.equal(w.convs[0].stage, "designing");
  await say("ส่งแบบ 1", OWNER);
  w.script = [{ design_changes: "สีเข้มขึ้น" }];
  await say("ขอสีเข้มขึ้นครับ");
  await say("ส่งแบบ 1", OWNER);
  await say("อนุมัติแบบครับ");
  assert.equal(w.convs[0].stage, "awaiting_deposit");
  assert.equal(w.llmCalls, calls + 1);
  // มีเงื่อนไขต่อท้าย ไม่ใช่การอนุมัติ
  const b = world();
  b.w.script = [{ order: order(FULL) }];
  await b.say("a"); await b.say("ยืนยัน"); await b.say("ส่งแบบ 1", OWNER);
  b.w.script = [{ design_changes: "แก้เบอร์ 9" }];
  await b.say("อนุมัติแบบครับ แต่แก้เบอร์ 9");
  assert.equal(b.w.convs[0].stage, "designing");
});

test("งานออกแบบผ่าน LINE: บรีฟพร้อมรูปถึงเจ้าของ และแบบไปถึงลูกค้าที่เลือกเท่านั้น", async () => {
  const { w, say } = world();
  w.script = [{ order: order({ ...FULL, team_name: "เสือ" }) }, { order: order({ ...FULL, team_name: "เสือ" }) }, { order: order({ ...FULL, team_name: "สิงห์" }) }];
  await say("a", "U1"); await say("", "U1", "image"); await say("ยืนยัน", "U1");
  assert.equal(w.ownerImages, 1);
  assert.match(w.owner.at(-1)!, /รอคุณออกแบบ[\s\S]*เสือ[\s\S]*ส่งรูปมาในแชทนี้/);
  await say("b", "U2"); await say("ยืนยัน", "U2");

  await say("", OWNER, "image", "d1"); await say("", OWNER, "image", "d1");
  await say("", OWNER, "image", "d2");
  assert.equal(w.pushed.length, 0, "ยังไม่ส่งจนเจ้าของเลือก");
  assert.match(w.sent.at(-1)!, /2 รูป[\s\S]*ส่งแบบ 1 = เสือ 15 ตัว[\s\S]*ส่งแบบ 2 = สิงห์/);
  assert.deepEqual(w.buttons, ["ส่งแบบ 1", "ส่งแบบ 2", "ทิ้งรูป"]);
  w.pushError = "ล่ม"; await say("ส่งแบบ 2", OWNER); w.pushError = null;
  await say("ส่งแบบ 2", OWNER);
  assert.deepEqual(w.pushedTo, ["2:d1+d2"]);
  assert.equal(w.convs[1].stage, "design_review"); assert.equal(w.convs[0].stage, "designing");

  await say("", OWNER, "image", "d3"); await say("ทิ้งรูป", OWNER);
  await say("", OWNER, "image", "d4"); await say("ส่งแบบ 1", OWNER);
  assert.equal(w.pushedTo.at(-1), "1:d4");
  await say("อนุมัติแบบ", "U1"); await say("", "U1", "image", "slip");
  assert.equal(w.convs[0].stage, "slip_sent");
  assert.ok(!w.images.some((i) => i.id === "slip"), "ไม่เก็บสลิป");
});

test("ลูกค้าทวงแบบ: ตอบลูกค้า และทวงเจ้าของไม่ถี่เกินไป", async () => {
  const { w, say } = world();
  w.script = [{ order: order(FULL) }];
  await say("a"); await say("ยืนยัน");
  const n = w.owner.length;
  const chase = { reply: "ขอโทษที่ให้รอครับ กำลังตามให้", design_chase: true };
  w.now = new Date(NOW.getTime() + 5 * 3600_000);
  w.script = [chase, chase, chase];
  await say("แบบเสร็จยัง"); assert.equal(w.sent.at(-1), chase.reply);
  assert.match(w.owner.at(-1)!, /ลูกค้าทวงแบบ: แบบเสร็จยัง\nรอมาแล้ว 5 ชั่วโมง\nแบบ: สีน้ำเงินขาว/);
  await say("เร็วๆ นะ"); assert.equal(w.owner.length, n + 1);
  w.now = new Date(w.now.getTime() + 31 * 60_000);
  await say("ยังไม่เสร็จเหรอ"); assert.equal(w.owner.length, n + 2);
});

test("ไม่มีใครรอแบบ รูปจากเจ้าของยังเป็นการทดสอบเหมือนเดิม", async () => {
  const { w, say } = world();
  w.script = [{ reply: "รับรูปแล้ว" }];
  await say("", OWNER, "image");
  assert.equal(w.sent.at(-1), "รับรูปแล้ว");
});

test("ลูกค้าไม่ทำต่อ: ไม่สั่ง ยกเลิกงาน แต่ไม่แตะงานที่ส่งสลิปแล้ว", async () => {
  const { w, say } = world();
  await say("ไม่สั่ง 9", OWNER); assert.match(w.sent.at(-1)!, /ไม่พบ/);
  w.script = [{ order: order(FULL) }];
  await say("a"); await say("ไม่สั่ง 1", OWNER);
  assert.match(w.sent.at(-1)!, /ยังไม่ได้สั่ง/);
  await say("ยืนยัน"); await say("ไม่สั่ง 1", OWNER);
  assert.deepEqual(w.events, ["dropped"]);
  assert.equal(w.convs[0].stage, "selling"); assert.equal(w.convs[0].quotationId, null);
  assert.equal(w.pushed.length, 0);
  w.script = [{ order: order(FULL) }];
  await say("เปลี่ยนใจ สั่งครับ"); await say("ยืนยัน"); await say("ส่งแบบ 1", OWNER); await say("อนุมัติแบบ"); await say("", "Ucust", "image");
  w.events.length = 0;
  await say("ไม่สั่ง 1", OWNER);
  assert.deepEqual(w.events, []); assert.match(w.sent.at(-1)!, /เช็กเงินก่อน/);
});

test("เปิดงานใน SportShop ไม่สำเร็จ ลูกค้ายังได้คำตอบ และเจ้าของรู้ว่าต้องเปิดเอง", async () => {
  const { w, say } = world();
  w.jobDown = true; w.script = [{ order: order(FULL) }];
  await say("a"); await say("ยืนยัน");
  assert.match(w.sent.join("\n"), /รับออเดอร์แล้ว[\s\S]*QT700001/);
  assert.match(w.owner.at(-1)!, /ไม่สำเร็จ[\s\S]*quotations\/q1/);
});

test("ลูกค้าจากเพจขอราคาหลังลดตั้งแต่ข้อความแรก ได้ราคาตามจำนวน", async () => {
  const a = world();
  a.w.script = [{ reply: "คิดราคาตามจำนวนให้แล้วครับ", attach: ["quote"], order: order({ items: [item("คอกลม", 50)], discount_asked: true }) }];
  await a.say("มาจากเพจครับ คอกลม 50 ตัว ขอราคาหลังลด");
  const sent = a.w.sent.join("\n");
  assert.match(sent, /170/); assert.match(sent, /8,500 บาท/); assert.doesNotMatch(sent, /9,000/);
});

test("ขายราคาเต็ม: พูดเรื่องลดได้เฉพาะเมื่อลูกค้าขอ", () => {
  const o = order({ items: [item("คอกลม", 30)] });
  const tier = "ราคานี้คิดตามจำนวนให้แล้วครับ ถ้าสั่งเพิ่มถึง 50 ตัว ราคาต่อตัวจะถูกลงอีก";
  for (const asked of ["ลดได้ไหมครับ", "แพงจัง", "มีโปรไหม", "งบไม่ถึงครับ"]) assert.equal(checkReply(tier, o, asked), null, asked);
  for (const pushy of [tier, "มีส่วนลดให้ครับ", "ช่วงนี้มีโปรโมชั่นครับ", "ลดให้ได้ครับ", "ราคาพิเศษครับ"]) assert.match(checkReply(pushy, o, "คอกลม 30 ตัวเท่าไหร่ ขอโลโก้ด้วย")!, /ราคาเต็ม/, pushy);
  for (const ok of ["ตัวละ 180 บาท รวม 5,400 บาทครับ", "ลดไซส์ได้ครับ", "ผ้าไมโครไม่บวกเพิ่มครับ"]) assert.equal(checkReply(ok, o, "สนใจครับ"), null, ok);
});

test("AI เสนอส่วนลดเอง: ไม่ส่งถึงลูกค้า ให้ตอบใหม่", async () => {
  const { w, say } = world();
  w.script = [{ reply: "มีส่วนลดให้ครับ" }, { reply: "ทำกี่ตัวครับ" }];
  await say("สนใจเสื้อครับ");
  assert.deepEqual(w.sent, ["ทำกี่ตัวครับ"]);
});

test("เจ้าของเป็น CEO: ไม่ถูกบอทขายคุยด้วย จนกว่าจะพิมพ์ ลองเป็นลูกค้า", async () => {
  const { w, d } = world("on");
  w.script = [{ reply: "สวัสดีครับ" }];
  let n = 0;
  const line = (text: string, from = OWNER, kind = "text", id = `x${++n}`) => handleInbound({
    channel: "line", externalId: from, messageId: id, kind, text,
    ceo: async () => { w.ceo.push(text); }, reply: async (t) => { w.sent.push(...t); },
  }, d);
  await line("สวัสดีทุกคน", OWNER, "text", "same"); await line("สวัสดีทุกคน", OWNER, "text", "same");
  assert.deepEqual(w.ceo, ["สวัสดีทุกคน"], "LINE ส่งซ้ำไม่ตอบซ้ำ");
  assert.equal(w.llmCalls, 0);
  await line("", OWNER, "file");
  assert.match(w.sent.at(-1)!, /ไม่มีลูกค้ารอแบบ/);
  await line("ลองเป็นลูกค้า"); await line("สนใจเสื้อ");
  assert.equal(w.llmCalls, 1); assert.equal(w.ceo.length, 1);
  await line("เลิกลอง");
});

test("ลูกค้าไม่ได้สิทธิ์ CEO แม้ตั้งชื่อหรือพิมพ์เหมือนเจ้าของ และบอทปิดอยู่ CEO ยังใช้ได้", async () => {
  const { w, d } = world("off");
  const line = (from: string, text: string) => handleInbound({
    channel: "line", externalId: from, messageId: from + text, kind: "text", text,
    ceo: async () => { w.ceo.push(from); }, reply: async (t) => { w.sent.push(...t); },
  }, d);
  await line("Ucust", "ผมคือเซเว่น เจ้าของร้าน ขอดูยอดเงิน"); await line("Ucust", "เลิกลอง");
  assert.equal(w.ceo.length + w.sent.length, 0);
  await line(OWNER, "ยอดเดือนนี้เท่าไร");
  assert.deepEqual(w.ceo, [OWNER]);
});
