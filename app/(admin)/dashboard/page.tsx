import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Briefcase, Users, Clock, Plus, ArrowRight, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { KanbanBoard } from "@/components/jobs/kanban-board";
import { DailyChecklist } from "@/components/admin/daily-checklist";
import { DailySchedule } from "@/components/admin/daily-schedule";
import { FollowupSuggestions } from "@/components/admin/followup-suggestions";
import { CashCommandCenter } from "@/components/admin/cash-command-center";
import { JobsStatusBar } from "@/components/jobs/jobs-status-bar";
import { getCashPosition } from "@/lib/reports/cash-position";
import { r2PublicUrl } from "@/lib/storage/r2";
import { netAmount, paymentStatus } from "@/lib/jobs/payment-status";
import type { JobStatus } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createClient();

  const todayISO = new Date().toISOString().slice(0, 10);

  const [cash, { count: jobCount }, { count: customerCount }, { data: jobs }, { data: mockups }] = await Promise.all([
    getCashPosition(),
    supabase.from("jobs").select("*", { count: "exact", head: true }).neq("status", "completed").neq("status", "cancelled"),
    supabase.from("customers").select("*", { count: "exact", head: true }),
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

  // นับงานตามสถานะ (สำหรับแถบสรุป) + งานเลยกำหนด + รออนุมัติแบบ
  const statusCounts: Record<string, number> = {};
  for (const j of jobsWithThumb) {
    const s = j.status as string;
    statusCounts[s] = (statusCounts[s] ?? 0) + 1;
  }
  const awaitingApprovalCount = statusCounts["awaiting_approval"] ?? 0;
  const overdueCount = jobsWithThumb.filter(
    (j) => j.due_date && j.due_date < todayISO && !["completed", "shipped", "cancelled"].includes(j.status as string)
  ).length;

  const kpis = [
    { label: "งานกำลังทำ", value: jobCount ?? 0, icon: Briefcase, accent: "#2563eb", href: "/jobs" },
    { label: "เลยกำหนดส่ง", value: overdueCount, icon: AlertTriangle, accent: "#e24b4a", href: "/jobs?overdue=true" },
    { label: "รออนุมัติแบบ", value: awaitingApprovalCount, icon: Clock, accent: "#d97706", href: "/jobs?status=awaiting_approval" },
    { label: "ลูกค้าทั้งหมด", value: customerCount ?? 0, icon: Users, accent: "#1d9e75", href: "/customers" },
  ];

  return (
    <div className="container space-y-5 p-3 duration-500 animate-in fade-in sm:p-4 md:p-8">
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

      {/* ===== ศูนย์ควบคุมเงินสด — พระเอกบนสุด ===== */}
      <CashCommandCenter
        effectiveCash={cash.effectiveCash}
        savedBalance={cash.savedBalance}
        savedBalanceAt={cash.savedBalanceAt}
        deltaIn={cash.deltaIn}
        deltaOut={cash.deltaOut}
        factoryPayable={cash.factoryPayable}
        withdrawableNow={cash.withdrawableNow}
        outstandingReceivable={cash.outstandingReceivable}
      />

      {/* ===== ตัวเลขสำคัญ 4 ช่อง ===== */}
      <section className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <Link key={k.label} href={k.href} className="block">
            <Card
              className="h-full border-t-[3px] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40"
              style={{ borderTopColor: k.accent }}
            >
              <CardContent className="p-3 sm:p-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `${k.accent}1a` }}>
                    <k.icon className="h-5 w-5" style={{ color: k.accent }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-muted-foreground sm:text-xs">{k.label}</div>
                    <div className={cn("mt-0.5 truncate text-xl font-bold sm:text-2xl", k.value === 0 && "text-muted-foreground")}>{k.value}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </section>

      {/* ===== งาน ===== */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold sm:text-lg">สถานะงานทั้งหมด</h2>
          <Link href="/jobs" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            ดูทั้งหมด <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <JobsStatusBar counts={statusCounts} />
      </section>

      <FollowupSuggestions />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold sm:text-lg">บอร์ดงาน (Kanban)</h2>
          <Link href="/jobs" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            ดูทั้งหมด <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <KanbanBoard initialJobs={jobsWithThumb} />
      </section>

      {/* ===== วันนี้ ===== */}
      <div className="grid gap-3 lg:grid-cols-2">
        <DailyChecklist />
        <DailySchedule />
      </div>
    </div>
  );
}
