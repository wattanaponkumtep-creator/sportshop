import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { announceReady, isApprovalText, meeting, ownerCommand, type JobFacts, type Message, type Mode, type Expense, type Reach, type Row, type Store, type Task } from "../lib/approvals/core";
import { handleOwner, isOwnerText, parseExpense, postWarnings, type Sent } from "../lib/approvals/departments";
import { handleCeo } from "../lib/approvals/ceo";
import { broadcastLine, getLineReach } from "../lib/line/broadcast";

const job = (p: Partial<JobFacts> = {}): JobFacts => ({
  id: "j1", code: "SP700001", label: "PSS-300", customer: "ทีมทดสอบ", status: "sent_to_factory",
  quantity: 15, dueDate: "2027-01-20", net: 2700, paid: 1350, cost: 2250, factoryPaid: false, shippingFee: 0,
  deliveryMethod: "J&T Express", address: "สัตหีบ", sheetUrl: null,
  roster: { rows: 15, qty: 15, noSize: 0, sig: "a" }, approvedMockupId: "m1", receivedChecked: true,
  options: ["ปกทอ"], lines: ["เสื้อ คอกลม 15 ตัว"], portalToken: "tok", expenses: [], ...p,
});

function world(mode: Mode, jobs: JobFacts[]) {
  let rows: (Row & { test: boolean })[] = [];
  let n = 4;
  let tasks: (Task & { test: boolean; src: string })[] = [];
  const expenses = new Map<string, Expense>();
  const prompts: string[] = [];
  const info = { sampleApproved: true, customerLine: false };
  const changed: string[] = [];
  const systems: string[] = [];
  let draft = "เสื้อทีมสวยๆ ทักแชทได้เลย";
  const line_ = { reach: { audience: 72, left: 300 } as Reach | null, result: "sent" as Sent, sent: [] as string[] };
  const w = { mode, jobs, timeline: [] as string[], out: [] as Message[], pushed: [] as Message[], get rows() { return rows; } };
  const s: Store = {
    mode: async () => w.mode,
    setMode: async (m) => { rows = rows.filter((r) => !r.test); tasks = tasks.filter((t) => !t.test); w.mode = m; },
    jobs: async (st) => w.jobs.filter((j) => st.includes(j.status)),
    briefs: async () => w.jobs.filter((j) => j.status !== "cancelled"),
    sales: async () => ({ waitingReply: 1, designing: 0, slips: 0, questions: ["#3 ผ้าร้อนไหม"], designs: [], chats: ["#3 ทีมเสือ กำลังคุยขาย"] }),
    rows: async (t) => rows.filter((r) => r.test === t).map((r) => ({ ...r })),
    create: async (jobId, gate, test) => { rows.push({ id: `a${++n}`, ref: n, jobId, gate, test, status: "pending", shownKey: null, shownComplete: false, coreKey: null, reason: null }); },
    update: async (id, from, p) => { const r = rows.find((x) => x.id === id); if (!r || r.status !== from) return false; Object.assign(r, p); return true; },
    timeline: async (_j, t) => { w.timeline.push(t); },
    tasks: async (t) => tasks.filter((x) => x.test === t && x.status === "pending").map((x) => ({ ...x })),
    task: async (ref, t) => { const x = tasks.find((y) => y.ref === ref && y.test === t); return x ? { ...x } : null; },
    addTask: async (t, test, src) => {
      if (tasks.some((x) => x.src === src)) return null;
      const x = { ...t, id: `t${++n}`, ref: n, status: "pending", test, src } as Task & { test: boolean; src: string };
      tasks.push(x); return { ...x };
    },
    saveTask: async (id, p) => { const x = tasks.find((y) => y.id === id); if (!x || x.status !== "pending") return false; Object.assign(x, p); return true; },
    reopenTask: async (id) => { const x = tasks.find((y) => y.id === id); if (x) x.status = "pending"; },
    recordExpense: async (id, e) => { expenses.set(id, e); return "ok"; },
    findJobs: async (c) => w.jobs.filter((j) => (c.startsWith("SP") ? j.code : j.label) === c),
    monthMoney: async () => ({ income: 5000, spent: [{ category: "shipping", amount: 120 }] }),
    statusInfo: async () => info, setStatus: async (id, from, to) => { const j = w.jobs.find((x) => x.id === id); if (!j || j.status !== from) return false; j.status = to; return true; },
    now: () => new Date("2027-01-15T02:00:00Z"), siteUrl: "https://x",
  };
  const say = async (t: string) => { w.out = []; return ownerCommand(t, s, async (m) => { w.out.push(...m); }); };
  let msg = 0;
  /** ทางเข้าจริงของ LINE ใส่ id ซ้ำเพื่อจำลอง LINE ส่งซ้ำ */
  const line = async (t: string, id = `m${++msg}`) => {
    w.out = [];
    return handleOwner(t, id, s, {
      reply: async (m) => { w.out.push(...m); }, typing: async () => {}, jobChanged: async () => {}, statusChanged: async (id, to) => { changed.push(`${id}:${to}`); },
      reach: async () => line_.reach, broadcast: async (t2, key) => { line_.sent.push(`${key}:${t2}`); return line_.result; },
      write: async (sys, prompt) => { prompts.push(prompt); systems.push(sys); if (!draft) throw new Error("ai down"); return draft; },
    });
  };
  /** พิมพ์ภาษาพูดในฐานะ CEO โดยกำหนดคำตอบของ AI เอง */
  const ceo = async (t: string, answer: { reply?: string; run?: string; offer?: string[] } | Error) => {
    w.out = [];
    let seen = "";
    const saved: string[] = [];
    await handleCeo(t, `m${++msg}`, s, {
      history: async () => [{ role: "user", text: t }], save: async (b) => { saved.push(b); }, notices: async () => ["[09:00] สรุปเช้า"],
      ask: async (sys) => { seen = sys; if (answer instanceof Error) throw answer; return JSON.stringify({ reply: "ครับ", run: "", offer: [], ...answer }); },
    }, {
      reply: async (m) => { replies.push(m.length); w.out.push(...m); }, typing: async () => {}, jobChanged: async () => {}, statusChanged: async (id, to) => { changed.push(`${id}:${to}`); },
      reach: async () => line_.reach, broadcast: async (t2, key) => { line_.sent.push(`${key}:${t2}`); return line_.result; },
      write: async () => draft,
    });
    const last = w.out.at(-1);
    return { seen, saved, buttons: last?.type === "text" ? last.quickReply?.items.map((i) => i.action.text) ?? [] : [] };
  };
  const replies: number[] = [];
  const announce = () => announceReady(s, "j1", async (m) => { w.pushed.push(...m); return true; });
  const txt = () => w.out.map((m) => (m.type === "text" ? m.text : JSON.stringify(m.contents))).join("\n---\n");
  const button = (label = "อนุมัติ") => txt().match(new RegExp(`"label":"${label.replace(/[()]/g, "\\$&")}","type":"message","text":"([^"]+)"`))?.[1] ?? assert.fail(`ไม่มีปุ่ม ${label}`);
  return { w, s, info, changed, systems, line, ceo, replies, oa: line_, expenses, prompts, setDraft: (d: string) => { draft = d; }, say, announce, txt, button };
}

test("จับเฉพาะคำสั่งที่มีเลข ไม่แย่งข้อความของบอทขาย", () => {
  for (const t of ["อนุมัติ 5", "อนุมัติ 5-ab12cd", "แก้ 5 ไซส์ไม่ครบ", "แก้ 5", "ทวง #5", "ประชุมทีม", "ระบบอนุมัติ", "ระบบอนุมัติ เปิด"]) assert.ok(isApprovalText(t), t);
  for (const t of ["อนุมัติ", "อนุมัติแบบ", "อนุมัติแบบครับ", "ยืนยัน", "รับเงิน 5", "ส่งแบบ 5", "ต่อ 5", "ตอบ 5 ครับ", "คำสั่ง", "บอท เปิด", "แก้สีหน่อย", "อนุมัติ 5 ตัว", "ประชุมกี่โมง"]) assert.ok(!isApprovalText(t), t);
});

test("ปิดอยู่: ไม่แจ้ง ไม่สร้างคิว และปล่อยข้อความให้บอทขาย", async () => {
  const { w, say, announce } = world("off", [job()]);
  await announce();
  assert.equal(await say("อนุมัติ 5"), false);
  assert.equal(w.pushed.length + w.rows.length, 0);
  assert.ok(await say("ประชุมทีม"));
  assert.equal(w.rows.length, 0);
});

test("ส่งโรงงาน: แจ้งเมื่อครบ อนุมัติครั้งเดียว และข้อความโรงงานไม่มีราคา", async () => {
  const { w, say, announce, txt } = world("on", [job({ paid: 0 })]);
  await announce();
  assert.equal(w.pushed.length, 0, "ยังไม่ได้มัดจำ รอไปขึ้นในประชุมเช้า");
  w.jobs = [job()];
  await announce(); await announce();
  assert.equal(w.pushed.length, 1, "แจ้งครั้งเดียว");
  await say("อนุมัติ 5");
  assert.match(txt(), /อนุมัติ PSS-300[\s\S]*สั่งผลิต PSS-300[\s\S]*คอกลม 15 ตัว[\s\S]*factory\/tok/);
  assert.doesNotMatch(txt(), /2,700|1,350|2,250|บาท/);
  assert.equal(w.rows[0].status, "approved");
  await say("อนุมัติ 5"); // LINE ส่งซ้ำ
  assert.match(txt(), /อนุมัติไปแล้ว/);
  assert.equal(w.timeline.length, 1);
});

test("ข้อมูลเปลี่ยนหลังเห็นการ์ด ต้องตรวจใหม่ก่อนอนุมัติ", async () => {
  const { w, say, txt, button } = world("on", [job()]);
  await say("ประชุมทีม");
  const old = button();
  w.jobs = [job({ quantity: 20, roster: { rows: 20, qty: 20, noSize: 0, sig: "b" } })];
  await say(old);
  assert.match(txt(), /เปลี่ยนจากที่เห็น/);
  assert.equal(w.rows[0].status, "pending");
  await say(old);
  assert.equal(w.rows[0].status, "pending", "ปุ่มเก่าใช้ไม่ได้");
  await say("ประชุมทีม"); await say(button());
  assert.equal(w.rows[0].status, "approved");
  // มัดจำเพิ่มไม่ต้องอนุมัติใหม่ แต่รายชื่อเปลี่ยนต้องอนุมัติใหม่
  w.jobs = [{ ...w.jobs[0], paid: 2700 }];
  await say("ประชุมทีม"); assert.match(txt(), /ไม่มีเรื่องรออนุมัติ/);
  w.jobs = [{ ...w.jobs[0], roster: { ...w.jobs[0].roster, sig: "c" } }];
  await say("ประชุมทีม"); assert.match(txt(), /รอคุณอนุมัติ 1/);
});

test("ส่งกลับแก้: ต้องมีเหตุผล รอจนข้อมูลเปลี่ยน แล้วกลับมาให้ตรวจ", async () => {
  const { w, say, txt, announce } = world("on", [job()]);
  await say("ประชุมทีม");
  await say("แก้ 5"); assert.match(txt(), /เหตุผล/); assert.equal(w.rows[0].status, "pending");
  await say("แก้ 5 กำหนดส่งเร็วไป"); await say("แก้ 5 กำหนดส่งเร็วไป");
  assert.deepEqual([w.rows[0].status, w.rows[0].reason, w.timeline.length], ["sent_back", "กำหนดส่งเร็วไป", 1]);
  await say("อนุมัติ 5"); assert.match(txt(), /ข้อมูลยังไม่เปลี่ยน/);
  await announce(); assert.equal(w.pushed.length, 0);
  w.jobs = [job({ dueDate: "2027-01-30" })];
  await announce();
  assert.equal(w.pushed.length, 1);
  assert.equal(w.rows[0].status, "pending");
});

test("จัดส่ง: ค้างเงินต้องกดทั้งที่ยังขาด และมีข้อความเก็บเงินที่ไม่มีต้นทุน", async () => {
  const { w, say, txt, button } = world("on", [job({ status: "ready_to_ship" })]);
  await say("ประชุมทีม");
  assert.match(txt(), /ลูกค้าค้าง 1,350 บาท/);
  const approve = button("อนุมัติเลย (ยังขาด)");
  await say(button("ข้อความเก็บเงิน"));
  assert.match(txt(), /ยอดคงเหลือ 1,350 บาท/);
  assert.doesNotMatch(txt(), /2,250/);
  await say(approve);
  assert.match(w.timeline[0], /ทั้งที่ยังขาด: ลูกค้าค้าง 1,350/);
  w.jobs = [job({ status: "shipped" })];
  await say("ประชุมทีม");
  assert.equal(w.rows[0].status, "closed");
  await say("อนุมัติ 5"); assert.match(txt(), /ผ่านขั้นนี้ไปแล้ว/);
});

test("โหมดทดสอบ: ใช้งานที่กำลังผลิตเป็นตัวอย่าง ไม่บันทึกในงาน และล้างเมื่อเปิดจริง", async () => {
  const { w, say, txt, announce, button } = world("off", [job({ status: "producing" })]);
  await say("ระบบอนุมัติ ทดสอบ");
  await announce(); assert.equal(w.pushed.length, 0);
  await say("ประชุมทีม"); assert.match(txt(), /\[ทดลอง\]/);
  await say(button()); assert.match(txt(), /เป็นการทดลอง/);
  assert.equal(w.timeline.length, 0);
  await say("ระบบอนุมัติ เปิด");
  assert.equal(w.rows.length, 0);
  await say("ประชุมทีม"); assert.match(txt(), /ไม่มีเรื่องรออนุมัติ/);
});

test("การ์ดอยู่ในขีดจำกัดของ LINE แม้มีงานมาก", async () => {
  const many = Array.from({ length: 14 }, (_, i) => job({ id: `j${i}`, label: null, customer: "ก".repeat(80) , status: "ready_to_ship", deliveryMethod: null }));
  const { s } = world("on", many);
  const { messages } = await meeting(s, false);
  const flex = messages[1] as unknown as { altText: string; contents: { contents: unknown[] } };
  assert.ok(flex.contents.contents.length <= 12);
  assert.ok(Buffer.byteLength(JSON.stringify(flex.contents)) < 50_000);
  assert.ok(flex.altText.length <= 400);
  for (const [, l] of JSON.stringify(flex).matchAll(/"label":"([^"]+)"/g)) assert.ok(l.length <= 20, l);
});

test("คำสั่งถึงฝ่ายต่างๆ ไม่แย่งข้อความของบอทขาย", () => {
  for (const t of ["ฝ่ายบัญชี", "ฝ่ายบัญชี สรุปเดือนนี้", "ฝ่ายประสานงาน", "จ่าย ค่าส่ง 120 PSS-227", "จ่ายค่าส่ง 120", "คิดโพสต์ เสื้อวิ่ง", "ยกเลิก 7", "อนุมัติ 5-ab12cd"]) assert.ok(isOwnerText(t), t);
  for (const t of ["จ่ายแล้วครับ", "รับเงิน 5", "ส่งแบบ 5", "ตอบ 5 ครับ", "ต่อ 5", "คำสั่ง", "อนุมัติแบบ", "อนุมัติ", "ยกเลิก", "อนุมัติ 5 ตัว", "ฝ่ายไหนดูแล", "เริ่มใหม่"]) assert.ok(!isOwnerText(t), t);
});

test("อ่านรายจ่าย: จำนวน หมวด งาน และวันที่", () => {
  const now = new Date("2027-01-15T02:00:00Z");
  const ok = (t: string) => { const r = parseExpense(t, now); assert.ok(!("error" in r), t); return r; };
  const a = ok("ค่าส่ง 1,120.50 บาท pss-227");
  assert.deepEqual([a.jobCode, a.expense.amount, a.expense.category, a.expense.note], ["PSS-227", 1120.5, "shipping", "ค่าส่ง"]);
  assert.equal(ok("ค่าส่ง 90 PSS-168 เพิ่ม").jobCode, "PSS-168 เพิ่ม");
  assert.equal(ok("โรงงาน 9030 SP690114").expense.category, "factory");
  assert.equal(ok("ยิงแอด 500 เมื่อวาน").expense.paidAt.slice(0, 10), "2027-01-14");
  assert.equal(ok("กาแฟลูกค้า 80").expense.category, "other");
  for (const t of ["เสื้อ 5 ตัว 600", "120", "ค่าส่ง 0", "ค่าส่ง 99999999", "ค่าส่ง 1.234"]) assert.ok("error" in parseExpense(t, now), t);
});

test("รายจ่าย: ต้องกดก่อนบันทึก ลงครั้งเดียว และกันค่าโรงงานผิดยอด", async () => {
  const { line, expenses, txt } = world("on", [job({ status: "ready_to_ship" })]);
  await line("จ่าย ค่าส่ง 120 PSS-300", "x"); assert.match(txt(), /ยืนยันรายจ่าย[\s\S]*120 บาท[\s\S]*PSS-300/);
  assert.equal(expenses.size, 0);
  await line("จ่าย ค่าส่ง 120 PSS-300", "x"); assert.equal(txt(), "", "LINE ส่งซ้ำ");
  await line("อนุมัติ 5"); assert.match(txt(), /บันทึกรายจ่าย ค่าส่ง 120 บาท แล้ว/);
  await line("อนุมัติ 5"); assert.match(txt(), /อนุมัติไปแล้ว/);
  assert.equal(expenses.size, 1);
  await line("จ่าย ค่าส่ง 50"); await line("ยกเลิก 6"); await line("อนุมัติ 6");
  assert.match(txt(), /ยกเลิกไปแล้ว/); assert.equal(expenses.size, 1);
  await line("จ่าย ค่าส่ง 50 PSS-999"); assert.match(txt(), /ไม่พบงาน PSS-999/);
  await line("จ่าย โรงงาน 2000 PSS-300"); assert.match(txt(), /2,250 บาท ไม่ตรงกับ 2,000/);
  await line("จ่าย โรงงาน 2250 PSS-300"); await line("อนุมัติ 7"); assert.equal(expenses.size, 2);
  assert.equal(await line("ยกเลิก 99"), false);
});

test("การตลาด: ร่าง แก้ตามสั่ง อนุมัติแล้วได้ข้อความ และเตือนราคาที่ไม่ตรง", async () => {
  const { line, prompts, txt, setDraft } = world("on", []);
  await line("คิดโพสต์ เสื้อทีมฟุตบอล"); assert.match(txt(), /เสื้อทีมสวยๆ[\s\S]*ขออนุมัติโพสต์/);
  setDraft("ร่างใหม่ ตัวละ 99 บาท");
  await line("แก้ 5 สั้นลง"); assert.match(prompts[1], /เสื้อทีมสวยๆ[\s\S]*สั่งแก้: สั้นลง/); assert.match(txt(), /ตรวจราคา 99 บาท/);
  await line("ประชุมทีม"); assert.match(txt(), /รอคุณอนุมัติ 1 เรื่อง[\s\S]*ขออนุมัติโพสต์/);
  await line("อนุมัติ 5"); assert.match(txt(), /ระบบไม่โพสต์ให้เอง[^\n]*ส่งข่าว[^\n]*\n---\nร่างใหม่/);
  setDraft(""); await line("คิดโพสต์ อีกอัน"); assert.match(txt(), /ไม่สำเร็จ/);
  assert.deepEqual(postWarnings("ตัวละ 180 บาท แขนยาวเพิ่ม 50 บาท"), []);
  assert.equal(postWarnings("ลด 20% วันนี้").length, 1);
});

test("ส่งข่าว: เห็นข้อความและจำนวนคนก่อน ส่งครั้งเดียว และการ์ดเก่าส่งไม่ได้", async () => {
  const { line, oa, prompts, txt, button, setDraft } = world("on", []);
  await line("ส่งข่าว"); assert.match(txt(), /บอกเรื่องที่จะส่ง/);
  await line("ส่งข่าว เปิดรับงานกีฬาสี");
  assert.match(txt(), /^เสื้อทีมสวยๆ[\s\S]*ราว 72 คน[\s\S]*เหลือ 300 ข้อความ ส่งแล้วเหลือราว 228/);
  const old = button("ส่งให้ลูกค้า");
  setDraft("ข่าวใหม่"); await line("แก้ 5 ลด 10% ถึงสิ้นเดือน"); assert.match(prompts[1], /สั่งแก้: ลด 10%/);
  const now = button("ส่งให้ลูกค้า"); assert.notEqual(now, old);
  for (const t of [old, "อนุมัติ 5"]) { await line(t); assert.match(txt(), /ยังไม่ได้ส่ง[\s\S]*ข่าวใหม่/); }
  await line("ประชุมทีม"); assert.match(txt(), /มีข่าวรอส่ง 1 เรื่อง/);
  await line("ฝ่ายการตลาด"); assert.match(txt(), /ขออนุมัติส่งข่าว/);
  assert.deepEqual(oa.sent, []);
  await line(now); assert.deepEqual(oa.sent, ["t5:ข่าวใหม่"]); assert.match(txt(), /72 คนแล้ว/);
  await line(now); assert.equal(oa.sent.length, 1); assert.match(txt(), /ไปแล้ว/);
});

test("ส่งข่าว: ไม่ส่งเมื่อโควตาไม่พอ ดูจำนวนไม่ได้ ยกเลิก หรือทดลอง และบอกตามจริงเมื่อ LINE ล้ม", async () => {
  const { w, line, oa, txt, button } = world("on", []);
  await line("ส่งข่าว ก"); const go = button("ส่งให้ลูกค้า");
  oa.reach = { audience: 72, left: 121 }; await line(go); assert.match(txt(), /โควตาไม่พอ/);
  oa.reach = null; await line(go); assert.match(txt(), /ดูจำนวนเพื่อน/);
  oa.reach = { audience: 90, left: 300 }; await line(go); assert.match(txt(), /ยังไม่ได้ส่ง[\s\S]*ราว 90 คน/);
  assert.equal(oa.sent.length, 0);
  oa.result = "failed"; await line(go); assert.match(txt(), /ยังไม่ได้ส่งให้ใคร/);
  oa.result = "unknown"; await line(go); assert.match(txt(), /ไม่แน่ใจ/);
  await line(go); assert.equal(oa.sent.length, 2);
  await line("ส่งข่าว ข"); const b = button("ส่งให้ลูกค้า"); await line(button("ไม่ส่งแล้ว")); await line(b); assert.equal(oa.sent.length, 2);
  w.mode = "test"; await line("ส่งข่าว ค"); await line(button("ส่งให้ลูกค้า"));
  assert.match(txt(), /\[ทดลอง\][\s\S]*ไม่ได้ส่งให้ใคร/); assert.equal(oa.sent.length, 2);
  w.mode = "off"; await line("ส่งข่าว ง"); assert.match(txt(), /ปิดอยู่/);
});

test("LINE: นับเพื่อนและโควตา และส่งซ้ำด้วย key เดิมเท่านั้น", async () => {
  const [realFetch, realError, token] = [globalThis.fetch, console.error, process.env.LINE_CHANNEL_ACCESS_TOKEN];
  const calls: { url: string; key: string | null }[] = [];
  let replies: number[] = []; let ready = 2; let n = 0;
  console.error = () => {}; process.env.LINE_CHANNEL_ACCESS_TOKEN = "fake";
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, key: new Headers(init?.headers).get("X-Line-Retry-Key") });
    if (url.endsWith("/broadcast")) { const c = replies.shift()!; if (!c) throw new Error("timeout"); return new Response("{}", { status: c }); }
    if (url.endsWith("/quota")) return Response.json({ type: "limited", value: 300 });
    if (url.endsWith("/consumption")) return Response.json({ totalUsage: 40 });
    return Response.json(++n >= ready ? { status: "ready", followers: 80, blocks: 8 } : { status: "unready" });
  }) as typeof fetch;
  try {
    assert.deepEqual(await getLineReach(), { audience: 72, left: 260 });
    n = 0; ready = 9; assert.equal(await getLineReach(), null);
    for (const [codes, want] of [[[200], "sent"], [[400], "failed"], [[429], "failed"], [[500, 409], "sent"], [[0, 200], "sent"], [[0, 0], "unknown"], [[0, 400], "unknown"]] as [number[], Sent][]) {
      replies = [...codes]; calls.length = 0;
      assert.equal(await broadcastLine("x", "k1"), want); assert.equal(calls.length, codes.length); assert.ok(calls.every((c) => c.key === "k1"));
    }
  } finally {
    globalThis.fetch = realFetch; console.error = realError;
    if (token === undefined) delete process.env.LINE_CHANNEL_ACCESS_TOKEN; else process.env.LINE_CHANNEL_ACCESS_TOKEN = token;
  }
});

test("บัญชี: ตรวจก่อนปิดงาน และทุกฝ่ายเรียกดูได้", async () => {
  const { w, line, txt } = world("on", [job({ status: "shipped", paid: 2700, factoryPaid: true, expenses: [{ category: "shipping", amount: 100 }] })]);
  await line("ฝ่ายบัญชี สรุปเดือนนี้");
  assert.match(txt(), /เงินเข้า 5,000 บาท[\s\S]*ค่าขนส่ง 120[\s\S]*ขออนุมัติปิดงาน[\s\S]*350 บาท \(13%\)/);
  await line("อนุมัติ 5"); assert.match(txt(), /ปิดงานได้เลย/); assert.match(w.timeline[0], /ฝ่ายบัญชี/);
  for (const d of ["ขาย", "ประสานงาน", "จัดส่ง", "การตลาด"]) { assert.ok(await line(`ฝ่าย${d}`)); assert.match(txt(), /^ฝ่าย/); }
});

test("โหมดทดสอบและปิด: ไม่บันทึกรายจ่ายจริง", async () => {
  const { w, line, expenses, txt } = world("test", [job()]);
  await line("จ่าย ค่าส่ง 120"); await line("อนุมัติ 5");
  assert.match(txt(), /\[ทดลอง\]/); assert.equal(expenses.size, 0);
  w.mode = "off";
  assert.equal(await line("จ่าย ค่าส่ง 120"), false);
  await line("ฝ่ายบัญชี"); assert.match(txt(), /ปิดอยู่/);
});

test("migration 0046 รันซ้ำได้ และใช้เลขชุดเดียวกัน", async () => {
  const db = new PGlite();
  await db.exec(`create role authenticated; create function public.is_staff() returns boolean language sql as 'select true';
    create table public.quotations (id uuid primary key); create table public.jobs (id uuid primary key default gen_random_uuid());`);
  for (const f of ["0043_sales_chatbot", "0045_approvals", "0046_line_departments", "0046_line_departments", "0048_line_news", "0048_line_news"]) await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8"));
  await db.exec(`insert into public.jobs default values; insert into public.job_approvals (job_id, gate) select id, 'accounting' from public.jobs;
    insert into public.owner_tasks (kind, payload) values ('expense', '{}');`);
  await db.exec("insert into public.owner_tasks (kind, payload) values ('news', '{}')");
  await assert.rejects(db.exec("insert into public.owner_tasks (kind, payload) values ('x', '{}')"));
  assert.deepEqual((await db.query("select (select ref from public.job_approvals) a, (select min(ref) from public.owner_tasks) b")).rows, [{ a: 1, b: 2 }]);
});

test("migration 0045 รันซ้ำได้ เริ่มที่ปิด และไม่แก้โหมดบอทขาย", async () => {
  const db = new PGlite();
  await db.exec(`create role authenticated; create function public.is_staff() returns boolean language sql as 'select true';
    create table public.quotations (id uuid primary key); create table public.jobs (id uuid primary key default gen_random_uuid());`);
  await db.exec(readFileSync("supabase/migrations/0043_sales_chatbot.sql", "utf8"));
  await db.exec("update public.chat_bot_settings set mode = 'on'");
  const sql = readFileSync("supabase/migrations/0045_approvals.sql", "utf8");
  await db.exec(sql); await db.exec(sql);
  assert.deepEqual((await db.query("select mode, approvals_mode from public.chat_bot_settings")).rows, [{ mode: "on", approvals_mode: "off" }]);
  await db.exec("insert into public.jobs default values; insert into public.job_approvals (job_id, gate) select id, 'factory' from public.jobs");
  await assert.rejects(db.exec("insert into public.job_approvals (job_id, gate) select id, 'factory' from public.jobs"));
});

test("CEO ถามงาน: AI เห็นข้อมูลร้านและข้อความล่าสุดของระบบ ไม่เห็นที่อยู่ลูกค้า", async () => {
  const { ceo, txt } = world("on", [job({ dueDate: "2027-01-10", address: "บ้านเลขที่ 99" })]);
  const r = await ceo("PSS-300 ถึงไหนแล้ว", { reply: "**รอส่งโรงงาน** ครับ" });
  assert.match(r.seen, /PSS-300[^\n]*ทีมทดสอบ[^\n]*เลยกำหนดแล้ว[^\n]*jobs\/j1/);
  assert.match(r.seen, /- 5: ส่งผลิต PSS-300[\s\S]*#3 ทีมเสือ[\s\S]*สรุปเช้า/);
  assert.doesNotMatch(r.seen, /บ้านเลขที่ 99/);
  assert.equal(txt(), "รอส่งโรงงาน ครับ");
  assert.ok(r.buttons.includes("ประชุมทีม"));
});

test("CEO สั่งเรื่องที่มีผลจริง: ไม่ทำเอง ได้ปุ่มเฉพาะคำสั่งและเลขที่มีจริง", async () => {
  const { w, ceo, txt, line } = world("on", [job()]);
  const r = await ceo("อนุมัติ PSS-300 แล้วบอกทีมเสือว่าผ้าไม่ร้อน", {
    run: "อนุมัติ 5", offer: ["อนุมัติ 5", "ตอบ 3 ผ้าไม่ร้อนครับ", "อนุมัติ 99", "ตอบ 44 สวัสดี", "รับเงิน 5", "ตอบ 3", "ยกเลิก 5", "ลบทุกงาน"],
  });
  assert.deepEqual(r.buttons, ["อนุมัติ 5", "ตอบ 3 ผ้าไม่ร้อนครับ"]);
  assert.match(txt(), /ยังไม่ได้ทำ/);
  assert.equal(w.rows[0].status, "pending");
  assert.equal(w.timeline.length, 0);
  await line("ประชุมทีม"); await line(r.buttons[0]);
  assert.equal(w.rows[0].status, "approved");
});

test("CEO สั่งฝ่าย: ดูรายงานและร่างงานได้ทันที ตอบครั้งเดียว และไม่ส่งถึงลูกค้า", async () => {
  const { ceo, txt, oa, replies, expenses, w, s } = world("on", [job()]);
  await ceo("ให้บัญชีสรุปหน่อย", { reply: "ได้ครับ", run: "ฝ่ายบัญชี" });
  assert.match(txt(), /^ได้ครับ[\s\S]*ฝ่ายบัญชี[\s\S]*เงินเข้า 5,000/);
  await ceo("บอกลูกค้าเก่าว่าเปิดรับกีฬาสี", { run: "ส่งข่าว เปิดรับงานกีฬาสี" });
  await ceo("จดค่าส่ง 120", { run: "จ่าย ค่าส่ง 120" });
  assert.equal((await s.tasks(false)).length, 2);
  assert.equal(oa.sent.length + expenses.size, 0);
  assert.equal(replies.length, 3);
  w.mode = "off";
  await ceo("จดค่าส่ง 50", { run: "จ่าย ค่าส่ง 50" });
  assert.match(txt(), /ระบบอนุมัติปิดอยู่/);
});

test("CEO: AI ล่มหรือตอบผิดรูปแบบ บอกว่ายังไม่ได้ทำ และยังมีปุ่มดูแต่ละฝ่าย", async () => {
  const { ceo, txt } = world("test", [job()]);
  const r = await ceo("งานไหนด่วน", new Error("ai down"));
  assert.match(txt(), /ยังไม่ได้ทำอะไร/);
  assert.ok(r.buttons.includes("ฝ่ายบัญชี"));
});

test("เปลี่ยนสถานะจาก LINE: เห็นการ์ดก่อน กดแล้วเปลี่ยนครั้งเดียว และปุ่มเก่าใช้ไม่ได้", async () => {
  const { w, line, txt, button, info, changed } = world("test", [job({ status: "ready_to_ship", paid: 1350 })]);
  info.customerLine = true;
  await line("สถานะ PSS-300 ส่งแล้ว");
  assert.match(txt(), /พร้อมส่ง → ส่งแล้ว[\s\S]*ลูกค้าค้าง 1,350[\s\S]*ลูกค้าจะได้ข้อความ/);
  assert.equal(w.jobs[0].status, "ready_to_ship");
  const b = button("เปลี่ยนเลย (ยังขาด)");
  await line(b);
  assert.equal(w.jobs[0].status, "shipped");
  await line(b); // กดซ้ำ
  assert.deepEqual(changed, ["j1:shipped"]);
  assert.match(txt(), /อยู่แล้ว/);
  w.jobs[0].status = "qc";
  await line(b);
  assert.equal(w.jobs[0].status, "qc", "การ์ดเก่าหลังสถานะเปลี่ยน ต้องยืนยันใหม่");
  assert.match(txt(), /เปลี่ยนไปจากที่เห็น/);
});

test("เปลี่ยนสถานะ: ล็อกตัวอย่างเหมือนในเว็บ หลายงานพร้อมกัน และไม่แย่งประโยคทั่วไป", async () => {
  const { w, line, txt, info } = world("off", [job(), job({ id: "j2", code: "SP700002", label: "PSS-301" })]);
  await line("เปลี่ยนสถานะ SP700001, SP700002 เป็น QC");
  assert.equal((txt().match(/"ยืนยัน"/g) ?? []).length, 2);
  info.sampleApproved = false;
  await line("สถานะ PSS-300 ผลิต");
  assert.match(txt(), /อนุมัติตัวอย่าง/);
  await line("สถานะ PSS-999 ผลิต"); assert.match(txt(), /ไม่พบงาน PSS-999/);
  assert.ok(w.jobs.every((j) => j.status === "sent_to_factory"));
  for (const t of ["สถานะ PSS-300", "สถานะงานเป็นไงบ้าง", "สถานะ PSS-300 ยกเลิก"]) assert.ok(!isOwnerText(t), t);
});

test("ข้อความโรงงาน: ให้ส่งต่อเอง ไม่มีราคา และถามเรื่องอื่นได้", async () => {
  const { line, txt } = world("off", [job()]);
  await line("ข้อความโรงงาน PSS-300");
  assert.match(txt(), /ส่งต่อ[\s\S]*สั่งผลิต PSS-300[\s\S]*factory\/tok/);
  await line("ข้อความโรงงาน pss300 เสร็จวันไหนครับ");
  assert.match(txt(), /งาน PSS-300[^\n]*\nเสร็จวันไหนครับ/);
  assert.doesNotMatch(txt(), /บาท|ทีมทดสอบ/);
});

test("CEO พูดให้เปลี่ยนสถานะ: ได้การ์ด แต่ AI กดยืนยันแทนไม่ได้", async () => {
  const { w, ceo, line, txt, button, changed } = world("on", [job()]);
  await ceo("300 เข้าผลิตแล้ว", { run: "สถานะ SP700001 ผลิต" });
  assert.match(txt(), /ส่งโรงงาน → ผลิต/);
  await ceo("เอาเลย", { run: button("ยืนยัน"), offer: [button("ยืนยัน")] }).catch(() => {});
  assert.equal(w.jobs[0].status, "sent_to_factory"); assert.equal(changed.length, 0);
  await line("สถานะ SP700001 ผลิต"); await line(button("ยืนยัน"));
  assert.equal(w.jobs[0].status, "producing");
});

test("ขอคลิปได้บทถ่าย ขอโพสต์ได้แคปชัน และกฎราคาเหมือนกัน", async () => {
  const { line, systems } = world("on", []);
  await line("คิดโพสต์ เสื้อทีม"); await line("คิดโพสต์ คลิปสั้น เสื้อทีม"); await line("แก้ 6 ขอสั้นลง");
  assert.doesNotMatch(systems[0], /ช็อต/);
  assert.match(systems[1], /ช็อต/); assert.match(systems[2], /ช็อต/);
  for (const x of systems) assert.match(x, /ห้ามแต่งรีวิว[\s\S]*ราคาต่อตัว/);
});
