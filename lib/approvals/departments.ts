// เรียกทุกฝ่ายจาก LINE ของเจ้าของ: ดูงานแต่ละฝ่าย จดรายจ่าย และให้ฝ่ายการตลาดร่างโพสต์
// รายจ่ายและโพสต์รอเจ้าของกดก่อนเสมอ
import { COLLAR_GROUPS, FABRICS, LOGO_3D, LONG_SLEEVE, MIN_QTY, PANTS, SHOP_PHONE, SOCKS, WOVEN_COLLAR, WOVEN_CUFF } from "@/lib/chatbot/catalog";
import { EXPENSE_CATEGORY_LABEL } from "@/lib/constants";
import {
  baht, bangkokDate, cards, isApprovalText, jobName, markShown, names, ownerCommand, remaining, sync, text,
  type Expense, type Gate, type Message, type Store,
} from "./core";

type Dept = "sales" | "factory" | "shipping" | "accounting" | "marketing";
export type Writer = (system: string, prompt: string) => Promise<string>;

const DEPT: Record<string, Dept> = {
  ขาย: "sales", ประสานโรงงาน: "factory", ประสานงาน: "factory", โรงงาน: "factory",
  จัดส่ง: "shipping", บัญชี: "accounting", การตลาด: "marketing",
};

function parse(raw: string) {
  const t = raw.trim();
  const post = t.match(/^(?:คิดโพสต์|ฝ่ายการตลาด)\s+([\s\S]+)$/);
  if (post) return { kind: "post" as const, topic: post[1].trim().slice(0, 1000) };
  const dept = t.match(/^ฝ่าย(ขาย|ประสานโรงงาน|ประสานงาน|โรงงาน|จัดส่ง|บัญชี|การตลาด)(?:\s[\s\S]*)?$/);
  if (dept) return { kind: "dept" as const, dept: DEPT[dept[1]], asked: /\s/.test(t) };
  if (t === "คิดโพสต์") return { kind: "dept" as const, dept: "marketing" as const, asked: false };
  // ต้องมีตัวเลข เพื่อไม่แย่งประโยคทั่วไป เช่น "จ่ายแล้วครับ"
  if (/^จ่าย.*\d/.test(t) && !t.includes("\n")) return { kind: "expense" as const, body: t.slice("จ่าย".length).trim() };
  const act = t.match(/^(อนุมัติ|แก้|ยกเลิก)\s*#?(\d+)(?:\s+([\s\S]+))?$/);
  if (act && !(act[1] !== "แก้" && act[3])) return { kind: "act" as const, action: act[1], ref: Number(act[2]), rest: act[3]?.trim() };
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
    jobCode: job ? job[0].toUpperCase().replace(/^PSS-?\s?/, "PSS-").replace(/\s*เพิ่ม$/, " เพิ่ม") : null,
    expense: {
      category: CATEGORY.find(([re]) => re.test(note))?.[1] ?? "other", amount, note,
      paidAt: new Date(now.getTime() - (yesterday ? 86_400_000 : 0)).toISOString(),
    },
  };
}

// ใช้เฉพาะราคาช่วง 5-19 ตัว งานจำนวนมากให้ทักแชท
const PRICES = COLLAR_GROUPS.map((g) => ({ names: g.names, price: g.prices[0] }));
const ALLOWED = new Set([...PRICES.map((p) => p.price), LONG_SLEEVE, PANTS, SOCKS, LOGO_3D, WOVEN_COLLAR, WOVEN_CUFF, ...Object.values(FABRICS), 0]);
const POST_RULES = [
  "คุณคือฝ่ายการตลาดของร้าน PUA SPORT สัตหีบ รับทำเสื้อกีฬาพิมพ์ลาย เขียนโพสต์ Facebook ภาษาไทยตามโจทย์ของเจ้าของร้าน",
  "รูปแบบ: แคปชันไม่เกิน 5 บรรทัด อ่านง่าย เป็นกันเอง จบด้วยชวนทักแชท แล้วเว้นบรรทัด ตามด้วยแฮชแท็กไม่เกิน 4 อัน",
  "ตอบเฉพาะข้อความที่โพสต์ได้เลย ห้ามมีคำอธิบาย ห้ามใช้ Markdown",
  "ห้ามแต่งรีวิว โปรโมชั่น ส่วนลด ของแถม ระยะเวลาผลิต หรือข้อมูลที่ไม่มีในนี้ ห้ามเอ่ยชื่อลูกค้า สโมสร หรือแบรนด์กีฬา",
  "ถ้าโจทย์ไม่ได้ขอราคา ไม่ต้องใส่ราคา ถ้าใส่ให้ใช้ราคาด้านล่างเท่านั้น เขียนว่าไม่รวมค่าส่ง และงาน 20 ตัวขึ้นไปเขียนว่า มีราคาพิเศษ ทักแชทสอบถาม",
  `สั่งขั้นต่ำ ${MIN_QTY} ตัว ใส่ชื่อและเบอร์ฟรี ออกแบบฟรี โทร ${SHOP_PHONE}`,
  `ราคาต่อตัว 5-19 ตัว: ${PRICES.map((p) => `${p.names.join(" ")} ${p.price} บาท`).join(" / ")}`,
].join("\n");

export function postWarnings(post: string): string[] {
  const out: string[] = [];
  const odd = [...post.matchAll(/(\d[\d,]*)\s*(?:บาท|฿|\.-)|฿\s*(\d[\d,]*)/g)].map((m) => m[1] ?? m[2]).filter((n) => !ALLOWED.has(Number(n.replace(/,/g, ""))));
  if (odd.length) out.push(`ตรวจราคา ${[...new Set(odd)].join(", ")} บาท ไม่ตรงกับราคาร้าน`);
  if (/ลด\s*\d|\d\s*%|ส่วนลด|แถม|โปรโมชั่น|โปรพิเศษ|ส่งฟรี/.test(post)) out.push("มีคำที่เป็นโปรโมชั่น ตรวจว่าร้านให้จริง");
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
    const posts = tasks.filter((t) => t.kind === "post");
    const done = briefs.filter((b) => ["shipped", "completed"].includes(b.status));
    return { shown: none, messages: [
      text([
        `${tag}ฝ่ายการตลาด`, posts.length ? `มีโพสต์รอตรวจ ${posts.length} โพสต์` : "ไม่มีโพสต์รอตรวจ",
        done.length ? `งานที่ส่งแล้ว ใช้ถ่ายรูปลงเพจได้ (ขอลูกค้าก่อน): ${names(done)}` : null,
        "", "สั่งร่างโพสต์ เช่น คิดโพสต์ เสื้อทีมฟุตบอลคอวี สั่ง 5 ตัวขึ้นไป",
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

/** รับข้อความจากเจ้าของ คืน false ถ้าไม่ใช่คำสั่งของระบบนี้ ให้บอทขายทำงานต่อ */
export async function handleOwner(
  raw: string, sourceId: string, s: Store,
  io: { reply: (m: Message[]) => Promise<void>; typing: () => Promise<unknown>; write: Writer; jobChanged: (jobId: string) => Promise<void> },
): Promise<boolean> {
  const p = parse(raw);
  const say = async (...ms: string[]) => { await io.reply(ms.map(text)); return true; };
  if (!p) return ownerCommand(raw, s, io.reply);
  const mode = await s.mode();
  if (mode === "off") {
    if (p.kind === "dept" || p.kind === "post") return say("ระบบอนุมัติปิดอยู่ พิมพ์ ระบบอนุมัติ ทดสอบ เพื่อลองก่อน");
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

  const draft = async (prompt: string) => {
    await io.typing();
    const post = (await io.write(POST_RULES, prompt)).trim().slice(0, 3000);
    if (!post) throw new Error("empty draft");
    return { text: post, warnings: postWarnings(post) };
  };
  const failed = (e: unknown) => {
    console.error("[approvals] draft", e instanceof Error ? e.message : e);
    return say("ฝ่ายการตลาดร่างโพสต์ไม่สำเร็จ ลองส่งใหม่อีกครั้ง");
  };

  if (p.kind === "post") {
    let d;
    try { d = await draft(`โจทย์: ${p.topic}`); } catch (e) { return failed(e); }
    const t = await s.addTask({ kind: "post", payload: { topic: p.topic, ...d } }, test, sourceId);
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
      if (found.length > 1) return say(`มีหลายงานชื่อ ${jobCode} พิมพ์ใหม่โดยใช้เลข SP: ${found.slice(0, 5).map(jobName).join(", ")}`);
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
  const what = t.kind === "expense" ? `รายจ่าย ${t.payload.note} ${baht(t.payload.amount)} บาท` : "โพสต์";

  if (p.action === "ยกเลิก" || (p.action === "แก้" && t.kind === "expense")) {
    await s.saveTask(t.id, { status: "cancelled" });
    return say(`${tag}ยกเลิก${what}แล้ว${t.kind === "expense" ? " ไม่ได้บันทึกอะไร ถ้าจะแก้ พิมพ์ จ่าย ใหม่ทั้งรายการ" : ""}`);
  }
  if (t.kind === "post") {
    if (p.action === "แก้") {
      if (!p.rest) return say(`บอกด้วยว่าให้แก้อะไร เช่น แก้ ${t.ref} ขอสั้นลง`);
      let d;
      try { d = await draft(`โจทย์: ${t.payload.topic}\n\nร่างเดิม:\n${t.payload.text}\n\nเจ้าของสั่งแก้: ${p.rest.slice(0, 500)}`); } catch (e) { return failed(e); }
      const payload = { topic: t.payload.topic, ...d };
      if (!(await s.saveTask(t.id, { payload }))) return say(`งานอนุมัติ ${t.ref} เพิ่งเปลี่ยนสถานะ ไม่ได้แก้`);
      await io.reply([text(d.text), cards([], test, s.siteUrl, [{ ...t, payload }])]);
      return true;
    }
    await s.saveTask(t.id, { status: "approved" });
    return say(`${tag}อนุมัติโพสต์แล้ว คัดลอกข้อความถัดไปไปโพสต์ที่เพจ ระบบไม่โพสต์ให้เอง`, t.payload.text);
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
