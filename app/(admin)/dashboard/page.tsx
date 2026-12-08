import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Briefcase, Users, Factory, TrendingUp, Plus, ArrowRight, AlertTriangle } from "lucide-react";
import { cn, formatBaht } from "@/lib/utils";
import { KanbanBoard } from "@/components/jobs/kanban-board";
import { DailyChecklist } from "@/components/admin/daily-checklist";
import { DailySchedule } from "@/components/admin/daily-schedule";
import { FollowupSuggestions } from "@/components/admin/followup-suggestions";
import { BankBalanceCard } from "@/components/admin/bank-balance-card";
import { getCashPosition } from "@/lib/reports/cash-position";
import { r2PublicUrl } from "@/lib/storage/r2";
import { netAmount, paymentStatus } from "@/lib/jobs/payment-status";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createClient();

  const todayISO = new Date().toISOString().slice(0, 10);

  const [cash, { count: jobCount }, { count: customerCount }, { count: factoryCount }, { data: jobs }, { data: mockups }] = await Promise.all([
    getCashPosition(),
    supabase.from("jobs").select("*", { count: "exact", head: true }).neq("status", "completed").neq("status", "cancelled"),
    supabase.from("customers").select("*", { count: "exact", head: true }),
    supabase.from("factories").select("*", { count: "exact", head: true }).eq("is_active", true),
    supabase
      .from("jobs")
      .select("id, job_code, job_label, status, priority, quantity, sale_price, discount, customer_shipping_fee, due_date, customers(name), assignee, assignee_user:users!jobs_assignee_fkey(name)")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("mockups")
      .select("job_id, version, storage_paths")
      .order("version", { ascending: false }),
  ]);

  // Pick latest mockup per job + generate signed URL for thumbnail
  const latestMockupByJob = new Map<string, string>(); // job_id → first storage path
  for (const m of (mockups ?? []) as { job_id: string; storage_paths: string[] }[]) {
    if (!latestMockupByJob.has(m.job_id) && m.storage_paths.length > 0) {
      latestMockupByJob.set(m.job_id, m.storage_paths[0]);
    }
  }
  const signedUrlMap = new Map<string, string>();
  for (const path of latestMockupByJob.values()) {
    signedUrlMap.set(path, r2PublicUrl(path));
  }
  // รวมยอดเงินที่รับแล้วต่องาน → คำนวณสถานะเงินโชว์บนการ์ด Kanban
  const jobIds = (jobs ?? []).map((j) => j.id as string);
  const paidByJob = new Map<string, number>();
  if (jobIds.length > 0) {
    const { data: pays } = await supabase.from("payments").select("job_id, type, amount").in("job_id", jobIds);
    for (const p of (pays ?? []) as { job_id: string; type: string; amount: number }[]) {
      paidByJob.set(p.job_id, (paidByJob.get(p.job_id) ?? 0) + (p.type === "refund" ? -Number(p.amount) : Number(p.amount)));
    }
  }

  const jobsWithThumb = (jobs ?? []).map((j) => {
    const path = latestMockupByJob.get(j.id as string);
    const net = netAmount(j as { sale_price?: number; discount?: number; customer_shipping_fee?: number });
    const paid = paidByJob.get(j.id as string) ?? 0;
    const pay_status =
      j.status === "cancelled" || net <= 0 ? null : paymentStatus(net, paid);
    const au = (j as { assignee_user?: { name: string | null } | { name: string | null }[] | null }).assignee_user;
    const assigneeUser = Array.isArray(au) ? au[0] : au;
    return {
      ...j,
      thumbnail_url: path ? signedUrlMap.get(path) ?? null : null,
      pay_status,
      pay_remaining: Math.max(0, net - paid),
      assignee_name: assigneeUser?.name ?? null,
    };
  });

  const monthSale = jobsWithThumb
    .filter((j) => j.status !== "cancelled")
    .reduce((sum, j) => sum + Number(j.sale_price ?? 0), 0);

  const overdueCount = jobsWithThumb.filter(
    (j) => j.due_date && j.due_date < todayISO && !["completed", "shipped", "cancelled"].includes(j.status as string)
  ).length;

  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">ภาพรวมร้าน</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight md:text-3xl">สวัสดี 👋</h1>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/customers/new"><Plus className="h-4 w-4" /> ลูกค้าใหม่</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/jobs/new"><Plus className="h-4 w-4" /> JOB ใหม่</Link>
          </Button>
        </div>
      </header>

      {/* Bento overview — การ์ดเงินเป็นบล็อกใหญ่ + ตัวเลขสำคัญ 4 ใบ */}
      <section className="grid grid-cols-2 gap-2 duration-500 animate-in fade-in sm:gap-3 lg:grid-cols-4">
        <div className="col-span-2 lg:row-span-2">
          <BankBalanceCard
            hero
            effectiveCash={cash.effectiveCash}
            cashOnHand={cash.cashOnHand}
            savedBalance={cash.savedBalance}
            savedBalanceAt={cash.savedBalanceAt}
            deltaIn={cash.deltaIn}
            deltaOut={cash.deltaOut}
            factoryPayable={cash.factoryPayable}
            withdrawableNow={cash.withdrawableNow}
          />
        </div>
        <StatCard label="งานที่กำลังทำ" value={jobCount ?? 0} icon={Briefcase} accent="orange" href="/jobs" />
        <StatCard label="ลูกค้าทั้งหมด" value={customerCount ?? 0} icon={Users} accent="blue" href="/customers" />
        <StatCard label="โรงงานใช้งาน" value={factoryCount ?? 0} icon={Factory} accent="purple" href="/factories" />
        <StatCard label="ยอดขายรวม" value={formatBaht(monthSale)} icon={TrendingUp} accent="emerald" href="/reports" />
      </section>

      {overdueCount > 0 && (
        <Link href="/jobs?overdue=true">
          <Card className="border-destructive/30 bg-destructive/5 transition hover:border-destructive/60">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-destructive/10">
                <AlertTriangle className="h-5 w-5 text-destructive" />
              </div>
              <div className="flex-1">
                <div className="font-semibold">⚠️ มี {overdueCount} งานเลยกำหนดส่ง</div>
                <div className="text-xs text-muted-foreground">คลิกเพื่อดูรายการทั้งหมด</div>
              </div>
              <ArrowRight className="h-5 w-5 text-muted-foreground" />
            </CardContent>
          </Card>
        </Link>
      )}

      <FollowupSuggestions />

      <div className="grid gap-3 lg:grid-cols-2">
        <DailyChecklist />
        <DailySchedule />
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold sm:text-lg">บอร์ดงาน (Kanban)</h2>
          <Link href="/jobs" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            ดูทั้งหมด <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <KanbanBoard initialJobs={jobsWithThumb} />
      </section>
    </div>
  );
}

const ACCENTS = {
  orange: { bg: "bg-orange-500/10", text: "text-orange-400", ring: "ring-orange-500/20" },
  blue: { bg: "bg-blue-500/10", text: "text-blue-400", ring: "ring-blue-500/20" },
  purple: { bg: "bg-purple-500/10", text: "text-purple-400", ring: "ring-purple-500/20" },
  emerald: { bg: "bg-emerald-500/10", text: "text-emerald-400", ring: "ring-emerald-500/20" },
} as const;

function StatCard({
  label,
  value,
  icon: Icon,
  accent,
  href,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  accent: keyof typeof ACCENTS;
  href?: string;
}) {
  const a = ACCENTS[accent];
  const inner = (
    <Card className="h-full transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40">
      <CardContent className="p-3 sm:p-4">
        <div className="flex items-center gap-2.5">
          <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", a.bg)}>
            <Icon className={cn("h-5 w-5", a.text)} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-muted-foreground sm:text-xs">{label}</div>
            <div className="mt-0.5 truncate text-base font-bold sm:text-xl">{value}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
  if (href) return <Link href={href} className="block h-full">{inner}</Link>;
  return inner;
}
