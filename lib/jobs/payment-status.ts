// Helper กลางสำหรับสูตรการเงินต่องาน — ดู CLAUDE.md "กติกาการเงิน"
// net = max(0, sale_price − discount) + customer_shipping_fee
// paid = ผลรวม payments (refund เป็นลบ)
// remaining = net − paid, status จาก paid เทียบ net

export type PayStatus = "unpaid" | "partial" | "paid";

type JobLike = {
  sale_price?: number | null;
  discount?: number | null;
  customer_shipping_fee?: number | null;
};

type PaymentLike = { type?: string | null; amount: number | string };

export function netAmount(job: JobLike): number {
  return (
    Math.max(0, Number(job.sale_price ?? 0) - Number(job.discount ?? 0)) +
    Number(job.customer_shipping_fee ?? 0)
  );
}

export function paidAmount(payments: PaymentLike[]): number {
  return (payments ?? []).reduce(
    (s, p) => s + (p.type === "refund" ? -Number(p.amount) : Number(p.amount)),
    0,
  );
}

export function paymentStatus(net: number, paid: number): PayStatus {
  if (paid <= 0) return "unpaid";
  if (paid < net) return "partial";
  return "paid";
}

export function summarizeJobPayments(
  job: JobLike,
  payments: PaymentLike[],
): { net: number; paid: number; remaining: number; status: PayStatus } {
  const net = netAmount(job);
  const paid = paidAmount(payments);
  const remaining = Math.max(0, net - paid);
  return { net, paid, remaining, status: paymentStatus(net, paid) };
}
