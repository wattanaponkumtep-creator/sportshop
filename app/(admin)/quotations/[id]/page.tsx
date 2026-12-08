import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ArrowLeft, Shirt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PrintButton } from "@/components/jobs/print-button";
import { QuotationActions } from "@/components/pricing/quotation-actions";
import { formatBaht, formatDateTH } from "@/lib/utils";
import { QUOTATION_STATUS_COLOR, QUOTATION_STATUS_LABEL } from "@/lib/constants";
import type { Quotation, QuotationItem, QuotationStatus } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function QuotationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const [{ data }, { data: shopRows }] = await Promise.all([
    supabase.from("quotations").select("*").eq("id", id).maybeSingle(),
    supabase.from("shop_info").select("*").eq("id", 1).limit(1),
  ]);
  if (!data) notFound();
  const q = data as Quotation;
  const shop = (shopRows && shopRows[0]) as Record<string, string | null> | undefined;
  const items = (q.items ?? []) as QuotationItem[];

  return (
    <>
      {/* Controls + admin actions (not printed) */}
      <div className="print:hidden">
        <div className="container space-y-4 p-3 sm:p-4 md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href="/quotations" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> ใบเสนอราคาทั้งหมด
            </Link>
            <PrintButton />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
            <div className="order-2 lg:order-1" />
            <div className="order-1 space-y-3 lg:order-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">สถานะ</span>
                <Badge variant="outline" className={QUOTATION_STATUS_COLOR[q.status]}>
                  {QUOTATION_STATUS_LABEL[q.status as QuotationStatus]}
                </Badge>
              </div>
              <QuotationActions id={q.id} status={q.status} convertedJobId={q.converted_job_id} />
            </div>
          </div>
        </div>
      </div>

      {/* Quotation document */}
      <div className="invoice-doc mx-auto max-w-[800px] bg-white p-6 text-black shadow-lg print:m-0 print:max-w-none print:p-0 print:shadow-none sm:p-10">
        <div className="mb-6 flex items-start justify-between border-b-2 border-black pb-5">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600">
                <Shirt className="h-5 w-5 text-white" />
              </div>
              <h1 className="text-2xl font-bold text-blue-700">{shop?.shop_name ?? "SportShop"}</h1>
            </div>
            {shop?.address && <p className="mt-1 text-xs text-gray-600">{shop.address}</p>}
            <div className="mt-1 text-xs text-gray-600">
              {shop?.phone && <span>โทร: {shop.phone}</span>}
              {shop?.email && <span className="ml-3">อีเมล: {shop.email}</span>}
            </div>
            {shop?.tax_id && <p className="mt-0.5 text-xs text-gray-600">เลขประจำตัวผู้เสียภาษี: {shop.tax_id}</p>}
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold uppercase tracking-wider">ใบเสนอราคา</div>
            <div className="mt-1 text-xs text-gray-600">QUOTATION</div>
            <div className="mt-3 text-sm">
              <div>เลขที่: <span className="font-mono font-semibold">{q.quote_code}</span></div>
              <div className="text-xs text-gray-600">วันที่: {formatDateTH(q.created_at, "d MMMM yyyy")}</div>
              {q.valid_until && (
                <div className="text-xs text-gray-600">ยืนราคาถึง: {formatDateTH(q.valid_until, "d MMM yyyy")}</div>
              )}
            </div>
          </div>
        </div>

        {/* Customer */}
        <div className="mb-6">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-gray-500">เสนอราคาให้</h3>
          <p className="text-sm font-semibold">{q.customer_name}</p>
          {q.customer_phone && <p className="text-xs text-gray-700">โทร: {q.customer_phone}</p>}
        </div>

        {/* Items */}
        <table className="mb-5 w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black bg-gray-100">
              <th className="p-2 text-left text-xs font-semibold uppercase tracking-wider">รายการ</th>
              <th className="p-2 text-right text-xs font-semibold uppercase tracking-wider">จำนวน</th>
              <th className="p-2 text-right text-xs font-semibold uppercase tracking-wider">ราคา/หน่วย</th>
              <th className="p-2 text-right text-xs font-semibold uppercase tracking-wider">รวม</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} className="border-b border-gray-200">
                <td className="p-2 text-sm">{it.label}</td>
                <td className="p-2 text-right font-mono text-sm">{it.qty}</td>
                <td className="p-2 text-right font-mono text-sm">{formatBaht(it.unit)}</td>
                <td className="p-2 text-right font-mono text-sm">{formatBaht(it.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} className="p-2 pr-4 text-right text-sm">ยอดรวมย่อย</td>
              <td className="p-2 text-right font-mono text-sm font-semibold">{formatBaht(Number(q.subtotal))}</td>
            </tr>
            {Number(q.discount) > 0 && (
              <tr>
                <td colSpan={3} className="p-2 pr-4 text-right text-sm text-rose-700">ส่วนลด</td>
                <td className="p-2 text-right font-mono text-sm text-rose-700">-{formatBaht(Number(q.discount))}</td>
              </tr>
            )}
            <tr className="border-t-2 border-black">
              <td colSpan={3} className="p-2 pr-4 text-right text-base font-bold uppercase">ยอดรวมสุทธิ</td>
              <td className="p-2 text-right font-mono text-lg font-bold text-blue-700">{formatBaht(Number(q.total))}</td>
            </tr>
            <tr>
              <td colSpan={3} className="p-2 pr-4 text-right text-sm">มัดจำ {Number(q.deposit_pct)}%</td>
              <td className="p-2 text-right font-mono text-sm font-semibold">{formatBaht(Number(q.deposit_amount))}</td>
            </tr>
            <tr>
              <td colSpan={3} className="p-2 pr-4 text-right text-sm">คงเหลือก่อนส่งมอบ</td>
              <td className="p-2 text-right font-mono text-sm">{formatBaht(Number(q.total) - Number(q.deposit_amount))}</td>
            </tr>
          </tfoot>
        </table>

        {/* Bank info */}
        {shop?.bank_info && (
          <div className="mb-5 rounded-md border-l-4 border-l-blue-600 bg-gray-50 p-3 text-sm">
            <div className="text-xs font-semibold uppercase tracking-wider text-gray-500">ช่องทางการชำระเงิน</div>
            <p className="mt-1 whitespace-pre-wrap">{shop.bank_info}</p>
          </div>
        )}

        {/* Notes */}
        {q.note && (
          <div className="mb-5 border-t border-dashed border-gray-300 pt-3 text-xs text-gray-600">
            <strong className="text-gray-700">หมายเหตุ:</strong> {q.note}
          </div>
        )}

        <div className="mt-10 grid grid-cols-2 gap-10 text-center text-xs text-gray-600 print:mt-16">
          <div><div className="mt-12 border-t border-black pt-1">ผู้เสนอราคา</div></div>
          <div><div className="mt-12 border-t border-black pt-1">ผู้อนุมัติ / ลูกค้า</div></div>
        </div>
      </div>

      <style>{`
        @media print {
          body { background: white !important; color: black !important; }
          @page { margin: 1cm; }
        }
      `}</style>
    </>
  );
}
