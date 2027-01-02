// เรียกทุกฝ่ายจาก LINE ของเจ้าของ: ดูงานแต่ละฝ่าย จดรายจ่าย และให้ฝ่ายการตลาดร่างโพสต์
// รายจ่ายและโพสต์รอเจ้าของกดก่อนเสมอ
import { COLLAR_GROUPS, FABRICS, LOGO_3D, LONG_SLEEVE, MIN_QTY, PANTS, SHOP_PHONE, SOCKS, WOVEN_COLLAR, WOVEN_CUFF } from "@/lib/chatbot/catalog";
import { CUSTOMER_NOTICE_STATUSES, EXPENSE_CATEGORY_LABEL, JOB_STATUS_LABEL, JOB_STATUS_ORDER } from "@/lib/constants";
import type { JobStatus } from "@/lib/types/database";
import {
  baht, bangkokDate, cards, checksFor, factoryText, gateOf, hash, isApprovalText, jobName, markShown, names, newsKey, ownerCommand, remaining, sync, text,
  type Expense, type Gate, type JobRef, type Message, type Reach, type Store,
} from "./core";

type Dept = "sales" | "factory" | "shipping" | "accounting" | "marketing";
export type Writer = (system: string, prompt: string) => Promise<string>;
/** unknown = ไม่รู้ว่าถึงหรือไม่ ห้ามส่งซ้ำเอง */
export type Sent = "sent" | "failed" | "unknown";
/** กันโควตาไว้ให้บอทแจ้งเจ้าของและส่งแบบให้ลูกค้า ซึ่งใช้โควตาเดียวกัน */
export const QUOTA_RESERVE = 50;

const DEPT: Record<string, Dept> = {
  ขาย: "sales", ประสานโรงงาน: "factory", ประสานงาน: "factory", โรงงาน: "factory",
  จัดส่ง: "shipping", บัญชี: "accounting", การตลาด: "marketing",
};

const STATUS: Record<string, JobStatus> = {
  ...(Object.fromEntries(Object.entries(JOB_STATUS_LABEL).filter(([k]) => k !== "cancelled").map(([k, v]) => [v.toLowerCase(), k])) as Record<string, JobStatus>),
  กำลังผลิต: "producing", ตรวจของ: "qc", จัดส่งแล้ว: "shipped",
};
const JOB_CODE = "(?:PSS-?\\s?\\d+(?:\\s*เพิ่ม)?|SP\\d{6})";
const STATUS_RE = new RegExp(`^(?:เปลี่ยน)?สถานะ\\s+((?:${JOB_CODE}[\\s,]+)+)(?:เป็น\\s*)?(${Object.keys(STATUS).sort((a, b) => b.length - a.length).join("|")})(?:-([0-9a-f]{6}))?$`, "i");
const FACTORY_RE = new RegExp(`^ข้อความโรงงาน\\s+(${JOB_CODE})(?:\\s+([\\s\\S]+))?$`, "i");
const normalCode = (c: string) => c.trim().toUpperCase().replace(/^PSS-?\s?/, "PSS-").replace(/\s*เพิ่ม$/, " เพิ่ม");

function parse(raw: string) {
  const t = raw.trim();
  const status = t.match(STATUS_RE);
  if (status) {
    const codes = [...new Set((status[1].match(new RegExp(JOB_CODE, "gi")) ?? []).map(normalCode))].slice(0, 10);
    return { kind: "status" as const, codes, to: STATUS[status[2].toLowerCase()], key: status[3] };
  }
  const factory = t.match(FACTORY_RE);
  if (factory) return { kind: "factoryText" as const, code: normalCode(factory[1]), rest: factory[2]?.trim().slice(0, 1000) };
  const post = t.match(/^(?:คิดโพสต์|ฝ่ายการตลาด)\s+([\s\S]+)$/);
  if (post) return { kind: "post" as const, topic: post[1].trim().slice(0, 1000) };
  const news = t.match(/^ส่งข่าว(?:\s+([\s\S]+))?$/);
  if (news) return { kind: "news" as const, topic: (news[1] ?? "").trim().slice(0, 1000) };
  const dept = t.match(/^ฝ่าย(ขาย|ประสานโรงงาน|ประสานงาน|โรงงาน|จัดส่ง|บัญชี|การตลาด)(?:\s[\s\S]*)?$/);
  if (dept) return { kind: "dept" as const, dept: DEPT[dept[1]], asked: /\s/.test(t) };
  if (t === "คิดโพสต์") return { kind: "dept" as const, dept: "marketing" as const, asked: false };
  // ต้องมีตัวเลข เพื่อไม่แย่งประโยคทั่วไป เช่น "จ่ายแล้วครับ"
  if (/^จ่าย.*\d/.test(t) && !t.includes("\n")) return { kind: "expense" as const, body: t.slice("จ่าย".length).trim() };
  const act = t.match(/^(อนุมัติ|แก้|ยกเลิก)\s*#?(\d+)(?:-([0-9a-f]{6}))?(?:\s+([\s\S]+))?$/);
  if (act && !(act[1] !== "แก้" && act[4])) return { kind: "act" as const, action: act[1], ref: Number(act[2]), key: act[3], rest: act[4]?.trim() };
  return null;
}
export const isOwnerText = (raw: string) => parse(raw) !== null || isApprovalText(raw);

const CATEGORY: [RegExp, string][] = [
  [/ค่าส่ง|ขนส่ง|ไปรษณีย์|พัสดุ|j&t|flash|kerry/i, "shipping"],
  [/โรงงาน|ค่าผลิต/, "factory"],
  [/โฆษณา|ยิงแอด|ค่าแอด|การตลาด|บูสต์/, "marketing"],
  [/ค่าเช่า/, "rent"],
  [/เงินเดือน|ค่าแรง|ค่าจ้าง/, "salary"],
  [/ค่าน้ำ|ค่าไฟ|ค่าเน็ต|อินเทอร์เน็ต|ค่าโทรศัพท์/, "utility"],
  [/วัสดุ|ผ้า|กล่อง|ซอง|ถุง|หมึก/, "material"],
  [/อุปกรณ์|เครื่อง/, "equipment"],
];

export function parseExpense(body: string, now: Date): { jobCode: string | null; expense: Omit<Expense, "jobId" | "jobName"> } | { error: string } {
  const job = body.match(/(?:PSS-?\s?\d+(?:\s*เพิ่ม)?|SP\d{6})/i);
  let rest = job ? body.replace(job[0], " ") : body;
  const yesterday = /เมื่อวาน/.test(rest);
  rest = rest.replace(/เมื่อวานนี้|เมื่อวาน|วันนี้/, " ");
  const numbers = rest.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  const amount = Number((numbers[0] ?? "").replace(/,/g, ""));
  if (numbers.length !== 1 || !(amount > 0) || amount > 1_000_000 || /\.\d{3,}/.test(numbers[0])) {
    return { error: "ใส่จำนวนเงินตัวเลขเดียว เช่น จ่าย ค่าส่ง 120 PSS-227 ไม่ผูกกับงานก็ตัดเลขงานออกได้" };
  }
  const note = rest.replace(numbers[0], " ").replace(/บาท|฿/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!note) return { error: `บอกด้วยว่าเป็นค่าอะไร เช่น จ่าย ค่าส่ง ${numbers[0]}` };
  return {
    jobCode: job ? normalCode(job[0]) : null,
    expense: {
      category: CATEGORY.find(([re]) => re.test(note))?.[1] ?? "other", amount, note,
      paidAt: new Date(now.getTime() - (yesterday ? 86_400_000 : 0)).toISOString(),
    },
  };
}

// โพสต์ใช้ราคาเต็มเท่านั้น
const PRICES = COLLAR_GROUPS.map((g) => ({ names: g.names, price: g.prices[0] }));
const ALLOWED = new Set([...PRICES.map((p) => p.price), LONG_SLEEVE, PANTS, SOCKS, LOGO_3D, WOVEN_COLLAR, WOVEN_CUFF, ...Object.values(FABRICS), 0]);
const POST_RULES = [
  "คุณคือฝ่ายการตลาดของร้าน PUA SPORT สัตหีบ รับทำเสื้อกีฬาพิมพ์ลาย เขียนโพสต์ Facebook ภาษาไทยตามโจทย์ของเจ้าของร้าน",
  "รูปแบบ: แคปชันไม่เกิน 5 บรรทัด อ่านง่าย เป็นกันเอง จบด้วยชวนทักแชท แล้วเว้นบรรทัด ตามด้วยแฮชแท็กไม่เกิน 4 อัน",
  "ตอบเฉพาะข้อความที่โพสต์ได้เลย ห้ามมีคำอธิบาย ห้ามใช้ Markdown",
  "ห้ามแต่งรีวิว โปรโมชั่น ส่วนลด ของแถม ระยะเวลาผลิต หรือข้อมูลที่ไม่มีในนี้ ห้ามเอ่ยชื่อลูกค้า สโมสร หรือแบรนด์กีฬา",
  "ถ้าโจทย์ไม่ได้ขอราคา ไม่ต้องใส่ราคา ถ้าใส่ให้ใช้ราคาด้านล่างเท่านั้น เขียนว่าไม่รวมค่าส่ง ราคาเท่ากันทุกจำนวน ห้ามเขียนว่าราคาพิเศษ ถูกลง หรือสั่งเยอะลดได้",
  `สั่งขั้นต่ำ ${MIN_QTY} ตัว ใส่ชื่อและเบอร์ฟรี ออกแบบฟรี โทร ${SHOP_PHONE}`,
  `ราคาต่อตัว: ${PRICES.map((p) => `${p.names.join(" ")} ${p.price} บาท`).join(" / ")}`,
].join("\n");

// เจ้าของขอคลิปได้ด้วยคำสั่งเดียวกัน แต่ต้องได้บทถ่าย ไม่ใช่แคปชัน
const CLIP_RULES = POST_RULES.split("\n").map((l, i) => i !== 1 ? l : [
  "โจทย์นี้เป็นคลิปสั้นแนวตั้ง 15-20 วินาที เขียนแผนถ่ายที่เจ้าของถ่ายเองด้วยมือถือคนเดียวได้",
  "รูปแบบ: บรรทัดแรกคือประโยคเปิดที่ดึงให้หยุดดูใน 2 วินาที แล้วแบ่ง 3-4 ช็อต แต่ละช็อตบอกวินาที ภาพที่ถ่าย และข้อความบนจอ จบด้วยแคปชัน 2 บรรทัดและแฮชแท็กไม่เกิน 4 อัน",
].join("\n")).join("\n");
const postRules = (topic: string) => (/คลิป|วิดีโอ|วีดีโอ|reels?|tiktok/i.test(topic) ? CLIP_RULES : POST_RULES);

const NEWS_RULES = [
  "คุณคือฝ่ายการตลาดของร้าน PUA SPORT สัตหีบ รับทำเสื้อกีฬาพิมพ์ลาย เขียนข้อความ LINE ภาษาไทยถึงลูกค้าที่เป็นเพื่อนกับร้าน ตามเรื่องที่เจ้าของร้านบอก",
  "รูปแบบ: ไม่เกิน 6 บรรทัดสั้นๆ สุภาพ เป็นกันเอง บอกเรื่องสำคัญในบรรทัดแรก จบด้วยชวนพิมพ์ตอบในแชทนี้ ไม่ใส่แฮชแท็ก",
  "ตอบเฉพาะข้อความที่ส่งได้เลย ห้ามมีคำอธิบาย ห้ามใช้ Markdown",
  "โปรโมชั่น ส่วนลด ของแถม และวันหมดเขต ใส่ได้เฉพาะที่เจ้าของบอกไว้ในเรื่อง ใช้ตัวเลขและเงื่อนไขตามนั้นทุกคำ ห้ามแต่งเพิ่ม",
  "ห้ามแต่งรีวิว ระยะเวลาผลิต หรือข้อมูลที่ไม่มีในนี้ ห้ามเอ่ยชื่อลูกค้า สโมสร หรือแบรนด์กีฬา ห้ามพูดเหมือนรู้ว่าผู้รับเคยสั่งอะไร เพราะทุกคนได้ข้อความเดียวกัน",
  "ถ้าเรื่องไม่ได้พูดถึงราคา ไม่ต้องใส่ราคา ถ้าใส่ให้ใช้ราคาที่เจ้าของบอกหรือราคาด้านล่าง และเขียนว่าไม่รวมค่าส่ง",
  ...POST_RULES.split("\n").slice(-2),
].join("\n");

/** เหตุผลที่ยังส่งไม่ได้ null = ส่งได้ */
function cannotSend(r: Reach | null): string | null {
  if (!r) return "ตอนนี้ดูจำนวนเพื่อนหรือโควตาจาก LINE ไม่ได้ จึงยังไม่ส่ง ลองกดใหม่ภายหลัง";
  if (r.audience < 1) return "LINE แจ้งว่ายังไม่มีเพื่อนที่รับข้อความได้ จึงยังไม่ส่ง";
  if (r.left !== null && r.left - r.audience < QUOTA_RESERVE) {
    return `โควตาไม่พอ เดือนนี้เหลือ ${baht(r.left)} ข้อความ ส่งครั้งนี้ใช้ราว ${baht(r.audience)} และต้องกันไว้ ${QUOTA_RESERVE} ให้บอทแจ้งงานคุณ จึงยังไม่ส่ง รอโควตาใหม่เดือนหน้าได้`;
  }
  return null;
}

export function postWarnings(post: string): string[] {
  const out: string[] = [];
  const odd = [...post.matchAll(/(\d[\d,]*)\s*(?:บาท|฿|\.-)|฿\s*(\d[\d,]*)/g)].map((m) => m[1] ?? m[2]).filter((n) => !ALLOWED.has(Number(n.replace(/,/g, ""))));
  if (odd.length) out.push(`ตรวจราคา ${[...new Set(odd)].join(", ")} บาท ไม่ตรงกับราคาร้าน`);
  if (/ลด\s*\d|\d\s*%|ส่วนลด|ราคาพิเศษ|ถูกลง|แถม|โปรโมชั่น|โปรพิเศษ|ส่งฟรี/.test(post)) out.push("มีคำที่เป็นโปรโมชั่น ตรวจว่าร้านให้จริง");
  return out;
}

async function report(dept: Dept, s: Store, test: boolean): Promise<{ messages: Message[]; shown: () => Promise<void> }> {
  const tasks = await s.tasks(test);
  const tag = test ? "[ทดลอง] " : "";
  const none = async () => {};
  if (dept === "sales") {
    const sales = await s.sales();
    return { shown: none, messages: [text([
      `${tag}ฝ่ายขาย`,
      `รอคุณตอบ ${sales.waitingReply} คน`, `รอคุณออกแบบ ${sales.designing} คน`, ...sales.designs.slice(0, 10).map((x) => `• ${x}`), `ส่งสลิปแล้ว รอเช็กเงิน ${sales.slips} คน`,
      ...(sales.questions.length ? ["", "เรื่องที่บอทปรึกษาคุณ", ...sales.questions.slice(0, 10), "ตอบ พิมพ์: ตอบ เลขลูกค้า ข้อความ"] : []),
      "", "พิมพ์ คำสั่ง เพื่อดูวิธีตอบลูกค้า ส่งแบบ และรับเงิน",
    ].join("\n"))] };
  }
  const briefs = await s.briefs();
  if (dept === "marketing") {
    const posts = tasks.filter((t) => t.kind !== "expense");
    const done = briefs.filter((b) => ["shipped", "completed"].includes(b.status));
    return { shown: none, messages: [
      text([
        `${tag}ฝ่ายการตลาด`, posts.length ? `มีโพสต์หรือข่าวรอตรวจ ${posts.length} เรื่อง` : "ไม่มีโพสต์หรือข่าวรอตรวจ",
        done.length ? `งานที่ส่งแล้ว ใช้ถ่ายรูปลงเพจได้ (ขอลูกค้าก่อน): ${names(done)}` : null,
        "", "สั่งร่างโพสต์ เช่น คิดโพสต์ เสื้อทีมฟุตบอลคอวี สั่ง 5 ตัวขึ้นไป",
        "ส่งข่าวให้ลูกค้าเก่าใน LINE เช่น ส่งข่าว เปิดรับงานกีฬาสีแล้ว",
      ].filter((l) => l !== null).join("\n")),
      ...(posts.length ? [cards([], test, s.siteUrl, posts)] : []),
    ] };
  }
  const gate: Gate = dept;
  const items = (await sync(s, test)).filter((i) => i.row.gate === gate);
  const pending = items.filter((i) => i.row.status === "pending");
  const back = items.filter((i) => i.row.status === "sent_back");
  const mine = dept === "accounting" ? tasks.filter((t) => t.kind === "expense") : [];
  const at = (...st: string[]) => briefs.filter((b) => st.includes(b.status));
  const list = (label: string, js: typeof briefs) => `${label} ${js.length} งาน${js.length ? `: ${names(js, 5)}` : ""}`;
  const lines: (string | null)[] = [];
  if (dept === "factory") {
    lines.push("ฝ่ายประสานโรงงาน", list("รอลูกค้าอนุมัติแบบ", at("awaiting_approval")), list("รอส่งโรงงาน", at("sent_to_factory")), list("กำลังผลิต", at("producing")), list("ตรวจของ", at("qc")));
  } else if (dept === "shipping") {
    const today = bangkokDate(s.now());
    const soon = bangkokDate(new Date(s.now().getTime() + 3 * 86_400_000));
    const open = briefs.filter((b) => b.dueDate && !["shipped", "completed", "cancelled"].includes(b.status));
    lines.push("ฝ่ายจัดส่ง", list("พร้อมส่ง", at("ready_to_ship")), list("ครบกำหนดใน 3 วัน", open.filter((b) => b.dueDate! >= today && b.dueDate! <= soon)), list("เลยกำหนด", open.filter((b) => b.dueDate! < today)));
  } else {
    const m = await s.monthMoney();
    const spent = m.spent.reduce((n, e) => n + e.amount, 0);
    const owe = at("ready_to_ship", "shipped", "completed").filter((b) => remaining(b) > 0);
    const pay = at("qc", "ready_to_ship", "shipped", "completed").filter((b) => !b.factoryPaid && b.cost > 0);
    lines.push(
      "ฝ่ายบัญชี", `เดือนนี้เงินเข้า ${baht(m.income)} บาท / เงินออกที่จดไว้ ${baht(spent)} บาท`,
      ...m.spent.map((e) => `• ${EXPENSE_CATEGORY_LABEL[e.category] ?? e.category} ${baht(e.amount)}`),
      `ลูกค้าค้าง ${baht(owe.reduce((n, b) => n + remaining(b), 0))} บาท${owe.length ? `: ${names(owe, 5)}` : ""}`,
      `ค้างจ่ายโรงงาน ${baht(pay.reduce((n, b) => n + b.cost, 0))} บาท${pay.length ? `: ${names(pay, 5)}` : ""}`,
      "", "จดรายจ่าย เช่น จ่าย ค่าส่ง 120 PSS-227",
    );
  }
  lines[0] = tag + lines[0];
  if (back.length) lines.push("", `ส่งกลับแก้ไว้: ${back.map((i) => `${jobName(i.job)} ${i.row.reason ?? ""}`.trim()).join(", ")}`);
  const total = pending.length + mine.length;
  lines.push("", total ? `รอคุณอนุมัติ ${total} เรื่อง ปัดดูด้านล่าง` : "ไม่มีเรื่องรออนุมัติ");
  return {
    messages: [text(lines.join("\n")), ...(total ? [cards(pending, test, s.siteUrl, mine)] : [])],
    shown: () => markShown(s, pending),
  };
}

const severalJobs = (code: string, found: JobRef[]) => `มีหลายงานชื่อ ${code} พิมพ์ใหม่โดยใช้เลข SP: ${found.slice(0, 5).map(jobName).join(", ")}`;
const statusName = (st: string) => JOB_STATUS_LABEL[st as JobStatus] ?? st;

/** แสดงการ์ดยืนยันก่อน เปลี่ยนจริงเมื่อกดจากการ์ดที่ตรงกับสถานะล่าสุดเท่านั้น */
async function changeStatus(
  p: { codes: string[]; to: JobStatus; key?: string }, s: Store,
  io: { reply: (m: Message[]) => Promise<void>; statusChanged: (jobId: string, to: string) => Promise<void> },
): Promise<true> {
  const problems: string[] = [];
  const bubbles: Record<string, unknown>[] = [];
  for (const code of p.codes) {
    const found = await s.findJobs(code);
    if (found.length !== 1) { problems.push(found.length ? severalJobs(code, found) : `ไม่พบงาน ${code}`); continue; }
    const job = found[0];
    if (job.status === p.to) { problems.push(`${jobName(job)} เป็น ${statusName(p.to)} อยู่แล้ว`); continue; }
    const info = await s.statusInfo(job.id);
    if (p.to === "producing" && !info.sampleApproved) {
      problems.push(`${jobName(job)} ยังเปลี่ยนเป็น ผลิต ไม่ได้ ต้องกดอนุมัติตัวอย่างในแท็บโรงงานก่อน เปิดจากมือถือได้${s.siteUrl ? `\n${s.siteUrl}/jobs/${job.id}` : ""}`);
      continue;
    }
    const key = hash([job.id, job.status, p.to]);
    const notice = CUSTOMER_NOTICE_STATUSES.includes(p.to) && info.customerLine;
    if (p.key === key && p.codes.length === 1) {
      if (!(await s.setStatus(job.id, job.status, p.to))) { problems.push(`${jobName(job)} เพิ่งเปลี่ยนสถานะ ไม่ได้เปลี่ยนซ้ำ`); continue; }
      await io.reply([text(`เปลี่ยน ${jobName(job)} จาก ${statusName(job.status)} เป็น ${statusName(p.to)} แล้ว${p.to === "shipped" && s.siteUrl ? `\nใส่เลขพัสดุได้ที่ ${s.siteUrl}/jobs/${job.id}` : ""}`)]);
      await io.statusChanged(job.id, p.to);
      return true;
    }
    const facts = (await s.jobs([job.status])).find((j) => j.id === job.id);
    const gate = facts && gateOf(facts, false);
    const forward = JOB_STATUS_ORDER.indexOf(p.to) > JOB_STATUS_ORDER.indexOf(job.status as JobStatus);
    const gaps = gate && forward ? checksFor(gate, facts).filter((c) => c.level === "missing").map((c) => c.text) : [];
    const line = (t: string, extra = {}) => ({ type: "text", text: t, wrap: true, size: "sm", ...extra });
    bubbles.push({
      type: "bubble",
      body: { type: "box", layout: "vertical", spacing: "sm", contents: [
        line("ยืนยันเปลี่ยนสถานะงาน", { size: "xs", color: "#888888" }),
        line(jobName(job), { weight: "bold" }),
        line(`${statusName(job.status)} → ${statusName(p.to)}`, { weight: "bold", size: "lg" }),
        ...gaps.map((g) => line(`❌ ${g}`)),
        line(notice ? "ลูกค้าจะได้ข้อความแจ้งใน LINE ทันที" : "ไม่มีข้อความส่งถึงลูกค้า", { color: "#666666" }),
        line("กดแล้วเปลี่ยนใน SportShop จริง", { size: "xs", color: "#888888" }),
      ] },
      footer: { type: "box", layout: "vertical", contents: [
        { type: "button", height: "sm", style: "primary", action: { label: gaps.length ? "เปลี่ยนเลย (ยังขาด)" : "ยืนยัน", type: "message", text: `สถานะ ${job.code} ${statusName(p.to)}-${key}` } },
      ] },
    });
  }
  const out: Message[] = [];
  if (p.key && bubbles.length) problems.unshift("สถานะงานเปลี่ยนไปจากที่เห็นบนการ์ดเดิม ตรวจแล้วกดอีกครั้ง");
  if (problems.length) out.push(text(problems.join("\n")));
  if (bubbles.length) out.push({ type: "flex", altText: `ยืนยันเปลี่ยนสถานะ ${bubbles.length} งาน`, contents: bubbles.length === 1 ? bubbles[0] : { type: "carousel", contents: bubbles } });
  await io.reply(out);
  return true;
}

/** รับข้อความจากเจ้าของ คืน false ถ้าไม่ใช่คำสั่งของระบบนี้ ให้บอทขายทำงานต่อ */
export async function handleOwner(
  raw: string, sourceId: string, s: Store,
  io: { reply: (m: Message[]) => Promise<void>; typing: () => Promise<unknown>; write: Writer; jobChanged: (jobId: string) => Promise<void>;
    reach: () => Promise<Reach | null>; broadcast: (text: string, key: string) => Promise<Sent>; statusChanged: (jobId: string, to: string) => Promise<void> },
): Promise<boolean> {
  const p = parse(raw);
  const say = async (...ms: string[]) => { await io.reply(ms.map(text)); return true; };
  if (!p) return ownerCommand(raw, s, io.reply);
  // งานจริงในระบบ ไม่เกี่ยวกับโหมดของระบบอนุมัติ
  if (p.kind === "status") return changeStatus(p, s, io);
  if (p.kind === "factoryText") {
    const found = await s.findJobs(p.code);
    if (found.length !== 1) return say(found.length ? severalJobs(p.code, found) : `ไม่พบงาน ${p.code}`);
    const job = (await s.jobs([found[0].status])).find((j) => j.id === found[0].id);
    if (!job) return say(`ไม่พบงาน ${p.code}`);
    const hint = "กดค้างที่ข้อความถัดไป แล้วกด ส่งต่อ เลือกแชทของโรงงาน ระบบไม่ได้ส่งให้เอง";
    if (p.rest) {
      const link = job.portalToken && s.siteUrl ? `\nใบงาน: ${s.siteUrl}/factory/${job.portalToken}` : "";
      return say(hint, `งาน ${jobName(job)}\n${p.rest}${link}`);
    }
    const gaps = checksFor("factory", job).filter((c) => c.level === "missing").map((c) => c.text);
    return say([hint, gaps.length ? `ตรวจก่อนส่ง ยังขาด: ${gaps.join(", ")}` : null, job.portalToken ? null : "งานนี้ยังไม่มีลิงก์ใบงาน เพราะยังไม่ได้เลือกโรงงานในหน้างาน"].filter(Boolean).join("\n"), factoryText(job, s.siteUrl));
  }
  const mode = await s.mode();
  if (mode === "off") {
    if (p.kind === "dept" || p.kind === "post" || p.kind === "news") return say("ระบบอนุมัติปิดอยู่ พิมพ์ ระบบอนุมัติ ทดสอบ เพื่อลองก่อน");
    return p.kind === "act" ? ownerCommand(raw, s, io.reply) : false;
  }
  const test = mode === "test";
  const tag = test ? "[ทดลอง] " : "";

  if (p.kind === "dept") {
    const r = await report(p.dept, s, test);
    await io.reply(r.messages);
    await r.shown();
    return true;
  }

  const draft = async (prompt: string, rules = POST_RULES) => {
    await io.typing();
    const post = (await io.write(rules, prompt)).trim().slice(0, 3000);
    if (!post) throw new Error("empty draft");
    return { text: post, warnings: postWarnings(post) };
  };
  const failed = (e: unknown) => {
    console.error("[approvals] draft", e instanceof Error ? e.message : e);
    return say("ฝ่ายการตลาดร่างข้อความไม่สำเร็จ ลองส่งใหม่อีกครั้ง");
  };

  if (p.kind === "post") {
    let d;
    try { d = await draft(`โจทย์: ${p.topic}`, postRules(p.topic)); } catch (e) { return failed(e); }
    const t = await s.addTask({ kind: "post", payload: { topic: p.topic, ...d } }, test, sourceId);
    if (t) await io.reply([text(d.text), cards([], test, s.siteUrl, [t])]);
    return true;
  }

  if (p.kind === "news") {
    if (!p.topic) return say("บอกเรื่องที่จะส่งด้วย เช่น ส่งข่าว เปิดรับงานกีฬาสีแล้ว ถ้ามีโปรโมชั่น ใส่เงื่อนไขและวันหมดเขตให้ครบ");
    let d, reach;
    try { [d, reach] = await Promise.all([draft(`เรื่อง: ${p.topic}`, NEWS_RULES), io.reach()]); } catch (e) { return failed(e); }
    const t = await s.addTask({ kind: "news", payload: { topic: p.topic, ...d, reach } }, test, sourceId);
    if (t) await io.reply([text(d.text), cards([], test, s.siteUrl, [t])]);
    return true;
  }

  if (p.kind === "expense") {
    const parsed = parseExpense(p.body, s.now());
    if ("error" in parsed) return say(parsed.error);
    const { jobCode, expense } = parsed;
    let job = null;
    if (jobCode) {
      const found = await s.findJobs(jobCode);
      if (!found.length) return say(`ไม่พบงาน ${jobCode} ยังไม่ได้จด ตรวจเลขงานแล้วพิมพ์ใหม่`);
      if (found.length > 1) return say(severalJobs(jobCode, found));
      job = found[0];
    }
    if (expense.category === "factory") {
      // ค่าโรงงานผูกกับปุ่มจ่ายแล้วในหน้างาน ต้องตรงกับต้นทุน ไม่งั้นยอดจะลงซ้ำหรือไม่ตรง
      if (!job) return say("ค่าโรงงานต้องใส่เลขงานด้วย เช่น จ่าย โรงงาน 9030 PSS-222");
      if (job.factoryPaid) return say(`${jobName(job)} บันทึกว่าจ่ายโรงงานไปแล้ว จึงไม่จดซ้ำ`);
      if (job.cost !== expense.amount) return say(`ต้นทุนของ ${jobName(job)} ในระบบคือ ${baht(job.cost)} บาท ไม่ตรงกับ ${baht(expense.amount)} บาท แก้ต้นทุนในหน้างานก่อน แล้วพิมพ์ใหม่`);
    }
    const t = await s.addTask({ kind: "expense", payload: { ...expense, jobId: job?.id ?? null, jobName: job ? jobName(job) : null } }, test, sourceId);
    if (t) await io.reply([cards([], test, s.siteUrl, [t])]);
    return true;
  }

  const t = await s.task(p.ref, test);
  if (!t) return p.action === "ยกเลิก" ? false : ownerCommand(raw, s, io.reply);
  if (t.status !== "pending") return say(`งานอนุมัติ ${t.ref} ${t.status === "approved" ? "อนุมัติ" : "ยกเลิก"}ไปแล้ว`);
  const what = t.kind === "expense" ? `รายจ่าย ${t.payload.note} ${baht(t.payload.amount)} บาท` : t.kind === "news" ? "ข่าว" : "โพสต์";

  if (p.action === "ยกเลิก" || (p.action === "แก้" && t.kind === "expense")) {
    await s.saveTask(t.id, { status: "cancelled" });
    return say(`${tag}ยกเลิก${what}แล้ว${t.kind === "expense" ? " ไม่ได้บันทึกอะไร ถ้าจะแก้ พิมพ์ จ่าย ใหม่ทั้งรายการ" : t.kind === "news" ? " ไม่ได้ส่งให้ใคร" : ""}`);
  }
  if (t.kind === "news") {
    const show = async (payload: typeof t.payload, ...first: string[]) => {
      if (!(await s.saveTask(t.id, { payload }))) return say(`งานอนุมัติ ${t.ref} เพิ่งเปลี่ยนสถานะ ไม่ได้แก้`);
      await io.reply([...first.map(text), text(payload.text), cards([], test, s.siteUrl, [{ ...t, payload }])]);
      return true;
    };
    if (p.action === "แก้") {
      if (!p.rest) return say(`บอกด้วยว่าให้แก้อะไร เช่น แก้ ${t.ref} ขอสั้นลง`);
      let d, reach;
      try {
        [d, reach] = await Promise.all([
          draft(`เรื่อง: ${t.payload.topic}\n\nร่างเดิม:\n${t.payload.text}\n\nเจ้าของสั่งแก้: ${p.rest.slice(0, 500)}`, NEWS_RULES), io.reach(),
        ]);
      } catch (e) { return failed(e); }
      // คำสั่งแก้อาจเพิ่มเงื่อนไขโปรโมชั่น เก็บไว้ในเรื่องเพื่อไม่ให้หายในการแก้ครั้งถัดไป
      return show({ topic: `${t.payload.topic}\n${p.rest}`.slice(0, 2000), ...d, reach });
    }
    const reach = await io.reach();
    const no = cannotSend(reach);
    if (no) return say(tag + no);
    // ส่งแล้วเรียกคืนไม่ได้ จึงต้องกดจากการ์ดที่ตรงกับข้อความและจำนวนคนล่าสุด
    if (p.key !== newsKey(t.payload) || !t.payload.reach || Math.abs(reach!.audience - t.payload.reach.audience) > 10) {
      return show({ ...t.payload, reach }, "ยังไม่ได้ส่ง ตรวจข้อความและจำนวนคนล่าสุด แล้วกด ส่งให้ลูกค้า บนการ์ดนี้");
    }
    // จองก่อนส่ง กดซ้ำหรือ LINE ส่งคำสั่งซ้ำจึงไม่ออกสองรอบ
    if (!(await s.saveTask(t.id, { status: "approved" }))) return say(`งานอนุมัติ ${t.ref} เพิ่งเปลี่ยนสถานะ ไม่ได้ส่งซ้ำ`);
    const count = baht(reach!.audience);
    if (test) return say(`${tag}ถ้าเปิดใช้จริงจะส่งข่าวให้เพื่อนใน LINE ราว ${count} คน ตอนนี้ไม่ได้ส่งให้ใคร`);
    const sent = await io.broadcast(t.payload.text, t.id);
    if (sent === "failed") {
      await s.reopenTask(t.id);
      return say("LINE ไม่รับข้อความนี้ จึงยังไม่ได้ส่งให้ใคร กดส่งใหม่บนการ์ดเดิมได้");
    }
    if (sent === "unknown") return say("LINE ไม่ตอบกลับ จึงไม่แน่ใจว่าส่งข่าวออกไปหรือยัง ถ้าข่าวไม่เข้าแชทนี้ใน 5 นาที แปลว่าน่าจะยังไม่ได้ส่ง ให้พิมพ์ ส่งข่าว ใหม่");
    return say(`ส่งข่าวให้เพื่อนใน LINE ราว ${count} คนแล้ว ลูกค้าที่ตอบกลับ บอทขายจะคุยต่อให้ ถ้าจะลงเพจด้วย พิมพ์ คิดโพสต์ ตามด้วยเรื่องนี้`);
  }
  if (t.kind === "post") {
    if (p.action === "แก้") {
      if (!p.rest) return say(`บอกด้วยว่าให้แก้อะไร เช่น แก้ ${t.ref} ขอสั้นลง`);
      let d;
      try { d = await draft(`โจทย์: ${t.payload.topic}\n\nร่างเดิม:\n${t.payload.text}\n\nเจ้าของสั่งแก้: ${p.rest.slice(0, 500)}`, postRules(`${t.payload.topic} ${p.rest}`)); } catch (e) { return failed(e); }
      const payload = { topic: t.payload.topic, ...d };
      if (!(await s.saveTask(t.id, { payload }))) return say(`งานอนุมัติ ${t.ref} เพิ่งเปลี่ยนสถานะ ไม่ได้แก้`);
      await io.reply([text(d.text), cards([], test, s.siteUrl, [{ ...t, payload }])]);
      return true;
    }
    await s.saveTask(t.id, { status: "approved" });
    return say(`${tag}อนุมัติโพสต์แล้ว คัดลอกข้อความถัดไปไปโพสต์ที่เพจ ระบบไม่โพสต์ให้เอง ถ้าอยากบอกลูกค้าเก่าใน LINE ด้วย พิมพ์ ส่งข่าว ตามด้วยเรื่องนี้`, t.payload.text);
  }
  if (!test && (await s.recordExpense(t.id, t.payload)) === "already_paid") {
    await s.saveTask(t.id, { status: "cancelled" });
    return say(`${t.payload.jobName} บันทึกว่าจ่ายโรงงานไปแล้ว จึงไม่จดซ้ำ`);
  }
  await s.saveTask(t.id, { status: "approved" });
  await say(`${tag}${test ? "ถ้าเปิดใช้จริงจะบันทึก" : "บันทึก"}${what}${test ? "" : " แล้ว"}${t.payload.jobName ? ` ในงาน ${t.payload.jobName}` : ""}`);
  if (!test && t.payload.jobId) await io.jobChanged(t.payload.jobId);
  return true;
}
