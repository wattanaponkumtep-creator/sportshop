import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, TrendingUp, FileText, Target, Shirt, Layers } from "lucide-react";
import { formatBaht, cn } from "@/lib/utils";
import { QUOTATION_STATUS_COLOR, QUOTATION_STATUS_LABEL } from "@/lib/constants";
import type { QuotationStatus } from "@/lib/types/database";

export const dynamic = "force-dynamic";

type JobRow = { product_type: string | null; sale_price: number; quantity: number; status: string };
type QuoteRow = { status: QuotationStatus; total: number };

export default async function SalesAnalyticsPage() {
  const supabase = await createClient();
  const [{ data: jobRows }, { data: quoteRows }] = await Promise.all([
    supabase.from("jobs").select("product_type, sale_price, quantity, status").neq("status", "cancelled").limit(5000),
    supabase.from("quotations").select("status, total").limit(5000),
  ]);

  const jobs = (jobRows ?? []) as JobRow[];
  const quotes = (quoteRows ?? []) as QuoteRow[];

  // ---------- Product mix ----------
  const mix = new Map<string, { revenue: number; qty: number; count: number }>();
  for (const j of jobs) {
    const key = (j.product_type?.trim() || "ไม่ระบุประเภท");
    const m = mix.get(key) ?? { revenue: 0, qty: 0, count: 0 };
    m.revenue += Number(j.sale_price) || 0;
    m.qty += Number(j.quantity) || 0;
    m.count += 1;
    mix.set(key, m);
  }
  const products = Array.from(mix.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue);
  const maxRevenue = Math.max(1, ...products.map((p) => p.revenue));
  const totalRevenue = products.reduce((s, p) => s + p.revenue, 0);
  const totalQty = products.reduce((s, p) => s + p.qty, 0);

  // ---------- Quotation funnel ----------
  const qByStatus = new Map<QuotationStatus, { count: number; value: number }>();
  for (const q of quotes) {
    const m = qByStatus.get(q.status) ?? { count: 0, value: 0 };
    m.count += 1;
    m.value += Number(q.total) || 0;
    qByStatus.set(q.status, m);
  }
  const g = (s: QuotationStatus) => qByStatus.get(s) ?? { count: 0, value: 0 };
  const totalQuotes = quotes.length;
  const activeQuotes = totalQuotes - g("cancelled").count;
  const convertedCount = g("converted").count;
  const winRate = activeQuotes > 0 ? (convertedCount / activeQuotes) * 100 : 0;
  const openCount = g("draft").count + g("sent").count + g("accepted").count;
  const openValue = g("draft").value + g("sent").value + g("accepted").value;
  const avgQuote = totalQuotes > 0 ? quotes.reduce((s, q) => s + Number(q.total), 0) / totalQuotes : 0;

  const funnelOrder: QuotationStatus[] = ["draft", "sent", "accepted", "converted", "expired", "cancelled"];

  return (
    <div className="container space-y-6 p-3 sm:p-4 md:p-8">
      <Link href="/reports" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> กลับไปรายงาน
      </Link>
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">วิเคราะห์การขาย</h1>
        </div>
        <p className="text-sm text-muted-foreground">แบบเสื้อขายดี + ประสิทธิภาพใบเสนอราคา (อัตราปิดการขาย)</p>
      </header>

      {/* Quote KPIs */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Kpi icon={Target} color="text-emerald-400" label="อัตราปิดการขาย" value={`${winRate.toFixed(0)}%`} hint={`ปิดได้ ${convertedCount} จาก ${activeQuotes} ใบ`} />
        <Kpi icon={FileText} color="text-blue-400" label="ใบเสนอราคาเปิดอยู่" value={openCount.toString()} hint={formatBaht(openValue)} />
        <Kpi icon={Layers} color="text-cyan-400" label="ใบเสนอราคาทั้งหมด" value={totalQuotes.toString()} hint={`เฉลี่ย ${formatBaht(avgQuote)}/ใบ`} />
        <Kpi icon={Shirt} color="text-orange-400" label="เสื้อที่ขาย (รวม)" value={totalQty.toLocaleString()} hint={`${products.reduce((s, p) => s + p.count, 0)} งาน`} />
      </div>

      {/* Product mix */}
      <Card>
        <CardHeader><CardTitle className="inline-flex items-center gap-2 text-base"><Shirt className="h-4 w-4 text-primary" /> แบบเสื้อขายดี (ตามยอดขาย)</CardTitle></CardHeader>
        <CardContent>
          {products.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">ยังไม่มีข้อมูลงาน</p>
          ) : (
            <div className="space-y-3">
              {products.slice(0, 12).map((p) => {
                const pct = totalRevenue > 0 ? (p.revenue / totalRevenue) * 100 : 0;
                return (
                  <div key={p.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="shrink-0 font-mono tabular-nums">{formatBaht(p.revenue)} <span className="text-xs text-muted-foreground">({pct.toFixed(0)}%)</span></span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(p.revenue / maxRevenue) * 100}%` }} />
                    </div>
                    <div className="text-xs text-muted-foreground">{p.count} งาน · {p.qty.toLocaleString()} ตัว</div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quote funnel */}
      <Card>
        <CardHeader><CardTitle className="inline-flex items-center gap-2 text-base"><FileText className="h-4 w-4 text-primary" /> สถานะใบเสนอราคา</CardTitle></CardHeader>
        <CardContent>
          {totalQuotes === 0 ? (
            <p className="py-6 text-center text-muted-foreground">
              ยังไม่มีใบเสนอราคา — <Link href="/pricing" className="text-primary hover:underline">สร้างใบแรก</Link>
            </p>
          ) : (
            <div className="space-y-2">
              {funnelOrder.map((s) => {
                const row = g(s);
                if (row.count === 0) return null;
                return (
                  <div key={s} className="flex items-center justify-between gap-3 rounded-md border border-border bg-card/40 p-3">
                    <Badge variant="outline" className={QUOTATION_STATUS_COLOR[s]}>{QUOTATION_STATUS_LABEL[s]}</Badge>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="tabular-nums text-muted-foreground">{row.count} ใบ</span>
                      <span className="font-mono tabular-nums">{formatBaht(row.value)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Kpi({ icon: Icon, color, label, value, hint }: { icon: React.ComponentType<{ className?: string }>; color: string; label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-3 sm:p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="truncate text-[11px] text-muted-foreground sm:text-xs">{label}</div>
            <div className="truncate text-base font-bold sm:text-xl">{value}</div>
          </div>
          <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-current/10", color)}>
            <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
        </div>
        {hint && <div className="mt-1 truncate text-[10px] text-muted-foreground sm:text-xs">{hint}</div>}
      </CardContent>
    </Card>
  );
}
