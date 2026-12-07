"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Pencil, Receipt, ExternalLink, Wallet, TrendingUp, TrendingDown } from "lucide-react";
import { PAYMENT_TYPE_LABEL } from "@/lib/constants";
import { formatBaht, formatDateTH, cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import { deletePayment, createSignedSlipUrl } from "@/app/(admin)/jobs/payment-actions";
import { netAmount, paidAmount, paymentStatus } from "@/lib/jobs/payment-status";
import { PaymentRequestDialog } from "./payment-request-dialog";
import { RecordPaymentDialog, type ExistingPayment } from "./record-payment-dialog";
import { DiscountEditor } from "./discount-editor";
import type { Payment } from "@/lib/types/database";

type PaymentChannel = {
  channel_type: string;
  external_id: string | null;
  display_name: string | null;
};

type PaymentShopInfo = {
  shop_name: string | null;
  phone: string | null;
  bank_info: string | null;
};

type BillLineItem = {
  product_type: string | null;
  collar_type: string | null;
  description: string | null;
  quantity: number;
  unit_sale_price: number;
};

export function JobPayments({
  jobId,
  jobCode,
  jobLabel,
  trackToken,
  customerName,
  customerPhone,
  customerChannels,
  lineItems = [],
  quantity = 0,
  productType,
  shopInfo,
  salePrice,
  discount,
  cost,
  shippingCost,
  otherCost,
  payments,
}: {
  jobId: string;
  jobCode: string;
  jobLabel: string | null;
  trackToken: string;
  customerName: string;
  customerPhone: string | null;
  customerChannels: PaymentChannel[];
  lineItems?: BillLineItem[];
  quantity?: number;
  productType?: string | null;
  shopInfo: PaymentShopInfo | null;
  salePrice: number;
  discount: number;
  cost: number;
  shippingCost: number;
  otherCost: number;
  payments: Payment[];
}) {
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  const [editing, setEditing] = useState<ExistingPayment | null>(null);
  const [, startTransition] = useTransition();

  // salePrice ที่ส่งเข้ามารวมค่าส่งลูกค้าแล้ว → ใช้ helper กลาง (customer_shipping_fee = 0 กันบวกซ้ำ)
  const netAmountValue = netAmount({ sale_price: salePrice, discount, customer_shipping_fee: 0 });
  const paid = paidAmount(payments);
  const outstanding = Math.max(0, netAmountValue - paid);
  const status = paymentStatus(netAmountValue, paid);

  // Profit = ราคาสุทธิ - ต้นทุน - ค่าส่ง - ค่าอื่น
  const totalCost = Number(cost) + Number(shippingCost) + Number(otherCost);
  const profit = netAmountValue - totalCost;
  const margin = netAmountValue > 0 ? (profit / netAmountValue) * 100 : 0;

  async function handleViewSlip(slipPath: string) {
    const result = await createSignedSlipUrl(slipPath);
    window.open(result.url, "_blank");
  }

  function handleDelete(id: string) {
    if (!confirm("ลบรายการชำระนี้?")) return;
    startTransition(async () => {
      const result = await deletePayment(id, jobId);
      if (!result.ok) toast({ title: "ลบไม่สำเร็จ", description: result.error, variant: "destructive" });
      else {
        toast({ title: "ลบแล้ว" });
        router.refresh();
      }
    });
  }

  const dialogJob = {
    id: jobId,
    jobCode,
    jobLabel,
    customerName,
    net: netAmountValue,
    paid,
    factoryCost: Number(cost),
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="inline-flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-400" /> สรุปการเงิน
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            <DiscountEditor jobId={jobId} salePrice={Number(salePrice)} currentDiscount={Number(discount)} />
            {outstanding > 0 && (
              <PaymentRequestDialog
                jobCode={jobCode}
                jobLabel={jobLabel}
                trackToken={trackToken}
                customerName={customerName}
                phone={customerPhone}
                channels={customerChannels}
                lineItems={lineItems}
                quantity={quantity}
                productType={productType}
                salePrice={netAmountValue}
                totalPaid={paid}
                factoryCost={Number(cost)}
                shopInfo={shopInfo}
              />
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className={`grid gap-3 ${discount > 0 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
            <SummaryItem label="ราคาเต็ม" value={formatBaht(Number(salePrice))} />
            {discount > 0 && (
              <SummaryItem
                label={`ส่วนลด (${((discount / Number(salePrice)) * 100).toFixed(0)}%)`}
                value={`-${formatBaht(Number(discount))}`}
                accent="text-rose-400"
              />
            )}
            <SummaryItem
              label={discount > 0 ? "ราคาสุทธิ" : "ชำระแล้ว"}
              value={discount > 0 ? formatBaht(netAmountValue) : formatBaht(paid)}
              accent={discount > 0 ? "text-foreground" : "text-emerald-400"}
            />
            <SummaryItem
              label="คงเหลือ"
              value={formatBaht(outstanding)}
              accent={outstanding > 0 ? "text-amber-400" : "text-emerald-400"}
            />
          </div>
          {discount > 0 && (
            <div className="mt-3 text-xs text-muted-foreground">
              ชำระแล้ว: <span className="font-semibold text-emerald-400">{formatBaht(paid)}</span>
            </div>
          )}
          <div className="mt-4">
            <PaymentStatusBadge status={status} outstanding={outstanding} />
          </div>
        </CardContent>
      </Card>

      {/* Profit summary — admin view */}
      <ProfitCard
        netAmount={netAmountValue}
        cost={Number(cost)}
        shippingCost={Number(shippingCost)}
        otherCost={Number(otherCost)}
        totalCost={totalCost}
        profit={profit}
        margin={margin}
      />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>รายการชำระ ({payments.length})</CardTitle>
          <Button size="sm" onClick={() => setRecording(true)}>
            <Plus className="h-4 w-4" /> บันทึกรับเงิน
          </Button>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">ยังไม่มีการชำระเงิน</p>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-md border border-border bg-card/40 p-3"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-full",
                        p.type === "refund" ? "bg-red-500/20" : p.type === "deposit" ? "bg-amber-500/20" : "bg-emerald-500/20"
                      )}
                    >
                      <Receipt
                        className={cn(
                          "h-5 w-5",
                          p.type === "refund" ? "text-red-400" : p.type === "deposit" ? "text-amber-400" : "text-emerald-400"
                        )}
                      />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{PAYMENT_TYPE_LABEL[p.type]}</Badge>
                        <span className="font-semibold tabular-nums">
                          {p.type === "refund" ? "-" : ""}{formatBaht(Number(p.amount))}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {formatDateTH(p.paid_at, "d MMM yy HH:mm")}
                        {p.note && ` · ${p.note}`}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {p.slip_path && (
                      <Button variant="ghost" size="icon" onClick={() => handleViewSlip(p.slip_path!)}>
                        <ExternalLink className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setEditing({
                          id: p.id,
                          amount: Number(p.amount),
                          paid_at: p.paid_at,
                          note: p.note,
                          is_refund: p.type === "refund",
                          slip_path: p.slip_path,
                        })
                      }
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => handleDelete(p.id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* บันทึกรับเงินใหม่ */}
      <RecordPaymentDialog
        job={dialogJob}
        open={recording}
        onOpenChange={setRecording}
        onSaved={() => router.refresh()}
      />

      {/* แก้ไขรายการ */}
      {editing && (
        <RecordPaymentDialog
          job={dialogJob}
          payment={editing}
          open={!!editing}
          onOpenChange={(o) => { if (!o) setEditing(null); }}
          onSaved={() => { setEditing(null); router.refresh(); }}
        />
      )}
    </div>
  );
}

function PaymentStatusBadge({
  status,
  outstanding,
}: {
  status: "paid" | "partial" | "unpaid";
  outstanding: number;
}) {
  if (status === "paid") {
    return (
      <Badge variant="success" className="text-xs">
        ✓ ชำระครบแล้ว{outstanding < 0 ? ` (เกิน ${formatBaht(-outstanding)})` : ""}
      </Badge>
    );
  }
  if (status === "partial") {
    return <Badge variant="warning" className="text-xs">⏳ ชำระบางส่วน — รอเก็บ {formatBaht(outstanding)}</Badge>;
  }
  return <Badge variant="destructive" className="text-xs">⚠ ยังไม่ชำระ</Badge>;
}

function SummaryItem({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-md border border-border bg-card/40 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-lg font-bold tabular-nums", accent)}>{value}</div>
    </div>
  );
}

function ProfitCard({
  netAmount,
  cost,
  shippingCost,
  otherCost,
  totalCost,
  profit,
  margin,
}: {
  netAmount: number;
  cost: number;
  shippingCost: number;
  otherCost: number;
  totalCost: number;
  profit: number;
  margin: number;
}) {
  const isPositive = profit >= 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="inline-flex items-center gap-2">
          {isPositive ? (
            <TrendingUp className="h-5 w-5 text-emerald-400" />
          ) : (
            <TrendingDown className="h-5 w-5 text-rose-400" />
          )}
          กำไรของงานนี้
          <Badge variant="outline" className="ml-1 text-[10px] text-muted-foreground">
            สำหรับ admin
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Breakdown */}
        <div className="space-y-2 rounded-md border border-border bg-card/40 p-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">ราคาสุทธิ (หลังหักส่วนลด)</span>
            <span className="font-mono font-semibold text-foreground">{formatBaht(netAmount)}</span>
          </div>
          <div className="flex items-center justify-between text-rose-400">
            <span>− ต้นทุนผลิต</span>
            <span className="font-mono">{formatBaht(cost)}</span>
          </div>
          <div className="flex items-center justify-between text-rose-400">
            <span>− ค่าส่ง</span>
            <span className="font-mono">{formatBaht(shippingCost)}</span>
          </div>
          <div className="flex items-center justify-between text-rose-400">
            <span>− ค่าอื่นๆ</span>
            <span className="font-mono">{formatBaht(otherCost)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
            <span>รวมต้นทุนทั้งหมด</span>
            <span className="font-mono">{formatBaht(totalCost)}</span>
          </div>
        </div>

        {/* Profit display */}
        <div
          className={cn(
            "mt-3 rounded-md border-2 p-3 text-center",
            isPositive ? "border-emerald-500/40 bg-emerald-500/10" : "border-rose-500/40 bg-rose-500/10",
          )}
        >
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">กำไรสุทธิ</div>
          <div
            className={cn(
              "font-display text-2xl font-bold tabular-nums sm:text-3xl",
              isPositive ? "text-emerald-400" : "text-rose-400",
            )}
          >
            {profit < 0 ? "-" : ""}
            {formatBaht(Math.abs(profit))}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Margin:{" "}
            <span className={isPositive ? "font-semibold text-emerald-400" : "font-semibold text-rose-400"}>
              {margin.toFixed(1)}%
            </span>
          </div>
        </div>

        {totalCost === 0 && (
          <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-amber-300">
            💡 ยังไม่ได้กรอกต้นทุน — กำไรอาจไม่แม่นยำ ใส่ค่าใน tab &quot;รายละเอียด&quot; → ต้นทุน/ค่าส่ง/ค่าอื่น
          </div>
        )}
      </CardContent>
    </Card>
  );
}
