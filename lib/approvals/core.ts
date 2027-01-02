// คิวอนุมัติของ CEO: ตรวจงานแต่ละจุด ทำการ์ดให้กดใน LINE และรับคำตอบ
// ไม่ผูกกับฐานข้อมูลหรือ LINE โดยตรง เพื่อให้ทดสอบได้โดยไม่แตะระบบจริง
import { createHash } from "node:crypto";
import { EXPENSE_CATEGORY_LABEL } from "@/lib/constants";

export type Mode = "off" | "test" | "on";
export type Gate = "factory" | "shipping" | "accounting";
export type Row = {
  id: string; ref: number; jobId: string; gate: Gate;
  status: "pending" | "approved" | "sent_back" | "closed";
  shownKey: string | null; shownComplete: boolean; coreKey: string | null; reason: string | null;
};
export type JobFacts = {
  id: string; code: string; label: string | null; customer: string; status: string;
  quantity: number; dueDate: string | null; net: number; paid: number;
  cost: number; factoryPaid: boolean; shippingFee: number;
  deliveryMethod: string | null; address: string | null; sheetUrl: string | null;
  /** sig เปลี่ยนเมื่อชื่อ เบอร์ หรือไซส์เปลี่ยน */
  roster: { rows: number; qty: number; noSize: number; sig: string };
  approvedMockupId: string | null; receivedChecked: boolean;
  options: string[]; lines: string[]; portalToken: string | null;
  /** รายจ่ายของงานนี้ ไม่รวมค่าโรงงาน */
  expenses: { category: string; amount: number }[];
};
export type Expense = { category: string; amount: number; paidAt: string; note: string; jobId: string | null; jobName: string | null };
export type Post = { topic: string; text: string; warnings: string[] };
/** จำนวนเพื่อนที่รับได้ และโควตาข้อความที่เหลือเดือนนี้ (null = ไม่จำกัด) */
export type Reach = { audience: number; left: number | null };
export type News = Post & { reach: Reach | null };
/** เรื่องที่ไม่ได้มาจากสถานะงาน: รายจ่ายรอยืนยัน โพสต์รอตรวจ และข่าวรอส่ง */
export type Task = { id: string; ref: number; status: "pending" | "approved" | "cancelled" } &
  ({ kind: "expense"; payload: Expense } | { kind: "post"; payload: Post } | { kind: "news"; payload: News });
export type JobRef = { id: string; code: string; label: string | null; status: string; cost: number; factoryPaid: boolean };
export type MonthMoney = { income: number; spent: { category: string; amount: number }[] };
/** งานทุกงานแบบย่อ ใช้สรุปประชุม */
export type JobBrief = Pick<JobFacts, "code" | "label" | "status" | "quantity" | "dueDate" | "net" | "paid" | "cost" | "factoryPaid">;
export type SalesSummary = { waitingReply: number; designing: number; slips: number; questions: string[]; designs: string[];
  /** ลูกค้าจริงในแชทล่าสุด ขึ้นต้นด้วย #เลขลูกค้า */
  chats: string[] };

export type Flex = { type: "flex"; altText: string; contents: Record<string, unknown> };
export type QuickReply = { items: { type: "action"; action: { type: "message"; label: string; text: string } }[] };
export type Message = { type: "text"; text: string; quickReply?: QuickReply } | Flex;

export interface Store {
  mode(): Promise<Mode>;
  /** เปลี่ยนโหมด และล้างแถวทดลองทิ้ง */
  setMode(mode: Mode): Promise<void>;
  jobs(statuses: string[]): Promise<JobFacts[]>;
  briefs(): Promise<JobBrief[]>;
  sales(): Promise<SalesSummary>;
  rows(test: boolean): Promise<Row[]>;
  create(jobId: string, gate: Gate, test: boolean): Promise<void>;
  /** แก้เมื่อสถานะยังเป็น from เท่านั้น คืน false ถ้าเปลี่ยนไปแล้ว */
  update(id: string, from: Row["status"], patch: Partial<Omit<Row, "id" | "ref" | "jobId" | "gate">>): Promise<boolean>;
  timeline(jobId: string, text: string): Promise<void>;
  /** เฉพาะที่ยังรอ */
  tasks(test: boolean): Promise<Task[]>;
  task(ref: number, test: boolean): Promise<Task | null>;
  /** คืน null ถ้าข้อความ LINE นี้สร้างไปแล้ว */
  addTask(t: Pick<Task, "kind" | "payload">, test: boolean, sourceId: string): Promise<Task | null>;
  /** แก้ได้เฉพาะเรื่องที่ยังรอ */
  saveTask(id: string, patch: { status?: Task["status"]; payload?: Post | News }): Promise<boolean>;
  /** คืนเรื่องที่อนุมัติแล้วแต่ทำต่อไม่สำเร็จ ให้กลับมารอ */
  reopenTask(id: string): Promise<void>;
  /** บันทึกรายจ่ายจริง เรียกซ้ำได้ ไม่ลงซ้ำ */
  recordExpense(id: string, e: Expense): Promise<"ok" | "already_paid">;
  findJobs(code: string): Promise<JobRef[]>;
  monthMoney(): Promise<MonthMoney>;
  /** ตัวอย่างอนุมัติแล้วหรือยัง และลูกค้าผูก LINE ไว้ไหม */
  statusInfo(jobId: string): Promise<{ sampleApproved: boolean; customerLine: boolean }>;
  /** เปลี่ยนสถานะงานจริงเมื่อสถานะยังเป็น from คืน false ถ้าเปลี่ยนไปแล้ว */
  setStatus(jobId: string, from: string, to: string): Promise<boolean>;
  now(): Date;
  siteUrl: string;
}

const GATE_NAME: Record<Gate, string> = { factory: "ฝ่ายประสานโรงงาน", shipping: "ฝ่ายจัดส่ง", accounting: "ฝ่ายบัญชี" };
const GATE_ASK: Record<Gate, string> = { factory: "ขออนุมัติส่งผลิต", shipping: "ขออนุมัติส่งของ", accounting: "ขออนุมัติปิดงาน" };
const MAX_CARDS = 10;

export const baht = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const text = (t: string): Message => ({ type: "text", text: t.slice(0, 4900) });
export const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 6);
export const jobName = (j: { code: string; label: string | null }) => (j.label ? `${j.label} (${j.code})` : `${j.code} (ยังไม่ใส่ชื่อ)`);
export const remaining = (j: { net: number; paid: number }) => Math.max(0, j.net - j.paid);
const isPickup = (j: JobFacts) => /รับเอง/.test(j.deliveryMethod ?? "");
export const bangkokDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const thaiDate = (iso: string) => new Date(`${iso}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" });

export function gateOf(j: JobFacts, test: boolean): Gate | null {
  if (j.status === "sent_to_factory") return "factory";
  if (j.status === "ready_to_ship") return "shipping";
  if (j.status === "shipped") return "accounting";
  // โหมดทดสอบใช้งานที่กำลังผลิตเป็นตัวอย่างด้วย เพราะอาจไม่มีงานรอส่งโรงงานให้ลอง
  return test && j.status === "producing" ? "factory" : null;
}

type Level = "ok" | "warn" | "missing";
export type Check = { level: Level; text: string };

export function checksFor(gate: Gate, j: JobFacts): Check[] {
  const out: Check[] = [];
  const add = (level: Level, t: string) => out.push({ level, text: t });
  if (gate === "factory") {
    if (!j.label) add("missing", "ยังไม่ใส่ชื่อไฟล์งาน");
    if (j.quantity >= 5) add("ok", `จำนวน ${j.quantity} ตัว`);
    else add("missing", `จำนวน ${j.quantity} ตัว ขั้นต่ำคือ 5 ตัว`);
    if (j.approvedMockupId) add("ok", "ลูกค้าอนุมัติแบบแล้ว");
    else add("missing", "ยังไม่มีบันทึกว่าลูกค้าอนุมัติแบบ");
    if (j.net <= 0) add("missing", "ยังไม่ใส่ราคาขาย");
    else if (j.paid * 2 >= j.net) add("ok", `มัดจำแล้ว ${baht(j.paid)} จาก ${baht(j.net)} บาท`);
    else add("missing", `มัดจำไม่ถึง 50% ได้ ${baht(j.paid)} จาก ${baht(j.net)} บาท`);
    if (j.roster.rows) {
      if (j.roster.noSize) add("missing", `รายชื่อไม่มีไซส์ ${j.roster.noSize} รายการ`);
      if (j.roster.qty !== j.quantity) add("missing", `รายชื่อรวม ${j.roster.qty} ตัว แต่สั่ง ${j.quantity} ตัว`);
      if (!j.roster.noSize && j.roster.qty === j.quantity) add("ok", "รายชื่อและไซส์ครบ");
    } else if (j.sheetUrl) add("warn", "รายชื่ออยู่ในชีต ระบบตรวจไซส์ให้ไม่ได้ เปิดดูก่อน");
    else add("missing", "ยังไม่มีรายชื่อและไซส์");
    if (j.dueDate) add("ok", `กำหนดส่ง ${thaiDate(j.dueDate)}`);
    else add("missing", "ยังไม่ใส่กำหนดส่ง");
  } else if (gate === "accounting") {
    const due = remaining(j);
    if (j.net <= 0) add("missing", "ยังไม่ใส่ราคาขาย");
    else if (due > 0) add("missing", `ลูกค้าค้าง ${baht(due)} บาท`);
    else add("ok", `รับเงินครบ ${baht(j.net)} บาท`);
    if (j.cost <= 0) add("missing", "ยังไม่ใส่ต้นทุนโรงงาน");
    else if (!j.factoryPaid) add("missing", `ยังไม่บันทึกว่าจ่ายโรงงาน ${baht(j.cost)} บาท`);
    else add("ok", `จ่ายโรงงานแล้ว ${baht(j.cost)} บาท`);
    if (!isPickup(j) && !j.expenses.some((e) => e.category === "shipping")) add("warn", `ยังไม่จดค่าส่ง พิมพ์ จ่าย ค่าส่ง 120 ${j.code}`);
    if (j.net > 0 && j.cost > 0) {
      const profit = j.net - j.cost - j.expenses.reduce((n, e) => n + e.amount, 0);
      add(profit > 0 ? "ok" : "warn", `กำไรจากที่จดไว้ ${baht(profit)} บาท (${Math.round((profit / j.net) * 100)}%)`);
    }
  } else {
    const due = remaining(j);
    if (j.net <= 0) add("missing", "ยังไม่ใส่ราคาขาย");
    else if (due > 0) add("missing", `ลูกค้าค้าง ${baht(due)} บาท`);
    else add("ok", "ลูกค้าจ่ายครบแล้ว");
    if (!j.deliveryMethod) add("missing", "ยังไม่เลือกวิธีส่ง");
    else if (isPickup(j)) add("ok", "ลูกค้ามารับเอง");
    else {
      add("ok", `ส่งทาง ${j.deliveryMethod}`);
      if (j.address) add("ok", "มีที่อยู่แล้ว");
      else add("missing", "ยังไม่มีที่อยู่จัดส่ง");
      if (!j.shippingFee) add("warn", "ยังไม่ได้คิดค่าส่งกับลูกค้า");
    }
    if (!j.receivedChecked) add("warn", "ยังไม่ได้กดตรวจนับของจากโรงงาน");
    if (!j.factoryPaid && j.cost > 0) add("warn", `ยังไม่บันทึกว่าจ่ายโรงงาน ${baht(j.cost)} บาท`);
  }
  return out;
}

const coreKey = (gate: Gate, j: JobFacts) => hash(gate === "factory"
  ? [j.quantity, j.roster, j.approvedMockupId, j.sheetUrl, j.options, j.lines]
  : gate === "shipping" ? [j.quantity, j.address, j.deliveryMethod] : [j.net, j.paid, j.cost, j.factoryPaid, j.expenses]);

type Item = { row: Row; job: JobFacts; checks: Check[]; key: string; core: string; complete: boolean };

function toItem(row: Row, job: JobFacts): Item {
  const checks = checksFor(row.gate, job);
  const core = coreKey(row.gate, job);
  return { row, job, checks, core, key: hash([core, checks]), complete: !checks.some((c) => c.level === "missing") };
}

/** ปรับคิวให้ตรงกับสถานะงานล่าสุด แล้วคืนทุกเรื่องที่ยังอยู่ในจุดตรวจ */
export async function sync(s: Store, test: boolean): Promise<Item[]> {
  const jobs = await s.jobs(["sent_to_factory", "ready_to_ship", "shipped", ...(test ? ["producing"] : [])]);
  const gates = new Map(jobs.map((j) => [j.id, { job: j, gate: gateOf(j, test) }]));
  let rows = await s.rows(test);
  const missing = jobs.filter((j) => !rows.some((r) => r.jobId === j.id && r.gate === gateOf(j, test)));
  if (missing.length) {
    for (const j of missing) await s.create(j.id, gateOf(j, test)!, test);
    rows = await s.rows(test);
  }
  const items: Item[] = [];
  for (const row of rows) {
    const at = gates.get(row.jobId);
    if (!at || at.gate !== row.gate) {
      // งานออกจากจุดตรวจแล้ว เช่น เจ้าของเปลี่ยนสถานะเองในเว็บ ถ้ากลับมาใหม่จะขออนุมัติอีกครั้ง
      if (row.status !== "closed") await s.update(row.id, row.status, { status: "closed" });
      continue;
    }
    let item = toItem(row, at.job);
    const reopen =
      row.status === "closed" ||
      (row.status === "sent_back" && row.shownKey !== item.key) ||
      (row.status === "approved" && row.coreKey !== item.core);
    if (reopen) {
      const patch = { status: "pending" as const, shownKey: null, shownComplete: false, coreKey: null, reason: null };
      if (!(await s.update(row.id, row.status, patch))) continue;
      item = { ...item, row: { ...row, ...patch } };
    }
    items.push(item);
  }
  return items.sort((a, b) => Number(b.complete) - Number(a.complete) || (a.job.dueDate ?? "9").localeCompare(b.job.dueDate ?? "9"));
}

const ICON: Record<Level, string> = { ok: "✅", warn: "⚠️", missing: "❌" };

function bubble(i: Item, test: boolean, siteUrl: string): Record<string, unknown> {
  const { row, job } = i;
  const line = (t: string, extra = {}) => ({ type: "text", text: t, wrap: true, size: "sm", ...extra });
  const button = (label: string, action: Record<string, unknown>, style = "secondary") =>
    ({ type: "button", height: "sm", style, action: { label, ...action } });
  const owes = row.gate !== "factory" && remaining(job) > 0;
  return {
    type: "bubble",
    body: {
      type: "box", layout: "vertical", spacing: "sm",
      contents: [
        line(`${test ? "[ทดลอง] " : ""}${GATE_NAME[row.gate]} งานอนุมัติ ${row.ref}`, { size: "xs", color: "#888888" }),
        line(GATE_ASK[row.gate], { weight: "bold", size: "lg" }),
        line(jobName(job), { weight: "bold" }),
        line(job.customer, { color: "#666666" }),
        { type: "separator" },
        ...[...i.checks].sort((a, b) => rank(a) - rank(b)).map((c) => line(`${ICON[c.level]} ${c.text}`)),
      ],
    },
    footer: {
      type: "box", layout: "vertical", spacing: "sm",
      contents: [
        button(i.complete ? "อนุมัติ" : "อนุมัติเลย (ยังขาด)", { type: "message", text: `อนุมัติ ${row.ref}-${i.key}` }, i.complete ? "primary" : "secondary"),
        button("ส่งกลับแก้", { type: "postback", data: "fix", inputOption: "openKeyboard", fillInText: `แก้ ${row.ref} ` }),
        ...(owes ? [button("ข้อความเก็บเงิน", { type: "message", text: `ทวง ${row.ref}` })] : []),
        ...(siteUrl ? [button("เปิดงาน", { type: "uri", uri: `${siteUrl}/jobs/${job.id}` })] : []),
        line(`ส่งกลับแก้ พิมพ์: แก้ ${row.ref} เหตุผล`, { size: "xxs", color: "#888888" }),
      ],
    },
  };
}
/** ผูกปุ่มส่งกับข้อความที่เจ้าของเห็น กันการ์ดเก่าส่งข้อความที่แก้ไปแล้ว */
export const newsKey = (n: News) => hash(n.text);
/** การ์ดของรายจ่าย โพสต์ หรือข่าว */
export function taskBubble(t: Task, test: boolean): Record<string, unknown> {
  const line = (x: string, extra = {}) => ({ type: "text", text: x, wrap: true, size: "sm", ...extra });
  const button = (label: string, action: Record<string, unknown>, style = "secondary") =>
    ({ type: "button", height: "sm", style, action: { label, ...action } });
  const [dept, ask, rows, yes] = t.kind === "expense"
    ? ["ฝ่ายบัญชี", "ยืนยันรายจ่าย", [
        line(`${baht(t.payload.amount)} บาท`, { weight: "bold", size: "xl" }),
        line(`หมวด ${EXPENSE_CATEGORY_LABEL[t.payload.category]}`),
        line(t.payload.note),
        line(t.payload.jobName ? `งาน ${t.payload.jobName}` : "ไม่ผูกกับงาน", { color: "#666666" }),
        line(`จ่ายวันที่ ${thaiDate(bangkokDate(new Date(t.payload.paidAt)))}`, { color: "#666666" }),
      ], "บันทึก"] as const
    : t.kind === "news" ? ["ฝ่ายการตลาด", "ขออนุมัติส่งข่าวใน LINE", [
        line(t.payload.reach ? `ส่งถึงเพื่อนใน LINE ราว ${baht(t.payload.reach.audience)} คน` : "❌ ดูจำนวนคนรับไม่ได้ในตอนนี้", { weight: "bold" }),
        ...(t.payload.reach ? [line(t.payload.reach.left === null ? "โควตาข้อความไม่จำกัด" : `โควตาเดือนนี้เหลือ ${baht(t.payload.reach.left)} ข้อความ ส่งแล้วเหลือราว ${baht(t.payload.reach.left - t.payload.reach.audience)}`, { color: "#666666" })] : []),
        line(t.payload.text.slice(0, 300), { color: "#666666", maxLines: 6 }),
        ...t.payload.warnings.map((w) => line(`⚠️ ${w}`)),
        line("กดแล้วส่งทันที เรียกคืนไม่ได้", { size: "xs", color: "#888888" }),
      ], "ส่งให้ลูกค้า"] as const
    : ["ฝ่ายการตลาด", "ขออนุมัติโพสต์", [
        line(t.payload.topic.slice(0, 200), { weight: "bold" }),
        line(t.payload.text.slice(0, 300), { color: "#666666", maxLines: 6 }),
        ...t.payload.warnings.map((w) => line(`⚠️ ${w}`)),
      ], "อนุมัติ"] as const;
  return {
    type: "bubble",
    body: {
      type: "box", layout: "vertical", spacing: "sm",
      contents: [
        line(`${test ? "[ทดลอง] " : ""}${dept} งานอนุมัติ ${t.ref}`, { size: "xs", color: "#888888" }),
        line(ask, { weight: "bold", size: "lg" }), { type: "separator" }, ...rows,
      ],
    },
    footer: {
      type: "box", layout: "vertical", spacing: "sm",
      contents: [
        button(yes, { type: "message", text: `อนุมัติ ${t.ref}${t.kind === "news" ? `-${newsKey(t.payload)}` : ""}` }, "primary"),
        t.kind === "expense"
          ? button("ยกเลิก", { type: "message", text: `ยกเลิก ${t.ref}` })
          : button("ส่งกลับแก้", { type: "postback", data: "fix", inputOption: "openKeyboard", fillInText: `แก้ ${t.ref} ` }),
        ...(t.kind === "news" ? [button("ไม่ส่งแล้ว", { type: "message", text: `ยกเลิก ${t.ref}` })] : []),
        ...(t.kind !== "expense" ? [line(`ส่งกลับแก้ พิมพ์: แก้ ${t.ref} เหตุผล`, { size: "xxs", color: "#888888" })] : []),
      ],
    },
  };
}
const rank = (c: Check) => ({ missing: 0, warn: 1, ok: 2 })[c.level];

export function cards(items: Item[], test: boolean, siteUrl: string, tasks: Task[] = []): Flex {
  const bubbles = [...items.map((i) => bubble(i, test, siteUrl)), ...tasks.map((t) => taskBubble(t, test))].slice(0, MAX_CARDS);
  const names = [...items.map((i) => i.job.label ?? i.job.code), ...tasks.map((t) => (t.kind === "expense" ? `รายจ่าย ${baht(t.payload.amount)}` : t.kind === "news" ? "ข่าวถึงลูกค้า" : "โพสต์"))];
  return {
    type: "flex",
    altText: `รออนุมัติ ${names.length} เรื่อง: ${names.join(", ")}`.slice(0, 390),
    contents: bubbles.length === 1 ? bubbles[0] : { type: "carousel", contents: bubbles },
  };
}

export async function markShown(s: Store, items: Item[]) {
  for (const i of items.slice(0, MAX_CARDS)) {
    await s.update(i.row.id, "pending", { shownKey: i.key, shownComplete: i.complete });
  }
}

export const names = (js: { label: string | null; code: string }[], max = 3) =>
  js.slice(0, max).map(jobName).join(", ") + (js.length > max ? ` และอีก ${js.length - max} งาน` : "");

/** ข้อความประชุมทีม เรียก shown() หลังส่งสำเร็จเท่านั้น */
export async function meeting(s: Store, test: boolean): Promise<{ messages: Message[]; shown: () => Promise<void> }> {
  const items = await sync(s, test);
  const [briefs, sales, tasks] = [await s.briefs(), await s.sales(), await s.tasks(test)];
  const pending = items.filter((i) => i.row.status === "pending");
  const posts = tasks.filter((t) => t.kind === "post").length;
  const news = tasks.filter((t) => t.kind === "news").length;
  const total = pending.length + tasks.length;
  const back = items.filter((i) => i.row.status === "sent_back");
  const active = briefs.filter((b) => !["completed", "cancelled", "shipped"].includes(b.status));
  const today = bangkokDate(s.now());
  const soon = bangkokDate(new Date(s.now().getTime() + 3 * 86_400_000));
  const late = active.filter((b) => b.dueDate && b.dueDate < today);
  const near = active.filter((b) => b.dueDate && b.dueDate >= today && b.dueDate <= soon);
  const making = active.filter((b) => ["producing", "qc"].includes(b.status));
  const waiting = active.filter((b) => b.status === "awaiting_approval");
  const owe = briefs.filter((b) => ["ready_to_ship", "shipped", "completed"].includes(b.status) && remaining(b) > 0);
  const payFactory = briefs.filter((b) => ["qc", "ready_to_ship", "shipped", "completed"].includes(b.status) && !b.factoryPaid && b.cost > 0);
  const sum = (ns: number[]) => baht(ns.reduce((a, n) => a + n, 0));

  const salesBits = [
    sales.waitingReply && `รอคุณตอบ ${sales.waitingReply} คน`,
    sales.designing && `รอคุณออกแบบ ${sales.designing} คน (${sales.designs.slice(0, 5).join(", ")})`,
    sales.slips && `ส่งสลิปแล้ว รอเช็กเงิน ${sales.slips} คน`,
  ].filter(Boolean);
  const body = [
    `${test ? "[ทดลอง] " : ""}ประชุมทีม ${s.now().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Bangkok" })}`,
    "",
    `ฝ่ายขาย: ${salesBits.length ? salesBits.join(" / ") : "ไม่มีแชทบอทค้าง"}`,
    `ฝ่ายประสานโรงงาน: กำลังผลิตหรือตรวจ ${making.length} งาน${waiting.length ? ` / รอลูกค้าอนุมัติแบบ ${names(waiting)}` : ""}`,
    `ฝ่ายจัดส่ง: ${[
      late.length && `เลยกำหนด ${names(late)}`,
      near.length && `ครบกำหนดใน 3 วัน ${names(near)}`,
    ].filter(Boolean).join(" / ") || "ไม่มีงานเลยกำหนดหรือใกล้กำหนด"}`,
    `ฝ่ายบัญชี: งานที่ผลิตเสร็จแล้ว ลูกค้าค้าง ${sum(owe.map(remaining))} บาท (${owe.length} งาน) / ค้างจ่ายโรงงาน ${sum(payFactory.map((b) => b.cost))} บาท (${payFactory.length} งาน)`,
    `ฝ่ายการตลาด: ${[posts && `มีโพสต์รอตรวจ ${posts} โพสต์`, news && `มีข่าวรอส่ง ${news} เรื่อง`].filter(Boolean).join(" / ") || "ไม่มีโพสต์รอตรวจ พิมพ์ คิดโพสต์ หรือ ส่งข่าว ตามด้วยหัวข้อ"}`,
    "",
    back.length ? `ส่งกลับแก้ไว้: ${back.map((i) => `${jobName(i.job)} ${i.row.reason ?? ""}`.trim()).join(", ")}` : null,
    total
      ? `รอคุณอนุมัติ ${total} เรื่อง${total > MAX_CARDS ? ` แสดง ${MAX_CARDS} เรื่องแรก` : ""} ปัดดูด้านล่าง`
      : "ไม่มีเรื่องรออนุมัติ",
    late.length ? "ถ้างานที่เลยกำหนดส่งไปแล้ว ให้อัปเดตสถานะใน SportShop" : null,
  ].filter((l) => l !== null).join("\n");
  return {
    messages: [text(body), ...(total ? [cards(pending, test, s.siteUrl, tasks)] : [])],
    shown: () => markShown(s, pending),
  };
}

/** เรียกหลังข้อมูลงานเปลี่ยน แจ้งทันทีเฉพาะเรื่องที่ครบพร้อมอนุมัติ ที่ยังขาดจะอยู่ในประชุมเช้า */
export async function announceReady(s: Store, jobId: string, push: (m: Message[]) => Promise<boolean>): Promise<void> {
  if ((await s.mode()) !== "on") return;
  const ready = (await sync(s, false)).filter((i) => i.job.id === jobId && i.row.status === "pending" && i.complete && !i.row.shownComplete);
  if (ready.length && (await push([cards(ready, false, s.siteUrl)]))) await markShown(s, ready);
}

export function factoryText(j: JobFacts, siteUrl: string): string {
  return [
    `สั่งผลิต ${jobName(j)}`,
    `จำนวนรวม ${j.quantity} ตัว`,
    ...j.lines.map((l) => `• ${l}`),
    j.options.length ? `ตัวเลือก: ${j.options.join(", ")}` : null,
    j.dueDate && `ต้องการของภายใน ${thaiDate(j.dueDate)}`,
    j.deliveryMethod && `ส่งทาง: ${j.deliveryMethod}`,
    j.sheetUrl && `รายชื่อ: ${j.sheetUrl}`,
    j.portalToken && siteUrl && `ใบงานและแบบ: ${siteUrl}/factory/${j.portalToken}`,
    "รบกวนตรวจจำนวนกับไซส์ แล้วยืนยันกลับด้วยครับ",
  ].filter(Boolean).join("\n");
}

export function customerText(j: JobFacts): string {
  const due = remaining(j);
  if (j.status === "shipped") return `งาน ${j.label ?? j.code} ยังมียอดคงเหลือ ${baht(due)} บาทครับ โอนแล้วส่งสลิปมาได้เลยครับ ขอบคุณครับ`;
  return [
    `เสื้องาน ${j.label ?? j.code} ผลิตเสร็จแล้วครับ`,
    due > 0 ? `ยอดคงเหลือ ${baht(due)} บาท โอนแล้วส่งสลิปมาได้เลยครับ เช็กยอดเสร็จแล้ว${isPickup(j) ? "นัดรับของ" : "จัดส่ง"}ให้ทันที` : null,
    due > 0 ? null : isPickup(j) ? "เข้ามารับที่ร้านได้เลยครับ สะดวกวันไหนแจ้งได้ครับ" : `ทางร้านกำลังจัดส่งทาง ${j.deliveryMethod ?? "ขนส่ง"} เดี๋ยวแจ้งเลขพัสดุให้ครับ`,
  ].filter(Boolean).join("\n");
}

const HELP = [
  "ประชุมทีม = สรุปทุกฝ่ายและเรื่องที่รออนุมัติ",
  "ฝ่ายขาย / ฝ่ายประสานโรงงาน / ฝ่ายจัดส่ง / ฝ่ายบัญชี / ฝ่ายการตลาด = ดูงานของฝ่ายนั้น",
  "จ่าย ค่าส่ง 120 PSS-227 = จดรายจ่าย (ไม่มีเลขงานก็ได้)",
  "คิดโพสต์ หัวข้อ = ให้ฝ่ายการตลาดร่างโพสต์",
  "ส่งข่าว เรื่อง = ร่างข้อความถึงลูกค้าใน LINE คุณกดก่อนจึงส่ง",
  "อนุมัติ 5 = อนุมัติงานเลข 5",
  "แก้ 5 เหตุผล = ส่งงานเลข 5 กลับไปแก้",
  "ทวง 5 = ข้อความเก็บเงินของงานเลข 5",
  "สถานะ PSS-227 ส่งแล้ว = เปลี่ยนสถานะงาน คุณกดยืนยันก่อน",
  "ข้อความโรงงาน PSS-227 = ข้อความพร้อมส่งต่อให้โรงงาน",
  "ระบบอนุมัติ เปิด / ทดสอบ / ปิด",
].join("\n");
const MODE_NAME: Record<Mode, string> = { off: "ปิด", test: "ทดสอบ", on: "เปิด" };

function parse(raw: string) {
  const t = raw.trim();
  const sw = t.match(/^ระบบอนุมัติ(?:\s*(เปิด|ทดสอบ|ปิด))?$/);
  const isMeeting = /^ประชุม(ทีม)?$/.test(t);
  // ต้องมีเลขเสมอ เพราะ "อนุมัติ" เฉยๆ คือคำที่ลูกค้าใช้อนุมัติแบบกับบอทขาย
  const cmd = t.match(/^(?:(อนุมัติ|ทวง)\s*#?(\d+)(?:-([0-9a-f]{6}))?|(แก้)\s*#?(\d+)(?:\s+([\s\S]+))?)$/);
  return sw || isMeeting || cmd ? { sw, isMeeting, cmd } : null;
}
export const isApprovalText = (raw: string) => parse(raw) !== null;

/** รับข้อความจากเจ้าของ คืน false ถ้าไม่ใช่คำสั่งของระบบนี้ ให้บอทขายทำงานต่อ */
export async function ownerCommand(raw: string, s: Store, reply: (m: Message[]) => Promise<void>): Promise<boolean> {
  const parsed = parse(raw);
  if (!parsed) return false;
  const { sw, isMeeting, cmd } = parsed;
  const say = async (...ms: string[]) => { await reply(ms.map(text)); return true; };

  const mode = await s.mode();
  if (sw) {
    if (!sw[1]) return say(`${HELP}\n\nตอนนี้ระบบอนุมัติ: ${MODE_NAME[mode]}`);
    const next = ({ เปิด: "on", ทดสอบ: "test", ปิด: "off" } as const)[sw[1] as "เปิด" | "ทดสอบ" | "ปิด"];
    await s.setMode(next);
    return say({
      on: "เปิดระบบอนุมัติแล้ว งานที่พร้อมจะส่งมาให้ตรวจที่นี่ และสรุปประชุมทีมทุกเช้า",
      test: "โหมดทดสอบ พิมพ์ ประชุมทีม เพื่อลอง ใช้งานจริงเป็นตัวอย่าง แต่กดอนุมัติแล้วไม่มีอะไรเปลี่ยนในงาน",
      off: "ปิดระบบอนุมัติแล้ว",
    }[next]);
  }
  if (mode === "off") return isMeeting ? say("ระบบอนุมัติปิดอยู่ พิมพ์ ระบบอนุมัติ ทดสอบ เพื่อลองก่อน") : false;
  const test = mode === "test";

  if (isMeeting) {
    const m = await meeting(s, test);
    await reply(m.messages);
    await m.shown();
    return true;
  }

  const action = cmd![1] ?? cmd![4];
  const ref = cmd![2] ?? cmd![5];
  const [key, rest] = [cmd![3], cmd![6]];
  const item = (await sync(s, test)).find((i) => i.row.ref === Number(ref));
  if (!item) {
    const old = (await s.rows(test)).some((r) => r.ref === Number(ref));
    if (!old && action === "แก้") return false; // อาจเป็นข้อความลองคุยกับบอทขาย เช่น "แก้ 12 ตัว"
    return say(old ? `งานอนุมัติ ${ref} ผ่านขั้นนี้ไปแล้ว พิมพ์ ประชุมทีม เพื่อดูเรื่องล่าสุด` : `ไม่พบงานอนุมัติ ${ref} พิมพ์ ประชุมทีม เพื่อดูเรื่องล่าสุด`);
  }
  const { row, job } = item;
  const tag = test ? "[ทดลอง] " : "";

  if (action === "ทวง") {
    if (!remaining(job)) return say(`${jobName(job)} ไม่มียอดค้าง`);
    return say(`คัดลอกข้อความนี้ส่งลูกค้า ${job.customer}`, customerText(job));
  }
  if (row.status === "approved") return say(`${jobName(job)} อนุมัติไปแล้ว`);
  if (action === "แก้") {
    if (!rest?.trim()) return say(`พิมพ์เหตุผลต่อท้ายด้วย เช่น แก้ ${ref} ไซส์ยังไม่ครบ`);
    const reason = rest.trim().slice(0, 500);
    if (row.status === "sent_back" && row.reason === reason) return say(`${jobName(job)} ส่งกลับแก้ไว้แล้ว: ${reason}`); // LINE ส่งซ้ำ
    if (!(await s.update(row.id, row.status, { status: "sent_back", reason, shownKey: item.key }))) return say("เรื่องนี้เพิ่งเปลี่ยนสถานะ พิมพ์ ประชุมทีม เพื่อดูใหม่");
    if (!test) await s.timeline(job.id, `CEO ส่งกลับแก้ (${GATE_NAME[row.gate]}): ${reason}`);
    return say(`${tag}ส่ง ${jobName(job)} กลับไปแก้แล้ว: ${reason}\nเมื่อแก้ข้อมูลในงานแล้ว จะส่งมาให้ตรวจใหม่${s.siteUrl ? `\n${s.siteUrl}/jobs/${job.id}` : ""}`);
  }

  // อนุมัติได้เฉพาะข้อมูลชุดที่เจ้าของเห็นล่าสุด
  if (row.status !== "pending" || row.shownKey !== item.key || (key && key !== item.key)) {
    if (row.status === "sent_back") return say(`${jobName(job)} ส่งกลับแก้ไว้ และข้อมูลยังไม่เปลี่ยน: ${row.reason ?? ""}`);
    await reply([text(`ข้อมูลของ ${jobName(job)} เปลี่ยนจากที่เห็นก่อนหน้า ตรวจชุดล่าสุดแล้วกดอีกครั้ง`), cards([item], test, s.siteUrl)]);
    await markShown(s, [item]);
    return true;
  }
  if (!(await s.update(row.id, "pending", { status: "approved", coreKey: item.core }))) return say(`${jobName(job)} อนุมัติไปแล้ว`);
  const gaps = item.checks.filter((c) => c.level === "missing").map((c) => c.text);
  if (!test) await s.timeline(job.id, `CEO อนุมัติ (${GATE_NAME[row.gate]})${gaps.length ? ` ทั้งที่ยังขาด: ${gaps.join(", ")}` : ""}`);
  const head = `${tag}อนุมัติ ${jobName(job)} แล้ว${gaps.length ? `\nยังขาด: ${gaps.join(", ")}` : ""}`;
  const note = test ? "\nเป็นการทดลอง ยังไม่ต้องส่งข้อความนี้จริง" : "";
  if (row.gate === "accounting") return say(`${head}\nปิดงานได้เลย พิมพ์: สถานะ ${job.code} ปิดงาน${s.siteUrl ? `\n${s.siteUrl}/jobs/${job.id}` : ""}`);
  return row.gate === "factory"
    ? say(`${head}\nคัดลอกข้อความถัดไปส่งให้โรงงาน${note}`, factoryText(job, s.siteUrl))
    : say(`${head}\nคัดลอกข้อความถัดไปส่งให้ลูกค้า ส่งของแล้วพิมพ์: สถานะ ${job.code} ส่งแล้ว ส่วนเลขพัสดุใส่ในหน้างาน${note}`, customerText(job));
}
