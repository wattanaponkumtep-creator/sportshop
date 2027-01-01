import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { announceReady, isApprovalText, meeting, ownerCommand, type JobFacts, type Message, type Mode, type Row, type Store } from "../lib/approvals/core";

const job = (p: Partial<JobFacts> = {}): JobFacts => ({
  id: "j1", code: "SP700001", label: "PSS-300", customer: "ทีมทดสอบ", status: "sent_to_factory",
  quantity: 15, dueDate: "2027-01-20", net: 2700, paid: 1350, cost: 2250, factoryPaid: false, shippingFee: 0,
  deliveryMethod: "J&T Express", address: "สัตหีบ", sheetUrl: null,
  roster: { rows: 15, qty: 15, noSize: 0, sig: "a" }, approvedMockupId: "m1", receivedChecked: true,
  options: ["ปกทอ"], lines: ["เสื้อ คอกลม 15 ตัว"], portalToken: "tok", ...p,
});

function world(mode: Mode, jobs: JobFacts[]) {
  let rows: (Row & { test: boolean })[] = [];
  let n = 4;
  const w = { mode, jobs, timeline: [] as string[], out: [] as Message[], pushed: [] as Message[], get rows() { return rows; } };
  const s: Store = {
    mode: async () => w.mode,
    setMode: async (m) => { rows = rows.filter((r) => !r.test); w.mode = m; },
    jobs: async (st) => w.jobs.filter((j) => st.includes(j.status)),
    briefs: async () => w.jobs.filter((j) => j.status !== "cancelled"),
    sales: async () => ({ waitingReply: 1, designing: 0, slips: 0 }),
    rows: async (t) => rows.filter((r) => r.test === t).map((r) => ({ ...r })),
    create: async (jobId, gate, test) => { rows.push({ id: `a${++n}`, ref: n, jobId, gate, test, status: "pending", shownKey: null, shownComplete: false, coreKey: null, reason: null }); },
    update: async (id, from, p) => { const r = rows.find((x) => x.id === id); if (!r || r.status !== from) return false; Object.assign(r, p); return true; },
    timeline: async (_j, t) => { w.timeline.push(t); },
    now: () => new Date("2027-01-15T02:00:00Z"), siteUrl: "https://x",
  };
  const say = async (t: string) => { w.out = []; return ownerCommand(t, s, async (m) => { w.out.push(...m); }); };
  const announce = () => announceReady(s, "j1", async (m) => { w.pushed.push(...m); return true; });
  const txt = () => w.out.map((m) => (m.type === "text" ? m.text : JSON.stringify(m.contents))).join("\n---\n");
  const button = (label = "อนุมัติ") => txt().match(new RegExp(`"label":"${label.replace(/[()]/g, "\\$&")}","type":"message","text":"([^"]+)"`))?.[1] ?? assert.fail(`ไม่มีปุ่ม ${label}`);
  return { w, s, say, announce, txt, button };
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
