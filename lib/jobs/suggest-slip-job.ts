import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { netAmount, paidAmount } from "@/lib/jobs/payment-status";

type Client = SupabaseClient<Database>;

export type OpenJob = {
  id: string;
  job_code: string;
  net: number;
  paid: number;
  remaining: number;
};

// งานของลูกค้าที่ยังมียอดคงเหลือ > 0 และไม่ถูกยกเลิก (เรียงยอดคงเหลือมากก่อน)
export async function getOpenJobsWithRemaining(
  supabase: Client,
  customerId: string,
): Promise<OpenJob[]> {
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, job_code, sale_price, discount, customer_shipping_fee")
    .eq("customer_id", customerId)
    .neq("status", "cancelled");

  const list = (jobs ?? []) as Array<{
    id: string;
    job_code: string;
    sale_price: number;
    discount: number;
    customer_shipping_fee: number;
  }>;
  if (list.length === 0) return [];

  const ids = list.map((j) => j.id);
  const { data: pays } = await supabase
    .from("payments")
    .select("job_id, type, amount")
    .in("job_id", ids);

  const paysByJob = new Map<string, Array<{ type: string; amount: number }>>();
  for (const p of (pays ?? []) as Array<{ job_id: string; type: string; amount: number }>) {
    const arr = paysByJob.get(p.job_id) ?? [];
    arr.push({ type: p.type, amount: p.amount });
    paysByJob.set(p.job_id, arr);
  }

  return list
    .map((j): OpenJob => {
      const net = netAmount(j);
      const paid = paidAmount(paysByJob.get(j.id) ?? []);
      return { id: j.id, job_code: j.job_code, net, paid, remaining: Math.max(0, net - paid) };
    })
    .filter((j) => j.remaining > 0.5)
    .sort((a, b) => b.remaining - a.remaining);
}

// เดางานที่น่าจะใช่จากยอดสลิป — ไม่เดา (คืน null) ถ้าไม่มั่นใจ ให้แอดมินเลือกเอง
export async function suggestJobForSlip(
  supabase: Client,
  customerId: string | null,
  amount: number | null,
): Promise<string | null> {
  if (!customerId) return null;
  const jobs = await getOpenJobsWithRemaining(supabase, customerId);
  if (jobs.length === 0) return null;

  if (amount != null && amount > 0) {
    // 1) ยอดคงเหลือเท่ากับยอดสลิปพอดี
    const exact = jobs.find((j) => Math.abs(j.remaining - amount) <= 1);
    if (exact) return exact.id;

    // 2) ยอดเท่ากับมัดจำ 30/50/70% ของยอดสุทธิ
    for (const ratio of [0.3, 0.5, 0.7]) {
      const deposit = jobs.find((j) => {
        const target = j.net * ratio;
        return Math.abs(amount - target) <= Math.max(1, j.net * 0.01);
      });
      if (deposit) return deposit.id;
    }
  }

  // 3) มีงานค้างงานเดียว
  if (jobs.length === 1) return jobs[0].id;

  // 4) ไม่เดา
  return null;
}
