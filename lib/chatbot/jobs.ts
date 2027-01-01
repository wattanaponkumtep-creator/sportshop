// งานใน SportShop ที่เดินตามแชท: เปิดงานตอนลูกค้าสั่งออกแบบ แล้วใช้งานเดิมจนรับมัดจำ
// ยังไม่ใส่ราคาขายจนลูกค้าอนุมัติแบบ ยอดค้างเก็บจึงไม่รวมงานที่ลูกค้าอาจไม่ทำต่อ
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Conversation, JobEvent, JobRef } from "./engine";
import { baht, type Quote } from "./order";

/** ขั้นที่แชทยังเป็นคนเดินงานได้ เลยจากนี้เจ้าของเดินเองแล้ว ห้ามดึงกลับ */
const EARLY = ["received", "designing", "awaiting_approval"];
type JobRow = { id: string; job_code: string; status: string; sale_price: number; note: string | null };
type Result<T> = { data: T; error: { message: string } | null };

function must<T>(r: Result<T>): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export function createJobs(client: unknown, pathOf: (url: string) => string | null) {
  const db = client as SupabaseClient;
  const log = async (jobId: string, event_type: string, description: string) =>
    must(await db.from("job_timeline").insert({ job_id: jobId, event_type, description }).select("id"));
  const setEarly = async (jobId: string, patch: Record<string, unknown>) =>
    must(await db.from("jobs").update(patch).eq("id", jobId).in("status", EARLY).select("id")) as { id: string }[];

  async function linked(quotationId: string): Promise<JobRow | null> {
    const q = must(await db.from("quotations").select("converted_job_id").eq("id", quotationId).maybeSingle()) as { converted_job_id: string | null } | null;
    if (!q?.converted_job_id) return null;
    return must(await db.from("jobs").select("id, job_code, status, sale_price, note").eq("id", q.converted_job_id).maybeSingle()) as JobRow | null;
  }

  /** ลูกค้าเดิมดูจากเบอร์โทรเท่านั้น ชื่อทีมซ้ำกันได้ */
  async function customer(c: Conversation): Promise<string> {
    const phone = c.order.phone.replace(/\D/g, "");
    if (phone) {
      const rows = must(await db.from("customers").select("id, phone").not("phone", "is", null).limit(5000)) as { id: string; phone: string }[];
      const old = rows.find((r) => r.phone.replace(/\D/g, "") === phone);
      if (old) return old.id;
    }
    const row = must(await db.from("customers").insert({
      name: c.order.team_name || c.order.contact_name || c.name || `ลูกค้าแชท #${c.ref}`,
      phone: c.order.phone || null, primary_channel: c.channel === "line" ? "line_oa" : "fb_page",
    }).select("id").single()) as { id: string };
    return row.id;
  }

  async function open(quotationId: string, quoteCode: string, c: Conversation, q: Quote): Promise<JobRef | null> {
    try {
      const o = c.order;
      const values = {
        product_type: o.items.length === 1 ? q.lines[0].label : `เสื้อพิมพ์ลาย ${o.items.length} แบบ`,
        quantity: q.shirtQty,
        due_date: /^\d{4}-\d{2}-\d{2}$/.test(o.needed_by) ? o.needed_by : null,
        status: "designing",
      };
      const old = await linked(quotationId);
      if (old) {
        const moved = await setEarly(old.id, { ...values, note: [old.note, `ลูกค้าแก้ออเดอร์: ${values.product_type} ${q.shirtQty} ตัว`].filter(Boolean).join("\n") });
        return { id: old.id, code: old.job_code, note: moved.length ? undefined : "งานนี้เดินไปแล้ว จำนวนและวันในเว็บต้องแก้เอง" };
      }
      const row = must(await db.from("jobs").insert({
        ...values, customer_id: await customer(c),
        // โรงงานเห็นช่องนี้ในหน้าของโรงงาน ห้ามใส่ราคา ชื่อผู้สั่ง หรือเบอร์
        note: [`สั่งผ่าน ${c.channel === "line" ? "LINE OA" : "Facebook"} (#${c.ref}) ใบเสนอราคา ${quoteCode}`, `แบบ: ${o.design_brief}`].filter(Boolean).join("\n"),
      }).select("id, job_code").single()) as { id: string; job_code: string };
      must(await db.from("quotations").update({ converted_job_id: row.id }).eq("id", quotationId).select("id"));
      return { id: row.id, code: row.job_code };
    } catch (e) {
      console.error("[chatbot] open job", e instanceof Error ? e.message : e);
      return null;
    }
  }

  async function apply(quotationId: string, j: JobRow, e: JobEvent): Promise<string | undefined> {
    const mockups = async (status: string) =>
      must(await db.from("mockups").select("id, version, status").eq("job_id", j.id).eq("status", status).order("version", { ascending: false })) as { id: string; version: number }[];
    switch (e.type) {
      case "design_sent": {
        const paths = e.images.map((i) => pathOf(i.url)).filter((p): p is string => !!p);
        if (paths.length) {
          const last = must(await db.from("mockups").select("version").eq("job_id", j.id).order("version", { ascending: false }).limit(1).maybeSingle()) as { version: number } | null;
          const old = await mockups("awaiting_approval");
          if (old.length) must(await db.from("mockups").update({ status: "rejected", decision_note: "ส่งแบบใหม่แทน" }).in("id", old.map((m) => m.id)).select("id"));
          const version = (last?.version ?? 0) + 1;
          must(await db.from("mockups").insert({ job_id: j.id, version, storage_paths: paths, status: "awaiting_approval" }).select("id"));
          await log(j.id, "mockup_sent", `ส่ง Mockup v${version} ให้ลูกค้าในแชท`);
        }
        await setEarly(j.id, { status: "awaiting_approval" });
        return paths.length ? undefined : "ยังไม่มีรูปแบบในงาน เพิ่มในเว็บ SportShop ด้วยครับ";
      }
      case "design_changes": {
        const open = await mockups("awaiting_approval");
        if (open.length) must(await db.from("mockups").update({ status: "rejected", decision_note: e.note, decided_at: new Date().toISOString() }).in("id", open.map((m) => m.id)).select("id"));
        await setEarly(j.id, { status: "designing" });
        await log(j.id, "mockup_decision", `ลูกค้าขอแก้แบบ: ${e.note}`);
        return;
      }
      case "approved": {
        const [m] = await mockups("awaiting_approval");
        if (m) must(await db.from("mockups").update({
          status: "approved", decided_at: new Date().toISOString(), decided_by_name: "ลูกค้า (ยืนยันทางแชท)", decision_note: "ลูกค้าอนุมัติแบบในแชท",
        }).eq("id", m.id).select("id"));
        // ถ้าเจ้าของใส่ราคาเองไว้แล้วไม่ทับ
        const priced = Number(j.sale_price) > 0;
        if (!priced) must(await db.from("jobs").update({ sale_price: e.total }).eq("id", j.id).select("id"));
        must(await db.from("quotations").update({ status: "converted" }).eq("id", quotationId).select("id"));
        await log(j.id, "mockup_decision", `ลูกค้าอนุมัติแบบในแชท ยอด ${baht(e.total)} บาท`);
        return [
          !m && "ไม่มีรูปแบบในงาน เพิ่มและกดอนุมัติแทนลูกค้าในเว็บด้วยครับ",
          priced && Number(j.sale_price) !== e.total && `ราคาในงานคือ ${baht(Number(j.sale_price))} บาท ไม่ตรงกับที่แจ้งลูกค้า`,
        ].filter(Boolean).join("\n") || undefined;
      }
      case "deposit": {
        const paid = must(await db.from("payments").select("id").eq("job_id", j.id).limit(1)) as unknown[];
        if (!paid.length) {
          must(await db.from("payments").insert({ job_id: j.id, type: "deposit", amount: e.amount, note: "เจ้าของยืนยันเงินเข้าทาง LINE" }).select("id"));
          await log(j.id, "payment", `รับมัดจำ ${baht(e.amount)} บาท (เจ้าของยืนยันทาง LINE)`);
        }
        await setEarly(j.id, { status: "sent_to_factory" });
        return paid.length ? "ในงานมีรายการรับเงินอยู่แล้ว จึงไม่ลงมัดจำซ้ำ" : `ลงรับมัดจำ ${baht(e.amount)} บาทแล้ว ถ้ายอดโอนจริงไม่ตรง แก้ในเว็บครับ`;
      }
      case "dropped": {
        const moved = await setEarly(j.id, { status: "cancelled" });
        if (!moved.length) return `งาน ${j.job_code} เดินไปแล้ว จึงไม่ได้ยกเลิก เช็กในเว็บครับ`;
        must(await db.from("quotations").update({ status: "cancelled" }).eq("id", quotationId).select("id"));
        return;
      }
    }
  }

  async function track(quotationId: string, e: JobEvent): Promise<JobRef | null> {
    try {
      const j = await linked(quotationId);
      if (!j) return null;
      return { id: j.id, code: j.job_code, note: await apply(quotationId, j, e) };
    } catch (err) {
      console.error("[chatbot] job", e.type, err instanceof Error ? err.message : err);
      return null;
    }
  }
  return { open, track };
}
