import "server-only";
import { createClient } from "@/lib/supabase/server";
import { FACTORY_TO_PAY_STATUSES } from "@/lib/reports/factory-payables";
import { getCashPosition } from "@/lib/reports/cash-position";
import type { JobStatus } from "@/lib/types/database";

export type ReserveJob = {
  id: string;
  jobCode: string;
  jobLabel: string | null;
  customerName: string;
  factoryName: string;
  factoryId: string | null;
  status: JobStatus;
  dueDate: string | null;
  netPrice: number; // ราคาที่ลูกค้าต้องจ่ายทั้งงาน (หลังหักส่วนลด + ค่าส่งลูกค้า)
  factoryOwed: number; // ค่าโรงงานที่ต้องจ่าย
  collected: number; // เก็บจากลูกค้าได้แล้ว
  shortfall: number; // ส่วนที่ยังขาด = ค่าโรงงาน − เก็บได้ (ถ้าติดลบ = คุ้มแล้ว)
  receivableRemaining: number; // ลูกค้ายังค้างจ่ายอีก
};

type Row = {
  id: string;
  job_code: string;
  job_label: string | null;
  status: JobStatus;
  sale_price: number;
  discount: number;
  customer_shipping_fee: number;
  cost: number;
  due_date: string | null;
  factory_id: string | null;
  customers: { name: string } | { name: string }[] | null;
  factories: { name: string } | { name: string }[] | null;
};

function nameOf(v: { name: string } | { name: string }[] | null | undefined): string {
  if (!v) return "";
  const o = Array.isArray(v) ? v[0] : v;
  return o?.name ?? "";
}

// เงินสำรองที่ต้องมีไว้จ่ายโรงงาน — มองงานที่ส่งผลิตแล้ว ยังไม่จ่ายโรงงาน
export async function getFactoryReserve() {
  const supabase = await createClient();

  const [{ data: jobsData }, cash] = await Promise.all([
    supabase
      .from("jobs")
      .select(
        "id, job_code, job_label, status, sale_price, discount, customer_shipping_fee, cost, due_date, factory_id, customers(name), factories(name)",
      )
      .in("status", FACTORY_TO_PAY_STATUSES)
      .gt("cost", 0)
      .is("factory_cost_paid_at", null)
      .order("due_date", { ascending: true, nullsFirst: false }),
    getCashPosition(),
  ]);

  const rows = (jobsData ?? []) as Row[];

  // เก็บเงินจากลูกค้าได้เท่าไหร่ต่องาน
  const jobIds = rows.map((r) => r.id);
  const collectedByJob = new Map<string, number>();
  if (jobIds.length > 0) {
    const { data: pays } = await supabase
      .from("payments")
      .select("job_id, type, amount")
      .in("job_id", jobIds);
    for (const p of (pays ?? []) as { job_id: string; type: string; amount: number }[]) {
      const v = p.type === "refund" ? -Number(p.amount) : Number(p.amount);
      collectedByJob.set(p.job_id, (collectedByJob.get(p.job_id) ?? 0) + v);
    }
  }

  const jobs: ReserveJob[] = rows.map((r) => {
    const netPrice =
      Math.max(0, Number(r.sale_price ?? 0) - Number(r.discount ?? 0)) + Number(r.customer_shipping_fee ?? 0);
    const factoryOwed = Number(r.cost ?? 0);
    const collected = collectedByJob.get(r.id) ?? 0;
    const shortfall = factoryOwed - collected;
    const receivableRemaining = Math.max(0, netPrice - collected);
    return {
      id: r.id,
      jobCode: r.job_code,
      jobLabel: r.job_label,
      customerName: nameOf(r.customers) || "—",
      factoryName: nameOf(r.factories) || "ยังไม่ระบุโรงงาน",
      factoryId: r.factory_id,
      status: r.status,
      dueDate: r.due_date,
      netPrice,
      factoryOwed,
      collected,
      shortfall,
      receivableRemaining,
    };
  });

  // งานที่ "จมเงิน" = เก็บลูกค้ายังไม่พอค่าโรงงาน (ต้องควักเงินเองก่อน)
  const underwater = jobs.filter((j) => j.shortfall > 0).sort((a, b) => b.shortfall - a.shortfall);

  const totalFactoryOwed = jobs.reduce((s, j) => s + j.factoryOwed, 0);
  const totalCollected = jobs.reduce((s, j) => s + j.collected, 0);
  // เงินที่ต้องเตรียมควักเองตอนนี้ = ผลรวมส่วนที่ขาดของแต่ละงาน
  const reserveNeededNow = underwater.reduce((s, j) => s + j.shortfall, 0);
  const totalReceivableRemaining = jobs.reduce((s, j) => s + j.receivableRemaining, 0);

  return {
    jobs, // เรียงตามกำหนดส่ง
    underwater, // เรียงจากขาดมากสุด
    totalFactoryOwed,
    totalCollected,
    reserveNeededNow,
    totalReceivableRemaining,
    jobCount: jobs.length,
    underwaterCount: underwater.length,
    // อ้างอิงเงินสด
    effectiveCash: cash.effectiveCash,
    savedBalance: cash.savedBalance,
    savedBalanceAt: cash.savedBalanceAt,
    cashAfterReserve: cash.effectiveCash - totalFactoryOwed, // ติดลบ = เงินสดไม่พอจ่ายโรงงาน
    projectedAfterCollect: cash.effectiveCash + totalReceivableRemaining - totalFactoryOwed,
  };
}
