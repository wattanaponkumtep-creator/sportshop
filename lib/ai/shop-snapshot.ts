import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getReportData } from "@/lib/reports/queries";
import { getCashPosition } from "@/lib/reports/cash-position";
import { getPricingConfig } from "@/lib/pricing/data";
import { JOB_STATUS_LABEL, PRIORITY_LABEL, SHIPMENT_STATUS_LABEL } from "@/lib/constants";
import type { JobStatus, PriorityLevel, ShipmentStatus } from "@/lib/types/database";

const baht = (n: number) => "฿" + Math.round(Number(n) || 0).toLocaleString("en-US");

function nowBangkok(): string {
  return new Date().toLocaleString("th-TH", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  });
}

function todayBangkokISO(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }); // YYYY-MM-DD
}

/** แปลงวันกำหนดส่งเป็นข้อความ + บอกว่าเลย/ใกล้ถึงกี่วัน */
function fmtDue(due: string | null): string {
  if (!due) return "ไม่กำหนด";
  const label = new Date(due + "T00:00:00Z").toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const days = Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(todayBangkokISO() + "T00:00:00Z")) / 86_400_000);
  if (days < 0) return `${label} (เลย ${-days} วัน)`;
  if (days === 0) return `${label} (วันนี้)`;
  if (days <= 7) return `${label} (อีก ${days} วัน)`;
  return label;
}

function nameOf(rel: { name: string } | { name: string }[] | null | undefined): string {
  const c = Array.isArray(rel) ? rel[0] : rel;
  return c?.name ?? "—";
}

type ActiveJobRow = {
  id: string;
  job_code: string;
  job_label: string | null;
  status: JobStatus;
  priority: PriorityLevel;
  quantity: number;
  sale_price: number;
  discount: number;
  customer_shipping_fee: number;
  due_date: string | null;
  assignee: string | null;
  customers: { name: string } | { name: string }[] | null;
};

type ShipmentRow = {
  carrier: string | null;
  tracking_no: string | null;
  status: ShipmentStatus;
  shipped_at: string | null;
  jobs:
    | { job_code: string; job_label: string | null; customers: { name: string } | { name: string }[] | null }
    | { job_code: string; job_label: string | null; customers: { name: string } | { name: string }[] | null }[]
    | null;
};

const MAX_JOBS = 25;

/**
 * สร้าง "สรุปข้อมูลร้านล่าสุด" แบบย่อ ส่งให้ AI เป็น context
 * ดึงสดจาก DB ทุกครั้งที่ถาม — ตัวเลขจึงเป็นปัจจุบันเสมอ
 */
export async function buildShopSnapshot(): Promise<string> {
  const supabase = await createClient();

  const [report, cash, pricing, jobsRes, shipRes] = await Promise.all([
    getReportData(),
    getCashPosition(),
    getPricingConfig({ activeOnly: true }).catch(() => null),
    supabase
      .from("jobs")
      .select(
        "id, job_code, job_label, status, priority, quantity, sale_price, discount, customer_shipping_fee, due_date, assignee, customers(name)",
      )
      .not("status", "in", "(completed,cancelled)")
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(80),
    supabase
      .from("shipments")
      .select("carrier, tracking_no, status, shipped_at, jobs(job_code, job_label, customers(name))")
      .in("status", ["preparing", "shipped", "in_transit"])
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const activeJobs = (jobsRes.data ?? []) as unknown as ActiveJobRow[];
  const shipments = (shipRes.data ?? []) as unknown as ShipmentRow[];

  // ยอดที่จ่ายแล้วต่องาน (สำหรับคำนวณยอดค้างเก็บรายงาน)
  const paidByJob = new Map<string, number>();
  const ids = activeJobs.map((j) => j.id);
  if (ids.length) {
    const { data: pays } = await supabase.from("payments").select("job_id, type, amount").in("job_id", ids);
    for (const p of (pays ?? []) as { job_id: string; type: string; amount: number }[]) {
      paidByJob.set(p.job_id, (paidByJob.get(p.job_id) ?? 0) + (p.type === "refund" ? -Number(p.amount) : Number(p.amount)));
    }
  }

  const L: string[] = [];
  L.push(`=== ข้อมูลร้าน PUA SPORT (อัปเดต ${nowBangkok()}) ===`);

  // ---------- เงินสด ----------
  L.push("", "【เงินสด / สภาพคล่อง】");
  if (cash.liveBalance != null) {
    L.push(`- เงินในบัญชีตอนนี้ (ประมาณ): ${baht(cash.liveBalance)}`);
  } else {
    L.push(`- เงินสดในระบบ (รับ−จ่ายที่บันทึก): ${baht(cash.cashOnHand)} (ยังไม่ได้ตั้งยอดบัญชีจริง)`);
  }
  L.push(`- ต้องสำรองจ่ายโรงงาน (งานกำลังผลิต ยังไม่จ่าย): ${baht(cash.factoryPayable)} (${cash.factoryPayableCount} งาน)`);
  L.push(`- ลูกค้ายังค้างจ่ายรวม (คาดว่าจะเก็บได้): ${baht(cash.outstandingReceivable)}`);
  L.push(`- กำไรที่ถอนออกมาใช้ได้ตอนนี้: ${baht(cash.withdrawableNow)} (กำไรจบวงจร ${baht(cash.realizedProfit)} จาก ${cash.realizedCount} งาน)`);
  L.push(`- กำไรที่ยังจมเป็นทุนหมุน: ${baht(cash.tiedUpAsCapital)}`);

  // ---------- ยอดขาย ----------
  const tm = report.thisMonth;
  const lm = report.lastMonth;
  L.push("", "【ยอดขาย / กำไร】");
  L.push(`- เดือนนี้ (${tm.label}): รายได้ ${baht(tm.revenue)}, กำไร ${baht(tm.profit)}, งานปิด ${tm.closedCount}, งานใหม่ ${tm.newCount}, เงินสดเข้า ${baht(tm.cashIn)}`);
  L.push(`- เดือนก่อน (${lm.label}): รายได้ ${baht(lm.revenue)}, กำไร ${baht(lm.profit)}, งานปิด ${lm.closedCount}`);
  L.push(`- ตั้งแต่ต้นปี: รายได้ ${baht(report.ytd.revenue)}, กำไร ${baht(report.ytd.profit)}, งานปิด ${report.ytd.closedCount}`);
  L.push(`- มัดจำที่รับเดือนนี้: ${baht(report.depositsThisMonth)}`);

  // ---------- งานในระบบ (ภาพรวม) ----------
  L.push("", "【งานในระบบ (ภาพรวม)】");
  L.push(`- งานที่กำลังทำ (ยังไม่ปิด): ${report.operations.activeJobs} งาน · เลยกำหนดส่งแล้ว: ${report.overdueCount} งาน`);
  const activeStat = (Object.entries(report.statusDistribution) as [JobStatus, number][])
    .filter(([s, n]) => n > 0 && s !== "completed" && s !== "cancelled")
    .map(([s, n]) => `${JOB_STATUS_LABEL[s]} ${n}`);
  if (activeStat.length) L.push(`- แยกตามสถานะ: ${activeStat.join(" · ")}`);
  L.push(`- อัตราปิดงานสำเร็จ (ปีนี้): ${report.operations.completionRate.toFixed(0)}% · เฉลี่ยผลิต ${report.operations.avgProductionDays.toFixed(0)} วัน · ยกเลิกปีนี้ ${report.operations.cancelledYtd} งาน`);

  // ---------- งานรายตัว ----------
  L.push("", `【งานรายตัว (กำลังทำ ${activeJobs.length} งาน — เรียงตามกำหนดส่ง)】`);
  if (activeJobs.length === 0) {
    L.push("- ไม่มีงานที่กำลังทำ");
  } else {
    for (const j of activeJobs.slice(0, MAX_JOBS)) {
      const net = Math.max(0, Number(j.sale_price ?? 0) - Number(j.discount ?? 0)) + Number(j.customer_shipping_fee ?? 0);
      const out = Math.max(0, net - (paidByJob.get(j.id) ?? 0));
      const title = j.job_label ? `${j.job_label} / ${nameOf(j.customers)}` : nameOf(j.customers);
      const rush = j.priority !== "normal" ? ` · ⚠️${PRIORITY_LABEL[j.priority]}` : "";
      const who = j.assignee ? ` · ดูแลโดย ${j.assignee}` : "";
      L.push(
        `• [${j.job_code}] ${title} — ${JOB_STATUS_LABEL[j.status]} · กำหนด ${fmtDue(j.due_date)} · ${j.quantity} ตัว · ยอด ${baht(net)} ค้าง ${baht(out)}${rush}${who}`,
      );
    }
    if (activeJobs.length > MAX_JOBS) L.push(`… และอีก ${activeJobs.length - MAX_JOBS} งาน (ดูทั้งหมดที่หน้า /jobs)`);
  }

  // ---------- รายการนัดส่ง ----------
  const today = todayBangkokISO();
  const overdue = activeJobs.filter((j) => j.due_date && j.due_date < today);
  const within7 = activeJobs.filter((j) => {
    if (!j.due_date || j.due_date < today) return false;
    const days = Math.round((Date.parse(j.due_date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000);
    return days <= 7;
  });

  L.push("", "【รายการนัดส่ง (กำหนดส่ง)】");
  if (overdue.length) {
    L.push(`- ⚠️ เลยกำหนดแล้ว ${overdue.length} งาน: ` + overdue.map((j) => `[${j.job_code}] ${fmtDue(j.due_date)}`).join(", "));
  } else {
    L.push("- ไม่มีงานเลยกำหนด");
  }
  if (within7.length) {
    L.push(`- ⏰ ครบกำหนดใน 7 วัน ${within7.length} งาน: ` + within7.map((j) => `[${j.job_code}] ${fmtDue(j.due_date)}`).join(", "));
  }

  // การจัดส่งที่เปิดอยู่จริง (มีบันทึกการส่งแล้ว)
  if (shipments.length) {
    L.push("- 🚚 การจัดส่งที่กำลังดำเนินการ:");
    for (const s of shipments) {
      const job = Array.isArray(s.jobs) ? s.jobs[0] : s.jobs;
      const jobLabel = job ? `[${job.job_code}] ${job.job_label ?? nameOf(job.customers)}` : "—";
      const carrier = s.carrier ? ` · ${s.carrier}` : "";
      const track = s.tracking_no ? ` · เลขพัสดุ ${s.tracking_no}` : "";
      const when = s.shipped_at
        ? ` · ส่ง ${new Date(s.shipped_at).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" })}`
        : "";
      L.push(`  · ${jobLabel} — ${SHIPMENT_STATUS_LABEL[s.status]}${carrier}${track}${when}`);
    }
  }

  // ---------- ลูกค้า ----------
  L.push("", "【ลูกค้า】");
  if (report.topCustomers.length) {
    L.push("- ลูกค้ายอดซื้อสูงสุด: " + report.topCustomers.map((c) => `${c.name} ${baht(c.revenue)} (${c.count} งาน)`).join(", "));
  }
  if (report.outstanding.customers.length) {
    L.push("- ลูกค้าค้างจ่ายมากสุด: " + report.outstanding.customers.map((c) => `${c.name} ${baht(c.amount)} (ค้าง ${c.oldestDays} วัน)`).join(", "));
  } else {
    L.push("- ไม่มีลูกค้าค้างจ่าย");
  }

  // ---------- โรงงาน ----------
  if (report.topFactories.length) {
    L.push("", "【โรงงาน】");
    L.push("- ใช้บ่อย: " + report.topFactories.map((f) => `${f.name} (${f.jobs} งาน, มาร์จิ้น ${f.margin.toFixed(0)}%)`).join(", "));
  }

  // ---------- ชุดราคาขาย ----------
  if (pricing && pricing.products.length) {
    L.push("", "【ชุดราคาขาย (ตั้งไว้ในระบบ)】");
    for (const p of pricing.products) {
      const tiers = (p.tiers ?? [])
        .slice()
        .sort((a, b) => a.min_qty - b.min_qty)
        .map((t) => {
          const range = t.max_qty ? `${t.min_qty}-${t.max_qty}` : `${t.min_qty}+`;
          return `${range} ตัว=${baht(t.unit_price)}`;
        });
      if (tiers.length) L.push(`- ${p.name}: ${tiers.join(", ")} (ต่อตัว)`);
    }
    if (pricing.sizes.length) {
      L.push("- ไซส์ใหญ่บวกเพิ่ม: " + pricing.sizes.map((s) => `${s.size}+${baht(s.surcharge)}`).join(", "));
    }
    if (pricing.addons.length) {
      L.push("- ออปชันเสริม: " + pricing.addons.map((a) => `${a.name}+${baht(a.price)}`).join(", "));
    }
  }

  return L.join("\n");
}
