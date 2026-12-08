import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { JOB_STATUS_COLOR, JOB_STATUS_LABEL, PRIORITY_COLOR, PRIORITY_LABEL } from "@/lib/constants";
import { formatBaht, formatDateTH } from "@/lib/utils";
import { Plus, Calendar, AlertTriangle } from "lucide-react";
import { JobsFilterBar } from "@/components/jobs/jobs-filter-bar";
import { JobsExportButton } from "@/components/jobs/jobs-export-button";
import { PaymentStatusChip } from "@/components/jobs/payment-status-chip";
import { netAmount, paymentStatus, type PayStatus } from "@/lib/jobs/payment-status";
import type { JobStatus, PriorityLevel } from "@/lib/types/database";

export const dynamic = "force-dynamic";

const JOB_LIST_SELECT =
  "id, job_code, job_label, status, priority, quantity, sale_price, discount, customer_shipping_fee, cost, shipping_cost, other_cost, due_date, created_at, product_type, customer_id, factory_id, customers(name), assignee_user:users!jobs_assignee_fkey(name)";

// คำนวณกำไรต่องาน: (ยอดขาย − ส่วนลด) − (ต้นทุนโรงงาน + ค่าส่ง + ค่าอื่น)
function jobFinance(j: {
  sale_price?: number | null;
  discount?: number | null;
  cost?: number | null;
  shipping_cost?: number | null;
  other_cost?: number | null;
}) {
  const net = Math.max(0, Number(j.sale_price ?? 0) - Number(j.discount ?? 0));
  const totalCost = Number(j.cost ?? 0) + Number(j.shipping_cost ?? 0) + Number(j.other_cost ?? 0);
  const profit = net - totalCost;
  return {
    net,
    totalCost,
    profit,
    margin: net > 0 ? (profit / net) * 100 : 0,
    hasCost: totalCost > 0,
  };
}

type SearchParams = {
  q?: string;
  status?: string;
  priority?: string;
  factory?: string;
  overdue?: string;
  pay?: string;
};

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = sp.status ?? "all";
  const priority = sp.priority ?? "all";
  const factory = sp.factory ?? "all";
  const overdue = sp.overdue === "true";
  const pay = ["unpaid", "partial", "paid"].includes(sp.pay ?? "") ? sp.pay! : "all";

  const supabase = await createClient();

  // Build the query with all filters
  let query = supabase
    .from("jobs")
    .select(JOB_LIST_SELECT)
    .order("created_at", { ascending: false })
    .limit(500);

  if (status !== "all") query = query.eq("status", status as JobStatus);
  if (priority !== "all") query = query.eq("priority", priority as PriorityLevel);

  if (factory === "none") query = query.is("factory_id", null);
  else if (factory !== "all") query = query.eq("factory_id", factory);

  if (overdue) {
    const today = new Date().toISOString().slice(0, 10);
    query = query.lt("due_date", today).not("status", "in", '("completed","shipped","cancelled")');
  }

  if (q) {
    // Search by job_code or product_type. Customer name filter handled below in JS.
    query = query.or(`job_code.ilike.%${q}%,product_type.ilike.%${q}%`);
  }

  const { data: jobsData } = await query;
  let jobs = jobsData ?? [];

  // Client-side filter by customer name if `q` was provided
  if (q && jobs.length > 0) {
    const { data: matched } = await supabase
      .from("customers")
      .select("id")
      .ilike("name", `%${q}%`);
    const matchedIds = new Set((matched ?? []).map((c) => c.id as string));

    const allJobs = await supabase
      .from("jobs")
      .select(JOB_LIST_SELECT)
      .in("customer_id", Array.from(matchedIds.size > 0 ? matchedIds : ["00000000-0000-0000-0000-000000000000"]))
      .order("created_at", { ascending: false })
      .limit(500);

    const customerMatchJobs = allJobs.data ?? [];
    const seen = new Set(jobs.map((j) => j.id as string));
    for (const j of customerMatchJobs) {
      if (!seen.has(j.id as string)) {
        jobs.push(j);
        seen.add(j.id as string);
      }
    }
    if (status !== "all") jobs = jobs.filter((j) => j.status === status);
    if (priority !== "all") jobs = jobs.filter((j) => j.priority === priority);
    if (factory === "none") jobs = jobs.filter((j) => !j.factory_id);
    else if (factory !== "all") jobs = jobs.filter((j) => j.factory_id === factory);
    if (overdue) {
      const today = new Date().toISOString().slice(0, 10);
      jobs = jobs.filter((j) => j.due_date && j.due_date < today && !["completed", "shipped", "cancelled"].includes(j.status as string));
    }
  }

  // ดึงเงินที่รับแล้วของงานที่แสดง → คำนวณสถานะเงิน
  const jobIds = jobs.map((j) => j.id as string);
  const paidByJob = new Map<string, number>();
  if (jobIds.length > 0) {
    const { data: pays } = await supabase.from("payments").select("job_id, type, amount").in("job_id", jobIds);
    for (const p of (pays ?? []) as { job_id: string; type: string; amount: number }[]) {
      paidByJob.set(p.job_id, (paidByJob.get(p.job_id) ?? 0) + (p.type === "refund" ? -Number(p.amount) : Number(p.amount)));
    }
  }

  function payInfo(j: Record<string, unknown>) {
    const net = netAmount(j as { sale_price?: number; discount?: number; customer_shipping_fee?: number });
    const paid = paidByJob.get(j.id as string) ?? 0;
    const remaining = Math.max(0, net - paid);
    const cancelled = j.status === "cancelled";
    const noPrice = net <= 0;
    const st: PayStatus | "none" = cancelled || noPrice ? "none" : paymentStatus(net, paid);
    return { net, paid, remaining, cancelled, noPrice, st };
  }

  // กรองตามสถานะเงิน (หลังคำนวณ)
  if (pay !== "all") {
    jobs = jobs.filter((j) => payInfo(j).st === pay);
  }

  const { data: factories } = await supabase.from("factories").select("id, name").order("name");
  const todayISO = new Date().toISOString().slice(0, 10);

  // แถวสำหรับ export Excel (ตามที่กรองอยู่)
  const PAY_LABEL: Record<string, string> = { paid: "เก็บครบ", partial: "เก็บบางส่วน", unpaid: "ยังไม่เก็บ", none: "-" };
  const exportRows = jobs.map((j) => {
    const fin = jobFinance(j);
    const pi = payInfo(j);
    const au = (j as { assignee_user?: { name: string | null } | { name: string | null }[] | null }).assignee_user;
    const assigneeUser = Array.isArray(au) ? au[0] : au;
    return {
      JOB: j.job_code as string,
      ลูกค้า: (j.customers as { name: string } | null)?.name ?? "-",
      สถานะ: JOB_STATUS_LABEL[j.status as JobStatus],
      ความสำคัญ: PRIORITY_LABEL[j.priority as PriorityLevel],
      ผู้รับผิดชอบ: assigneeUser?.name ?? "-",
      จำนวน: Number(j.quantity ?? 0),
      ยอดขาย: fin.net,
      ต้นทุน: fin.totalCost,
      กำไร: fin.profit,
      การเงิน: PAY_LABEL[pi.st] ?? "-",
      คงเหลือ: pi.remaining,
      กำหนดส่ง: (j.due_date as string) ?? "",
    };
  });

  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">งาน / JOBs</h1>
          <p className="text-sm text-muted-foreground">รายการงานทั้งหมดของร้าน · พบ {jobs.length} รายการ</p>
        </div>
        <div className="flex items-center gap-2">
          <JobsExportButton rows={exportRows} />
          <Button asChild>
            <Link href="/jobs/new"><Plus className="h-4 w-4" /> เปิด JOB ใหม่</Link>
          </Button>
        </div>
      </header>

      <Card>
        <CardContent className="p-3 sm:p-4">
          <JobsFilterBar
            defaultQ={q}
            defaultStatus={status}
            defaultPriority={priority}
            defaultFactory={factory}
            defaultOverdue={overdue}
            defaultPay={pay}
            factories={factories ?? []}
          />
        </CardContent>
      </Card>

      {jobs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            {q || status !== "all" || priority !== "all" || overdue || factory !== "all" || pay !== "all" ? (
              <>
                <p className="text-muted-foreground">ไม่พบงานตามเงื่อนไขที่กรอง</p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/jobs">ล้างตัวกรอง</Link>
                </Button>
              </>
            ) : (
              <>
                <p className="text-muted-foreground">ยังไม่มีงานในระบบ</p>
                <Button asChild><Link href="/jobs/new">เปิด JOB แรก</Link></Button>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile: card view */}
          <div className="space-y-2 md:hidden">
            {jobs.map((j) => {
              const cust = (j.customers as { name: string } | null)?.name ?? "-";
              const isOverdue = j.due_date && j.due_date < todayISO && !["completed", "shipped", "cancelled"].includes(j.status as string);
              const fin = jobFinance(j);
              const pi = payInfo(j);
              return (
                <Card key={j.id} className={`relative transition hover:border-primary/50 ${isOverdue ? "border-destructive/40" : ""}`}>
                  <Link href={`/jobs/${j.id}`} className="absolute inset-0 z-0" aria-label={j.job_code as string} />
                  <CardContent className="pointer-events-none relative space-y-2 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold">{j.job_code}</span>
                      <div className="flex items-center gap-1">
                        {isOverdue && (
                          <Badge variant="destructive" className="gap-0.5 text-[10px]">
                            <AlertTriangle className="h-3 w-3" /> เลย
                          </Badge>
                        )}
                        <Badge className={PRIORITY_COLOR[j.priority as PriorityLevel]}>{PRIORITY_LABEL[j.priority as PriorityLevel]}</Badge>
                      </div>
                    </div>
                    <div className="text-sm">{cust}</div>
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className={JOB_STATUS_COLOR[j.status as JobStatus]}>{JOB_STATUS_LABEL[j.status as JobStatus]}</Badge>
                      <span className="text-sm font-semibold tabular-nums">{formatBaht(fin.net)}</span>
                    </div>
                    {/* สถานะเงิน — กดบันทึกได้ */}
                    <div className="pointer-events-auto relative z-10 flex items-center justify-between rounded-md bg-card/60 px-2 py-1.5">
                      <span className="text-xs text-muted-foreground">การเงิน</span>
                      <PaymentStatusChip
                        job={{ id: j.id as string, jobCode: j.job_code as string, jobLabel: (j.job_label as string) ?? null, customerName: cust, net: pi.net, paid: pi.paid, factoryCost: Number(j.cost ?? 0) }}
                        status={pi.st}
                        remaining={pi.remaining}
                        disabled={pi.cancelled || pi.noPrice}
                      />
                    </div>
                    {/* ต้นทุน + กำไร */}
                    <div className="flex items-center justify-between rounded-md bg-card/60 px-2 py-1.5 text-xs">
                      <span className="text-muted-foreground">
                        ต้นทุน <span className="font-mono tabular-nums text-rose-400">{fin.hasCost ? formatBaht(fin.totalCost) : "—"}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="text-muted-foreground">กำไร</span>
                        {fin.hasCost ? (
                          <>
                            <span className={`font-mono font-semibold tabular-nums ${fin.profit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                              {fin.profit < 0 ? "-" : ""}{formatBaht(Math.abs(fin.profit))}
                            </span>
                            <span className={`tabular-nums ${fin.margin >= 20 ? "text-emerald-400" : fin.margin >= 0 ? "text-amber-400" : "text-rose-400"}`}>
                              ({fin.margin.toFixed(0)}%)
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">ยังไม่ใส่ต้นทุน</span>
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{j.quantity} ตัว</span>
                      {j.due_date && (
                        <span className={`inline-flex items-center gap-1 ${isOverdue ? "text-destructive" : ""}`}>
                          <Calendar className="h-3 w-3" /> {formatDateTH(j.due_date, "d MMM yy")}
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop: table */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>JOB</TableHead>
                      <TableHead>ลูกค้า</TableHead>
                      <TableHead>สถานะ</TableHead>
                      <TableHead>ความสำคัญ</TableHead>
                      <TableHead className="text-right">จำนวน</TableHead>
                      <TableHead className="text-right">ยอดขาย</TableHead>
                      <TableHead>การเงิน</TableHead>
                      <TableHead className="text-right">ต้นทุน</TableHead>
                      <TableHead className="text-right">กำไร</TableHead>
                      <TableHead>กำหนดส่ง</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {jobs.map((j) => {
                      const isOverdue = j.due_date && j.due_date < todayISO && !["completed", "shipped", "cancelled"].includes(j.status as string);
                      const fin = jobFinance(j);
                      const pi = payInfo(j);
                      const cust = (j.customers as { name: string } | null)?.name ?? "-";
                      return (
                        <TableRow key={j.id} className={isOverdue ? "bg-destructive/5" : ""}>
                          <TableCell>
                            <Link href={`/jobs/${j.id}`} className="font-mono font-medium hover:text-primary">{j.job_code}</Link>
                          </TableCell>
                          <TableCell>{cust}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={JOB_STATUS_COLOR[j.status as JobStatus]}>{JOB_STATUS_LABEL[j.status as JobStatus]}</Badge>
                          </TableCell>
                          <TableCell>
                            <Badge className={PRIORITY_COLOR[j.priority as PriorityLevel]}>{PRIORITY_LABEL[j.priority as PriorityLevel]}</Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{j.quantity}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatBaht(fin.net)}</TableCell>
                          <TableCell>
                            <PaymentStatusChip
                              job={{ id: j.id as string, jobCode: j.job_code as string, jobLabel: (j.job_label as string) ?? null, customerName: cust, net: pi.net, paid: pi.paid, factoryCost: Number(j.cost ?? 0) }}
                              status={pi.st}
                              remaining={pi.remaining}
                              disabled={pi.cancelled || pi.noPrice}
                            />
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-rose-400">
                            {fin.hasCost ? formatBaht(fin.totalCost) : <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fin.hasCost ? (
                              <div className="flex flex-col items-end leading-tight">
                                <span className={`font-semibold ${fin.profit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                                  {fin.profit < 0 ? "-" : ""}{formatBaht(Math.abs(fin.profit))}
                                </span>
                                <span className={`text-[11px] ${fin.margin >= 20 ? "text-emerald-400" : fin.margin >= 0 ? "text-amber-400" : "text-rose-400"}`}>
                                  {fin.margin.toFixed(0)}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">ยังไม่ใส่ต้นทุน</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {j.due_date ? (
                              <span className={`inline-flex items-center gap-1 ${isOverdue ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                                {isOverdue && <AlertTriangle className="h-3 w-3" />}
                                {formatDateTH(j.due_date, "d MMM yy")}
                              </span>
                            ) : <span className="text-muted-foreground">-</span>}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
