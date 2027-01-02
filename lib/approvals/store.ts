import "server-only";
// เชื่อมคิวอนุมัติเข้ากับฐานข้อมูลและ LINE
import { createServiceClient } from "@/lib/supabase/server";
import { pushLineMessage } from "@/lib/line/client";
import { CUSTOMER_NOTICE_STATUSES } from "@/lib/constants";
import { sendStatusNotificationToCustomer } from "@/lib/jobs/notifications";
import type { JobStatus } from "@/lib/types/database";
import { summarizeJobPayments } from "@/lib/jobs/payment-status";
import { generateText } from "@/lib/ai/generate";
import type { CeoChat, CeoTurn } from "./ceo";
import { announceReady, bangkokDate, meeting, type JobBrief, type JobFacts, type Message, type Mode, type Row, type Store, type Task } from "./core";

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

type Money = {
  sale_price: number; discount: number; customer_shipping_fee: number; payments: { type: string; amount: number }[];
};
type BriefRow = Money & {
  job_code: string; job_label: string | null; status: string; quantity: number; due_date: string | null;
  cost: number; factory_cost_paid_at: string | null;
};
type FactsRow = BriefRow & {
  id: string; delivery_method: string | null; delivery_address: string | null; sheet_url: string | null;
  received_check_at: string | null; production_options: string[] | null;
  customers: { name: string } | null;
  job_items: { name: string | null; number: string | null; size: string | null; note: string | null; item_type: string | null; quantity: number | null }[];
  job_line_items: { product_type: string | null; collar_type: string | null; description: string | null; quantity: number; position: number }[];
  mockups: { id: string; status: string; version: number }[];
  factory_jobs: { portal_token: string | null }[];
  expenses: { category: string; amount: number }[];
};
type ApprovalRow = {
  id: string; ref: number; job_id: string; gate: Row["gate"]; status: Row["status"];
  shown_key: string | null; shown_complete: boolean; core_key: string | null; reason: string | null;
};

const TASK = "id, ref, kind, payload, status";
const BRIEF = "job_code, job_label, status, quantity, due_date, sale_price, discount, customer_shipping_fee, cost, factory_cost_paid_at, payments(type, amount)";

function toBrief(r: BriefRow): JobBrief {
  const { net, paid } = summarizeJobPayments(r, r.payments);
  return {
    code: r.job_code, label: r.job_label?.trim() || null, status: r.status, quantity: r.quantity, dueDate: r.due_date,
    net, paid, cost: Number(r.cost), factoryPaid: !!r.factory_cost_paid_at,
  };
}

function toFacts(r: FactsRow): JobFacts {
  const items = r.job_items;
  // ถุงเท้าสั่งแยกเป็นคู่ ไม่นับเป็นจำนวนเสื้อและไม่ต้องมีไซส์
  const shirts = items.filter((i) => i.item_type?.trim() !== "ถุงเท้า");
  const mockup = r.mockups.filter((m) => m.status === "approved").sort((a, b) => b.version - a.version)[0];
  return {
    ...toBrief(r), id: r.id, customer: r.customers?.name ?? "-", shippingFee: Number(r.customer_shipping_fee),
    deliveryMethod: r.delivery_method?.trim() || null, address: r.delivery_address?.trim() || null, sheetUrl: r.sheet_url?.trim() || null,
    roster: {
      rows: items.length,
      qty: shirts.reduce((n, i) => n + (i.quantity ?? 1), 0),
      noSize: shirts.filter((i) => !i.size?.trim()).length,
      sig: items.map((i) => [i.name, i.number, i.size, i.item_type, i.quantity, i.note].join("|")).sort().join("\n"),
    },
    approvedMockupId: mockup?.id ?? null, receivedChecked: !!r.received_check_at,
    options: r.production_options ?? [],
    expenses: r.expenses.filter((e) => e.category !== "factory").map((e) => ({ category: e.category, amount: Number(e.amount) })),
    lines: [...r.job_line_items].sort((a, b) => a.position - b.position).filter((l) => l.quantity > 0)
      .map((l) => `${[l.product_type, l.collar_type, l.description].filter((x) => x?.trim()).join(" ") || "เสื้อ"} ${l.quantity} ตัว`),
    portalToken: r.factory_jobs.find((f) => f.portal_token)?.portal_token ?? null,
  };
}

const STAGE: Record<string, string> = {
  selling: "กำลังคุยขาย", designing: "รอเจ้าของออกแบบ", design_review: "ลูกค้ากำลังดูแบบ",
  awaiting_deposit: "รอลูกค้าโอนมัดจำ", slip_sent: "ส่งสลิปแล้ว รอเจ้าของเช็กเงิน", deposit_paid: "มัดจำแล้ว",
};

export function createStore(): Store {
  const db = createServiceClient();
  return {
    async mode() {
      // ก่อนรัน migration 0045 ยังไม่มีคอลัมน์นี้ ให้ถือว่าปิด
      const row = must(await db.from("chat_bot_settings").select("*").eq("id", 1).maybeSingle()) as { approvals_mode?: Mode } | null;
      return row?.approvals_mode ?? "off";
    },
    async setMode(mode) {
      must(await db.from("job_approvals").delete().eq("is_test", true).select("id"));
      must(await db.from("owner_tasks").delete().eq("is_test", true).select("id"));
      must(await db.from("chat_bot_settings").update({ approvals_mode: mode } as never).eq("id", 1).select("id"));
    },
    async jobs(statuses) {
      const rows = must(await db.from("jobs").select(`id, ${BRIEF}, delivery_method, delivery_address, sheet_url, received_check_at, production_options,
        customers(name), job_items(name, number, size, note, item_type, quantity),
        job_line_items(product_type, collar_type, description, quantity, position),
        mockups(id, status, version), factory_jobs(portal_token), expenses(category, amount)`).in("status", statuses as never));
      return ((rows ?? []) as unknown as FactsRow[]).map(toFacts);
    },
    async briefs() {
      const rows = must(await db.from("jobs").select(BRIEF).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1000));
      return ((rows ?? []) as unknown as BriefRow[]).map(toBrief);
    },
    async sales() {
      const rows = (must(await db.from("chat_conversations").select("ref, mode, stage, last_alert_at, external_id, pending, design_since, display_name, order_data").order("updated_at", { ascending: false })) ?? []) as unknown as
        { mode: string; stage: string; last_alert_at: string | null; external_id: string; ref: number; pending: { q: string }[] | null;
          design_since: string | null; display_name: string | null; order_data: { team_name?: string } | null }[];
      const s = must(await db.from("chat_bot_settings").select("owner_line_ids").eq("id", 1).maybeSingle()) as { owner_line_ids: string[] } | null;
      const real = rows.filter((r) => !s?.owner_line_ids.includes(r.external_id)); // ไม่นับแชทที่เจ้าของใช้ทดสอบ
      return {
        waitingReply: real.filter((r) => r.pending?.length || (r.mode === "human" && r.last_alert_at)).length,
        designs: real.filter((r) => r.stage === "designing").map((r) => {
          const h = r.design_since ? Math.floor((Date.now() - Date.parse(r.design_since)) / 3600_000) : null;
          return `#${r.ref} ${r.order_data?.team_name || r.display_name || "ลูกค้า"}${h === null ? "" : h < 48 ? ` รอ ${h} ชม.` : ` รอ ${Math.floor(h / 24)} วัน`}`;
        }),
        chats: real.slice(0, 30).map((r) => `#${r.ref} ${r.order_data?.team_name || r.display_name || "ลูกค้า"} ${STAGE[r.stage] ?? r.stage}${r.mode === "human" ? " (เจ้าของคุยเอง)" : ""}`),
        questions: real.flatMap((r) => (r.pending ?? []).map((p) => `#${r.ref} ${p.q}`)),
        designing: real.filter((r) => r.stage === "designing").length,
        slips: real.filter((r) => r.stage === "slip_sent").length,
      };
    },
    async rows(test) {
      const rows = (must(await db.from("job_approvals").select("*").eq("is_test", test)) ?? []) as unknown as ApprovalRow[];
      return rows.map((r) => ({
        id: r.id, ref: r.ref, jobId: r.job_id, gate: r.gate, status: r.status,
        shownKey: r.shown_key, shownComplete: r.shown_complete, coreKey: r.core_key, reason: r.reason,
      }));
    },
    async create(jobId, gate, test) {
      const { error } = await db.from("job_approvals").insert({ job_id: jobId, gate, is_test: test } as never);
      if (error && error.code !== "23505") throw new Error(error.message); // 23505 = อีกคำขอสร้างไปก่อนแล้ว
    },
    async update(id, from, p) {
      const now = new Date().toISOString();
      const patch: Record<string, unknown> = { updated_at: now };
      if (p.status !== undefined) { patch.status = p.status; patch.decided_at = p.status === "approved" || p.status === "sent_back" ? now : null; }
      if (p.shownKey !== undefined) patch.shown_key = p.shownKey;
      if (p.shownComplete !== undefined) patch.shown_complete = p.shownComplete;
      if (p.coreKey !== undefined) patch.core_key = p.coreKey;
      if (p.reason !== undefined) patch.reason = p.reason;
      const rows = must(await db.from("job_approvals").update(patch as never).eq("id", id).eq("status", from).select("id"));
      return (rows ?? []).length > 0;
    },
    async timeline(jobId, description) {
      const { error } = await db.from("job_timeline").insert({ job_id: jobId, event_type: "ceo_approval", description } as never);
      if (error) console.error("[approvals] timeline", error.message);
    },
    async tasks(test) {
      return (must(await db.from("owner_tasks").select(TASK).eq("is_test", test).eq("status", "pending").order("ref")) ?? []) as unknown as Task[];
    },
    async task(ref, test) {
      return must(await db.from("owner_tasks").select(TASK).eq("is_test", test).eq("ref", ref).maybeSingle()) as unknown as Task | null;
    },
    async addTask(t, test, sourceId) {
      const { data, error } = await db.from("owner_tasks").insert({ kind: t.kind, payload: t.payload, is_test: test, source_id: sourceId } as never).select(TASK).single();
      if (error?.code === "23505") return null;
      if (error) throw new Error(error.message);
      return data as unknown as Task;
    },
    async saveTask(id, p) {
      const patch = { ...p, ...(p.status ? { decided_at: new Date().toISOString() } : {}) };
      const rows = must(await db.from("owner_tasks").update(patch as never).eq("id", id).eq("status", "pending").select("id"));
      return (rows ?? []).length > 0;
    },
    async reopenTask(id) {
      must(await db.from("owner_tasks").update({ status: "pending", decided_at: null } as never).eq("id", id).eq("status", "approved").select("id"));
    },
    async recordExpense(id, e) {
      // ใช้ id ของเรื่องเป็น id ของรายจ่าย กดซ้ำหรือล้มกลางทางจึงไม่ลงซ้ำ
      const exists = must(await db.from("expenses").select("id").eq("id", id).maybeSingle());
      const factory = e.category === "factory" && e.jobId;
      if (!exists) {
        if (factory) {
          const job = must(await db.from("jobs").select("factory_cost_paid_at").eq("id", e.jobId!).maybeSingle()) as { factory_cost_paid_at: string | null } | null;
          if (job?.factory_cost_paid_at) return "already_paid";
        }
        const { error } = await db.from("expenses").insert({
          id, category: e.category, amount: e.amount, paid_at: e.paidAt, job_id: e.jobId,
          // ป้ายเดียวกับปุ่มในเว็บ เพื่อให้กดยกเลิกการจ่ายในเว็บแล้วรายการนี้ถูกลบด้วย
          note: factory ? `[ค่าผลิตอัตโนมัติ] ${e.note}` : e.note,
        } as never);
        if (error && error.code !== "23505") throw new Error(error.message);
      }
      if (factory) must(await db.from("jobs").update({ factory_cost_paid_at: e.paidAt } as never).eq("id", e.jobId!).is("factory_cost_paid_at", null).select("id"));
      return "ok";
    },
    async findJobs(code) {
      const rows = (must(await db.from("jobs").select("id, job_code, job_label, status, cost, factory_cost_paid_at").neq("status", "cancelled")
        .ilike(code.startsWith("SP") ? "job_code" : "job_label", code)) ?? []) as unknown as
        { id: string; job_code: string; job_label: string | null; status: string; cost: number; factory_cost_paid_at: string | null }[];
      return rows.map((j) => ({ id: j.id, code: j.job_code, label: j.job_label?.trim() || null, status: j.status, cost: Number(j.cost), factoryPaid: !!j.factory_cost_paid_at }));
    },
    async monthMoney() {
      const from = `${bangkokDate(new Date()).slice(0, 7)}-01T00:00:00+07:00`;
      const pays = (must(await db.from("payments").select("type, amount").gte("paid_at", from)) ?? []) as unknown as { type: string; amount: number }[];
      const exps = (must(await db.from("expenses").select("category, amount").gte("paid_at", from)) ?? []) as unknown as { category: string; amount: number }[];
      const by = new Map<string, number>();
      for (const e of exps) by.set(e.category, (by.get(e.category) ?? 0) + Number(e.amount));
      return {
        income: pays.reduce((n, p) => n + (p.type === "refund" ? -1 : 1) * Number(p.amount), 0),
        spent: [...by].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
      };
    },
    async statusInfo(jobId) {
      const job = must(await db.from("jobs").select("sample_status, customer_id").eq("id", jobId).single()) as unknown as { sample_status: string; customer_id: string };
      const line = must(await db.from("customer_channels").select("id").eq("customer_id", job.customer_id).eq("channel_type", "line_oa").not("external_id", "is", null).limit(1));
      return { sampleApproved: job.sample_status === "approved", customerLine: (line ?? []).length > 0 };
    },
    async setStatus(jobId, from, to) {
      const rows = must(await db.from("jobs").update({ status: to } as never).eq("id", jobId).eq("status", from as never).select("id"));
      return (rows ?? []).length > 0;
    },
    now: () => new Date(),
    siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, ""),
  };
}

export async function writePost(system: string, prompt: string): Promise<string> {
  const r = await generateText({ system, prompt, maxTokens: 2048, temperature: 0.7, prefer: "anthropic", deadline: Date.now() + 36_000 });
  if (!r.ok) throw new Error(r.error);
  return r.text;
}

/** แชทของ CEO เก็บใน chat_messages ด้วย kind = ceo แยกจากแชทลองเป็นลูกค้า */
export function createCeoChat(convId: string, lineUserId: string): CeoChat {
  const db = createServiceClient();
  return {
    async history() {
      const rows = (must(await db.from("chat_messages").select("role, body").eq("conversation_id", convId).eq("kind", "ceo")
        .order("seq", { ascending: false }).limit(16)) ?? []) as { role: string; body: string }[];
      const turns: CeoTurn[] = [];
      for (const r of rows.reverse()) {
        const role = r.role === "owner" ? "user" as const : "assistant" as const;
        const last = turns.at(-1);
        if (last?.role === role) last.text += `\n${r.body}`;
        else if (last || role === "user") turns.push({ role, text: r.body });
      }
      return turns;
    },
    async save(body) {
      must(await db.from("chat_messages").insert({ conversation_id: convId, role: "bot", kind: "ceo", body } as never).select("seq"));
    },
    async notices() {
      const from = new Date(Date.now() - 24 * 3600_000).toISOString();
      const rows = (must(await db.from("notifications").select("payload, created_at").eq("payload->>user_id", lineUserId).eq("status", "sent")
        .gte("created_at", from).order("created_at", { ascending: false }).limit(3)) ?? []) as unknown as { payload: { text?: string }; created_at: string }[];
      return rows.reverse().map((r) => `[${new Date(r.created_at).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })}] ${(r.payload.text ?? "").slice(0, 1200)}`);
    },
    async ask(system, turns, jsonSchema) {
      // เผื่อเวลาให้คำสั่งที่ตามมา เช่น ร่างโพสต์ ก่อน Vercel ตัดที่ 60 วินาที
      const r = await generateText({ system, messages: turns, jsonSchema, maxTokens: 2048, temperature: 0.3, prefer: "anthropic", deadline: Date.now() + 17_000 });
      if (!r.ok) throw new Error(r.error);
      return r.text;
    },
  };
}

export async function ownerIds(): Promise<string[]> {
  const row = must(await createServiceClient().from("chat_bot_settings").select("owner_line_ids").eq("id", 1).maybeSingle()) as { owner_line_ids: string[] } | null;
  return row?.owner_line_ids ?? [];
}

async function pushOwners(messages: Message[], template: string): Promise<boolean> {
  const db = createServiceClient();
  let ok = false;
  for (const id of await ownerIds()) {
    const r = await pushLineMessage(id, messages);
    ok ||= r.ok;
    if (!r.ok) console.error("[approvals] push", r.status, r.error);
    await db.from("notifications").insert({
      customer_id: null, channel: "line_oa", template,
      payload: { user_id: id, text: messages.map((m) => (m.type === "text" ? m.text : m.altText)).join("\n") },
      status: r.ok ? "sent" : "failed", sent_at: r.ok ? new Date().toISOString() : null,
    } as never);
  }
  return ok;
}

/** เรียกหลังบันทึกข้อมูลงาน ระบบอนุมัติพังต้องไม่กระทบการบันทึก */
export async function notifyApprovals(jobId: string): Promise<void> {
  try {
    await announceReady(createStore(), jobId, (m) => pushOwners(m, "approval_request"));
  } catch (e) {
    console.error("[approvals]", e instanceof Error ? e.message : e);
  }
}

/** หลังเจ้าของเปลี่ยนสถานะจาก LINE ให้เกิดสิ่งเดียวกับที่เปลี่ยนในเว็บ */
export async function statusChanged(jobId: string, to: string): Promise<void> {
  if (CUSTOMER_NOTICE_STATUSES.includes(to as JobStatus)) {
    await sendStatusNotificationToCustomer(jobId, to as JobStatus).catch((e) => console.error("[approvals] status notice", e));
  }
  await notifyApprovals(jobId);
}

/** ส่งประชุมทีมตอนเช้า คืนรายชื่อ LINE ที่ได้รับแล้ว เพื่อไม่ส่งสรุปแบบเดิมซ้ำ */
export async function sendMorningMeeting(): Promise<string[]> {
  try {
    const s = createStore();
    if ((await s.mode()) !== "on") return [];
    const m = await meeting(s, false);
    if (!(await pushOwners(m.messages, "team_meeting"))) return [];
    await m.shown();
    return await ownerIds();
  } catch (e) {
    console.error("[approvals] meeting", e instanceof Error ? e.message : e);
    return [];
  }
}
