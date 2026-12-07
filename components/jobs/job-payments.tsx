"use client";
import { useState, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, Trash2, Receipt, Upload, ExternalLink, Wallet, TrendingUp, TrendingDown } from "lucide-react";
import { PAYMENT_TYPE_LABEL } from "@/lib/constants";
import { formatBaht, formatDateTH, cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import { addPayment, deletePayment, createSignedSlipUrl } from "@/app/(admin)/jobs/payment-actions";
import { uploadToR2 } from "@/lib/storage/upload-client";
import { PaymentRequestDialog } from "./payment-request-dialog";
import { DiscountEditor } from "./discount-editor";
import type { Payment, PaymentType } from "@/lib/types/database";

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

const TYPES: PaymentType[] = ["deposit", "full", "refund"];
const MAX_SLIP_SIZE = 10 * 1024 * 1024;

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
  const [adding, setAdding] = useState(false);
  const [, startTransition] = useTransition();

  const paid = payments.reduce((sum, p) => {
    if (p.type === "refund") return sum - Number(p.amount);
    return sum + Number(p.amount);
  }, 0);
  const netAmount = Math.max(0, Number(salePrice) - Number(discount));
  const outstanding = netAmount - paid;

  // Profit = ราคาสุทธิ - ต้นทุน - ค่าส่ง - ค่าอื่น
  const totalCost = Number(cost) + Number(shippingCost) + Number(otherCost);
  const profit = netAmount - totalCost;
  const margin = netAmount > 0 ? (profit / netAmount) * 100 : 0;

  const status =
    outstanding <= 0 && paid > 0 ? "paid" : paid > 0 ? "partial" : "unpaid";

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
                salePrice={netAmount}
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
              value={discount > 0 ? formatBaht(netAmount) : formatBaht(paid)}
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
        netAmount={netAmount}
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
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> เพิ่มการชำระ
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

      <AddPaymentDialog
        jobId={jobId}
        netAmount={netAmount}
        paid={paid}
        outstanding={outstanding}
        factoryCost={Number(cost)}
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={() => router.refresh()}
      />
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

function AddPaymentDialog({
  jobId,
  netAmount,
  paid,
  outstanding,
  factoryCost,
  open,
  onClose,
  onSaved,
}: {
  jobId: string;
  netAmount: number;
  paid: number;
  outstanding: number;
  factoryCost: number;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<PaymentType>(outstanding > 0 ? "deposit" : "full");
  const [amount, setAmount] = useState(outstanding > 0 ? outstanding.toString() : "");

  // มัดจำที่ครอบค่าโรงงาน (กันต้องควักเงินเองจ่ายโรงงาน)
  const coverPct = netAmount > 0 && factoryCost > 0 ? Math.min(100, Math.ceil((factoryCost / netAmount) * 100)) : 0;
  const coverAmount = Math.round((netAmount * coverPct) / 100);

  // Quick-fill presets
  function fillDeposit(pct: number) {
    // มัดจำ = % ของราคาเต็ม (สุทธิ) — ปัดเป็นจำนวนเต็มบาท
    const value = Math.round((netAmount * pct) / 100);
    setType("deposit");
    setAmount(value.toString());
  }
  function fillCover() {
    setType("deposit");
    setAmount(coverAmount.toString());
  }
  function fillFull() {
    // ชำระเต็ม = จ่ายส่วนที่ค้างทั้งหมด
    setType(paid > 0 ? "full" : "full");
    setAmount(Math.max(0, outstanding).toString());
  }
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 16));
  const [note, setNote] = useState("");
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setType("deposit");
    setAmount("");
    setPaidAt(new Date().toISOString().slice(0, 16));
    setNote("");
    setSlipFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSubmit() {
    if (!amount || Number(amount) <= 0) {
      toast({ title: "กรุณาใส่จำนวนเงิน", variant: "destructive" });
      return;
    }

    let slipPath: string | null = null;

    if (slipFile) {
      if (slipFile.size > MAX_SLIP_SIZE) {
        toast({ title: "สลิปใหญ่เกิน 10MB", variant: "destructive" });
        return;
      }
      setUploading(true);
      const ext = slipFile.name.split(".").pop() ?? "jpg";
      slipPath = `${jobId}/slips/${Date.now()}.${ext}`;
      const up = await uploadToR2(slipPath, slipFile);
      setUploading(false);
      if (!up.ok) {
        toast({ title: "อัปโหลดสลิปไม่สำเร็จ", description: up.error, variant: "destructive" });
        return;
      }
    }

    startTransition(async () => {
      const result = await addPayment(jobId, {
        type,
        amount: Number(amount),
        paid_at: new Date(paidAt).toISOString(),
        slip_path: slipPath,
        note,
      });
      if (result.ok) {
        toast({ title: "บันทึกการชำระแล้ว" });
        reset();
        onClose();
        onSaved();
      } else {
        toast({ title: "บันทึกไม่สำเร็จ", description: result.error, variant: "destructive" });
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { reset(); onClose(); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เพิ่มการชำระเงิน</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {/* Quick calc */}
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">ราคาเต็ม (สุทธิ)</span>
              <span className="font-mono font-semibold">{formatBaht(netAmount)}</span>
            </div>
            {paid > 0 && (
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="text-muted-foreground">ชำระแล้ว / คงเหลือ</span>
                <span className="font-mono">
                  <span className="text-emerald-400">{formatBaht(paid)}</span>
                  {" / "}
                  <span className="text-amber-400">{formatBaht(outstanding)}</span>
                </span>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="outline" onClick={() => fillDeposit(30)}>
                มัดจำ 30%
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => fillDeposit(50)}>
                มัดจำ 50%
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => fillDeposit(70)}>
                มัดจำ 70%
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={fillFull}
                className="bg-emerald-600 text-white hover:bg-emerald-500"
              >
                {paid > 0 ? "จ่ายส่วนที่เหลือ" : "ชำระเต็มจำนวน"}
              </Button>
            </div>
            {coverPct > 0 && (
              <button
                type="button"
                onClick={fillCover}
                className="mt-2 flex w-full items-center justify-between gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-200 transition hover:border-amber-400"
              >
                <span>📦 มัดจำครอบค่าโรงงาน ({coverPct}%)</span>
                <span className="font-mono font-bold tabular-nums">{formatBaht(coverAmount)}</span>
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>ประเภท</Label>
              <Select value={type} onValueChange={(v: PaymentType) => setType(v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES.map((t) => <SelectItem key={t} value={t}>{PAYMENT_TYPE_LABEL[t]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>จำนวนเงิน (บาท) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>วันที่/เวลาชำระ</Label>
            <Input type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label>แนบสลิป (เลือกไฟล์ภาพ/PDF — สูงสุด 10MB)</Label>
            <div
              className="flex cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-border bg-card/40 p-4 text-sm text-muted-foreground hover:border-primary/50"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              {slipFile ? slipFile.name : "คลิกเพื่อเลือกไฟล์ (Optional)"}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setSlipFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="space-y-2">
            <Label>หมายเหตุ</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="เช่น โอนผ่าน SCB, มัดจำ 50%" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { reset(); onClose(); }}>ยกเลิก</Button>
          <Button onClick={handleSubmit} disabled={isPending || uploading || !amount}>
            {uploading ? "อัปโหลดสลิป..." : isPending ? "บันทึก..." : "บันทึก"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
