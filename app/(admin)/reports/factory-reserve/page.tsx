import Link from "next/link";
import {
  ArrowLeft,
  PiggyBank,
  AlertTriangle,
  Factory,
  Wallet,
  CalendarClock,
  TrendingDown,
  CheckCircle2,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getFactoryReserve } from "@/lib/reports/factory-reserve";
import { JOB_STATUS_LABEL } from "@/lib/constants";
import { formatBaht, formatDateTH, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

function dueTone(due: string | null): { label: string; cls: string } {
  if (!due) return { label: "ไม่ระบุกำหนด", cls: "text-muted-foreground" };
  const d = new Date(due);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  const label = formatDateTH(due, "d MMM yy");
  if (diff < 0) return { label: `${label} · เลยมา ${-diff} วัน`, cls: "text-rose-400" };
  if (diff === 0) return { label: `${label} · วันนี้`, cls: "text-rose-400" };
  if (diff <= 3) return { label: `${label} · อีก ${diff} วัน`, cls: "text-amber-400" };
  return { label: `${label} · อีก ${diff} วัน`, cls: "text-muted-foreground" };
}

export default async function FactoryReservePage() {
  const r = await getFactoryReserve();

  return (
    <div className="container max-w-4xl space-y-6 p-3 sm:p-4 md:p-8">
      <header className="space-y-3">
        <Link href="/reports" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> รายงานภาพรวม
        </Link>
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
            <PiggyBank className="h-7 w-7 text-amber-400" /> เงินสำรองจ่ายโรงงาน
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            งานที่ส่งผลิตแล้ว ยังไม่ได้จ่ายโรงงาน — เตรียมเงินให้พอ ไม่ต้องควักกระเป๋าตัวเองกะทันหัน
          </p>
        </div>
      </header>

      {/* ==== ตัวเลขสำคัญ ==== */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="border-2 border-rose-500/40 bg-rose-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <AlertTriangle className="h-4 w-4 text-rose-400" /> ต้องเตรียมควักเองตอนนี้
            </div>
            <div className="mt-1 font-display text-3xl font-bold tabular-nums text-rose-400">
              {formatBaht(r.reserveNeededNow)}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {r.underwaterCount} งานที่เก็บลูกค้ายังไม่พอค่าโรงงาน
            </div>
          </CardContent>
        </Card>

        <Card className="border-2 border-amber-500/30 bg-amber-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Factory className="h-4 w-4 text-amber-400" /> ค่าโรงงานค้างจ่ายรวม
            </div>
            <div className="mt-1 font-display text-3xl font-bold tabular-nums text-amber-400">
              {formatBaht(r.totalFactoryOwed)}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {r.jobCount} งาน · เก็บลูกค้ามาแล้ว {formatBaht(r.totalCollected)}
            </div>
          </CardContent>
        </Card>

        <Card className="border-2 border-cyan-500/30 bg-cyan-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Wallet className="h-4 w-4 text-cyan-400" /> ลูกค้ายังค้างจ่ายอีก
            </div>
            <div className="mt-1 font-display text-3xl font-bold tabular-nums text-cyan-400">
              {formatBaht(r.totalReceivableRemaining)}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">เก็บได้เมื่อส่งของ → ช่วยคืนสภาพคล่อง</div>
          </CardContent>
        </Card>
      </div>

      {/* ==== อธิบายวิธีคิด ==== */}
      <Card className="border-amber-500/20 bg-amber-500/5">
        <CardContent className="space-y-1.5 p-4 text-sm">
          <div className="font-semibold text-amber-200">💡 เข้าใจตัวเลขนี้</div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            ทุกงานที่ส่งผลิต คุณต้องจ่ายค่าโรงงาน — แต่ถ้ามัดจำที่เก็บจากลูกค้ายังไม่ถึงค่าโรงงาน
            ส่วนที่ขาดคือเงินที่คุณต้อง<span className="font-medium text-rose-300">ควักเอง</span>ก่อน
            แล้วค่อยไปเก็บคืนตอนส่งของ ยอด <span className="font-medium text-rose-300">&quot;ต้องเตรียมควักเองตอนนี้&quot;</span>{" "}
            คือเงินสำรองขั้นต่ำที่ควรมีในมือเดี๋ยวนี้
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            🛡️ วิธีเลี่ยงถาวร: <span className="font-medium text-foreground">เก็บมัดจำให้ครอบค่าโรงงาน</span>{" "}
            (ร้านนี้ค่าโรงงาน ~82% ของราคา → ควรมัดจำ ~80%) แล้วทุกงานจะจ่ายค่าผลิตตัวเองได้
          </p>
        </CardContent>
      </Card>

      {/* ==== งานที่จมเงิน (ต้องสำรอง) ==== */}
      <section className="space-y-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold sm:text-xl">
            <TrendingDown className="h-5 w-5 text-rose-400" /> งานที่ต้องสำรองเงิน
          </h2>
          <p className="text-xs text-muted-foreground">เก็บลูกค้ายังไม่พอค่าโรงงาน — เรียงจากขาดมากสุด</p>
        </div>

        {r.underwater.length === 0 ? (
          <Card className="border-emerald-500/30 bg-emerald-500/5">
            <CardContent className="flex items-center gap-3 p-5 text-sm text-emerald-300">
              <CheckCircle2 className="h-5 w-5" /> ไม่มีงานที่ต้องสำรองเงิน — ทุกงานเก็บมัดจำครอบค่าโรงงานแล้ว 🎉
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {r.underwater.map((j) => {
              const due = dueTone(j.dueDate);
              return (
                <Link key={j.id} href={`/jobs/${j.id}`}>
                  <Card className="border-rose-500/20 transition hover:border-rose-500/50">
                    <CardContent className="p-3 sm:p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{j.jobCode}</span>
                            <Badge variant="outline" className="text-[10px]">{JOB_STATUS_LABEL[j.status]}</Badge>
                          </div>
                          <div className="mt-0.5 truncate text-sm text-muted-foreground">
                            {j.jobLabel || j.customerName} · {j.factoryName}
                          </div>
                          <div className={cn("mt-1 inline-flex items-center gap-1 text-xs", due.cls)}>
                            <CalendarClock className="h-3 w-3" /> {due.label}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">ต้องสำรอง</div>
                          <div className="font-display text-xl font-bold tabular-nums text-rose-400">
                            {formatBaht(j.shortfall)}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2 text-center text-xs">
                        <div>
                          <div className="text-[10px] text-muted-foreground">ค่าโรงงาน</div>
                          <div className="font-mono font-semibold text-amber-400">{formatBaht(j.factoryOwed)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted-foreground">เก็บลูกค้าแล้ว</div>
                          <div className="font-mono font-semibold text-emerald-400">{formatBaht(j.collected)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted-foreground">ลูกค้าค้างอีก</div>
                          <div className="font-mono font-semibold text-cyan-400">{formatBaht(j.receivableRemaining)}</div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* ==== งานที่คุ้มแล้ว (เก็บมัดจำพอ) ==== */}
      {r.jobs.some((j) => j.shortfall <= 0) && (
        <section className="space-y-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-bold sm:text-xl">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" /> งานที่มัดจำครอบค่าโรงงานแล้ว
            </h2>
            <p className="text-xs text-muted-foreground">เก็บลูกค้าพอจ่ายโรงงานแล้ว — ไม่ต้องสำรอง</p>
          </div>
          <div className="space-y-2">
            {r.jobs
              .filter((j) => j.shortfall <= 0)
              .map((j) => (
                <Link key={j.id} href={`/jobs/${j.id}`}>
                  <Card className="border-emerald-500/20 transition hover:border-emerald-500/50">
                    <CardContent className="flex items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{j.jobCode}</span>
                          <Badge variant="outline" className="text-[10px]">{JOB_STATUS_LABEL[j.status]}</Badge>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">
                          {j.jobLabel || j.customerName} · ค่าโรงงาน {formatBaht(j.factoryOwed)} · เก็บแล้ว {formatBaht(j.collected)}
                        </div>
                      </div>
                      <Badge variant="success" className="shrink-0 text-[10px]">✓ คุ้มแล้ว</Badge>
                    </CardContent>
                  </Card>
                </Link>
              ))}
          </div>
        </section>
      )}

      <footer className="flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
        <PiggyBank className="h-4 w-4" />
        เมื่อจ่ายโรงงานแล้ว กดปุ่ม &quot;จ่ายโรงงานแล้ว&quot; ในหน้างาน — งานจะหายจากรายการนี้
      </footer>
    </div>
  );
}
