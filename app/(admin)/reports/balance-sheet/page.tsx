import Link from "next/link";
import {
  ArrowLeft,
  Scale,
  Wallet,
  CircleDollarSign,
  Factory,
  TrendingUp,
  Info,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { getCashPosition } from "@/lib/reports/cash-position";
import { formatBaht, formatDateTH, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function BalanceSheetPage() {
  const c = await getCashPosition();

  const cash = c.effectiveCash;
  const receivable = c.outstandingReceivable;
  const totalAssets = cash + receivable;
  const factoryPayable = c.factoryPayable;
  const totalLiabilities = factoryPayable;
  const equity = totalAssets - totalLiabilities;

  return (
    <div className="container max-w-2xl space-y-6 p-3 sm:p-4 md:p-8">
      <header className="space-y-3">
        <Link href="/reports" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> รายงานภาพรวม
        </Link>
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
            <Scale className="h-7 w-7 text-indigo-400" /> งบดุล (ย่อ)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            ตอนนี้ร้านมีทรัพย์สินเท่าไหร่ ติดหนี้เท่าไหร่ และมีมูลค่าสุทธิเท่าไหร่
          </p>
        </div>
      </header>

      {/* ==== มูลค่าสุทธิ ==== */}
      <Card className={cn("border-2", equity >= 0 ? "border-emerald-500/40 bg-emerald-500/5" : "border-rose-500/40 bg-rose-500/5")}>
        <CardContent className="p-5 text-center">
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <TrendingUp className={cn("h-4 w-4", equity >= 0 ? "text-emerald-400" : "text-rose-400")} />
            มูลค่าสุทธิของร้าน (ส่วนของเจ้าของ)
          </div>
          <div className={cn("mt-1 font-display text-4xl font-bold tabular-nums", equity >= 0 ? "text-emerald-400" : "text-rose-400")}>
            {equity < 0 ? "-" : ""}{formatBaht(Math.abs(equity))}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            = ทรัพย์สิน {formatBaht(totalAssets)} − หนี้สิน {formatBaht(totalLiabilities)}
          </div>
        </CardContent>
      </Card>

      {/* ==== ทรัพย์สิน ==== */}
      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold">🟢 ทรัพย์สิน (Assets)</h2>
        <Card>
          <CardContent className="divide-y divide-border p-0">
            <SheetRow
              icon={Wallet}
              iconCls="text-emerald-400"
              label="เงินสด / เงินในบัญชี"
              hint={c.savedBalance != null ? `ตั้งยอดไว้ ${formatDateTH(c.savedBalanceAt!, "d MMM yy")}` : "ประมาณจากเงินเข้า−ออกในระบบ"}
              value={cash}
            />
            <SheetRow
              icon={CircleDollarSign}
              iconCls="text-cyan-400"
              label="ลูกหนี้การค้า"
              hint="เงินที่ลูกค้ายังค้างจ่าย — เก็บได้เมื่อส่งของ"
              value={receivable}
            />
            <SheetRow label="รวมทรัพย์สิน" value={totalAssets} bold />
          </CardContent>
        </Card>
      </section>

      {/* ==== หนี้สิน ==== */}
      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold">🔴 หนี้สิน (Liabilities)</h2>
        <Card>
          <CardContent className="divide-y divide-border p-0">
            <SheetRow
              icon={Factory}
              iconCls="text-amber-400"
              label="เจ้าหนี้โรงงาน"
              hint="ค่าผลิตของงานที่ส่งโรงงานแล้ว ยังไม่จ่าย"
              value={factoryPayable}
              negative
            />
            <SheetRow label="รวมหนี้สิน" value={totalLiabilities} bold negative />
          </CardContent>
        </Card>
      </section>

      {/* ==== สมการงบดุล ==== */}
      <Card className="bg-muted/30">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm">
            <span className="font-semibold text-emerald-400">{formatBaht(totalAssets)}</span>
            <span className="text-muted-foreground">(ทรัพย์สิน)</span>
            <span className="text-muted-foreground">−</span>
            <span className="font-semibold text-rose-400">{formatBaht(totalLiabilities)}</span>
            <span className="text-muted-foreground">(หนี้สิน)</span>
            <span className="text-muted-foreground">=</span>
            <span className={cn("font-bold", equity >= 0 ? "text-emerald-400" : "text-rose-400")}>{formatBaht(equity)}</span>
            <span className="text-muted-foreground">(มูลค่าสุทธิ)</span>
          </div>
        </CardContent>
      </Card>

      {/* ==== หมายเหตุ / ความแม่นยำ ==== */}
      <Card className="border-amber-500/20 bg-amber-500/5">
        <CardContent className="space-y-2 p-4 text-xs leading-relaxed text-muted-foreground">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <Info className="h-4 w-4" /> อ่านงบดุลนี้ยังไง
          </div>
          <p>
            • <span className="font-medium text-foreground">มูลค่าสุทธิ</span> คือเงินที่จะเหลือจริง ๆ ถ้าเก็บเงินลูกค้าครบและจ่ายโรงงานครบ —
            ถ้าติดลบแปลว่าหนี้โรงงานมากกว่าทรัพย์สิน ต้องเร่งเก็บเงินลูกค้า
          </p>
          <p>
            • <span className="font-medium text-foreground">เงินสด</span>{" "}
            {c.savedBalance != null
              ? "คำนวณจากยอดจริงที่ตั้งไว้ + เงินเข้า−ออกหลังจากนั้น"
              : "ยังเป็นค่าประมาณ — ไปตั้งยอดเงินจริงที่ รายงานการเงิน → เครื่องคำนวณ เพื่อให้แม่นยำ"}
          </p>
          <p>
            • งบดุลนี้เป็นแบบย่อสำหรับดูสภาพคล่อง — ยังไม่รวมทรัพย์สินถาวร (เครื่องพิมพ์/อุปกรณ์) หรือสต็อกวัตถุดิบ
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link href="/reports/factory-reserve" className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-200 transition hover:border-amber-500/60">
              <Factory className="h-3 w-3" /> ดูเงินสำรองจ่ายโรงงาน
            </Link>
            <Link href="/reports/finance" className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 transition hover:border-emerald-500/60">
              <Wallet className="h-3 w-3" /> ตั้งยอดเงินจริง
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function SheetRow({
  icon: Icon,
  iconCls,
  label,
  hint,
  value,
  bold,
  negative,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  iconCls?: string;
  label: string;
  hint?: string;
  value: number;
  bold?: boolean;
  negative?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 p-3 sm:p-4">
      <div className="flex min-w-0 items-center gap-3">
        {Icon ? (
          <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-current/10", iconCls)}>
            <Icon className="h-4 w-4" />
          </div>
        ) : (
          <div className="w-9 shrink-0" />
        )}
        <div className="min-w-0">
          <div className={cn("truncate", bold ? "font-bold" : "font-medium")}>{label}</div>
          {hint && <div className="truncate text-[11px] text-muted-foreground">{hint}</div>}
        </div>
      </div>
      <div className={cn("shrink-0 font-mono tabular-nums", bold ? "text-lg font-bold" : "text-sm", negative ? "text-rose-400" : bold ? "text-foreground" : "text-emerald-400")}>
        {negative && value !== 0 ? "−" : ""}{formatBaht(value)}
      </div>
    </div>
  );
}
