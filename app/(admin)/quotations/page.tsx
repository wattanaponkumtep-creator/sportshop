import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatBaht, formatDateTH } from "@/lib/utils";
import { QUOTATION_STATUS_COLOR, QUOTATION_STATUS_LABEL } from "@/lib/constants";
import type { Quotation, QuotationStatus } from "@/lib/types/database";
import { Calculator, FileText, Plus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function QuotationsPage() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotations")
    .select("id, quote_code, customer_name, product_name, quantity, total, deposit_amount, status, created_at, converted_job_id")
    .order("created_at", { ascending: false })
    .limit(200);

  const quotes = (data ?? []) as Pick<
    Quotation,
    "id" | "quote_code" | "customer_name" | "product_name" | "quantity" | "total" | "deposit_amount" | "status" | "created_at" | "converted_job_id"
  >[];

  const openCount = quotes.filter((q) => q.status === "draft" || q.status === "sent" || q.status === "accepted").length;
  const openValue = quotes
    .filter((q) => q.status === "draft" || q.status === "sent" || q.status === "accepted")
    .reduce((s, q) => s + Number(q.total), 0);

  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FileText className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">ใบเสนอราคา</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            เปิดอยู่ {openCount} ใบ · มูลค่ารวม {formatBaht(openValue)}
          </p>
        </div>
        <Button asChild size="sm">
          <Link href="/pricing"><Plus className="h-4 w-4" /> สร้างใบเสนอราคา</Link>
        </Button>
      </header>

      {quotes.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <Calculator className="h-10 w-10 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">ยังไม่มีใบเสนอราคา</p>
            <Button asChild size="sm"><Link href="/pricing"><Plus className="h-4 w-4" /> สร้างใบแรก</Link></Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {quotes.map((q) => (
            <Link key={q.id} href={`/quotations/${q.id}`} className="block">
              <Card className="transition-colors hover:border-primary/40 hover:bg-accent/30">
                <CardContent className="flex items-center gap-3 p-3 sm:p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-primary">{q.quote_code}</span>
                      <Badge variant="outline" className={QUOTATION_STATUS_COLOR[q.status as QuotationStatus]}>
                        {QUOTATION_STATUS_LABEL[q.status as QuotationStatus]}
                      </Badge>
                    </div>
                    <div className="mt-0.5 truncate text-sm font-medium">{q.customer_name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {q.product_name} · {q.quantity} ตัว · {formatDateTH(q.created_at, "d MMM yy")}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-base font-bold">{formatBaht(Number(q.total))}</div>
                    <div className="text-[11px] text-muted-foreground">มัดจำ {formatBaht(Number(q.deposit_amount))}</div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
