"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Upload, ChevronDown, Undo2, Wallet } from "lucide-react";
import { formatBaht, cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import { addPayment, updatePayment } from "@/app/(admin)/jobs/payment-actions";
import { uploadToR2 } from "@/lib/storage/upload-client";

const MAX_SLIP_SIZE = 10 * 1024 * 1024;

export type RecordPaymentJob = {
  id: string;
  jobCode: string;
  jobLabel?: string | null;
  customerName: string;
  net: number;
  paid: number;
  factoryCost: number;
};

export type ExistingPayment = {
  id: string;
  amount: number;
  paid_at: string;
  note: string | null;
  is_refund: boolean;
  slip_path?: string | null;
};

export function RecordPaymentDialog({
  job,
  payment,
  open,
  onOpenChange,
  onSaved,
}: {
  job: RecordPaymentJob;
  payment?: ExistingPayment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const isEdit = !!payment;

  // baseline = ยอดที่จ่ายแล้วโดยไม่รวมรายการนี้ (สำหรับพรีวิว)
  const oldSigned = payment ? (payment.is_refund ? -payment.amount : payment.amount) : 0;
  const baseline = job.paid - oldSigned;
  const remainingToFill = Math.max(0, job.net - baseline);

  const [amount, setAmount] = useState<string>(
    payment ? String(payment.amount) : remainingToFill > 0 ? String(remainingToFill) : "",
  );
  const [isRefund, setIsRefund] = useState<boolean>(payment?.is_refund ?? false);
  const [paidAt, setPaidAt] = useState<string>(
    payment ? toLocalInput(payment.paid_at) : toLocalInput(new Date().toISOString()),
  );
  const [note, setNote] = useState<string>(payment?.note ?? "");
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [showDetails, setShowDetails] = useState(isEdit);
  const [uploading, setUploading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const amountNum = Math.max(0, Number(amount) || 0);
  const coverPct = job.net > 0 && job.factoryCost > 0 ? Math.min(100, Math.ceil((job.factoryCost / job.net) * 100)) : 0;
  const coverAmount = Math.round((job.net * coverPct) / 100);

  // พรีวิวสด "หลังบันทึก"
  const preview = useMemo(() => {
    const afterPaid = baseline + (isRefund ? -amountNum : amountNum);
    const over = afterPaid - job.net;
    if (isRefund) {
      return { text: `หลังคืนเงิน: เก็บแล้ว ${formatBaht(Math.max(0, afterPaid))}`, tone: "text-muted-foreground" };
    }
    if (over > 0) return { text: `เกินยอด ${formatBaht(over)}`, tone: "text-amber-400" };
    if (over === 0 && job.net > 0) return { text: "จ่ายครบ ✓", tone: "text-emerald-400" };
    return { text: `หลังบันทึก: คงเหลือ ${formatBaht(Math.max(0, -over))}`, tone: "text-muted-foreground" };
  }, [baseline, isRefund, amountNum, job.net]);

  function fillPct(pct: number) {
    setIsRefund(false);
    setAmount(String(Math.round((job.net * pct) / 100)));
  }
  function fillRemaining() {
    setIsRefund(false);
    setAmount(String(remainingToFill));
  }
  function fillCover() {
    setIsRefund(false);
    setAmount(String(coverAmount));
  }

  async function handleSave() {
    if (!amount || amountNum <= 0) {
      toast({ title: "กรุณาใส่จำนวนเงิน", variant: "destructive" });
      return;
    }

    let slipPath: string | null | undefined = undefined; // undefined = ไม่เปลี่ยน
    if (slipFile) {
      if (slipFile.size > MAX_SLIP_SIZE) {
        toast({ title: "สลิปใหญ่เกิน 10MB", variant: "destructive" });
        return;
      }
      setUploading(true);
      const ext = slipFile.name.split(".").pop() ?? "jpg";
      const path = `${job.id}/slips/${Date.now()}.${ext}`;
      const up = await uploadToR2(path, slipFile);
      setUploading(false);
      if (!up.ok) {
        toast({ title: "อัปโหลดสลิปไม่สำเร็จ", description: up.error, variant: "destructive" });
        return;
      }
      slipPath = path;
    } else if (!isEdit) {
      slipPath = null;
    }

    startTransition(async () => {
      const input = {
        amount: amountNum,
        is_refund: isRefund,
        paid_at: new Date(paidAt).toISOString(),
        note: note || null,
        ...(slipPath !== undefined ? { slip_path: slipPath } : {}),
      };
      const result = isEdit
        ? await updatePayment(payment!.id, job.id, input)
        : await addPayment(job.id, input);
      if (result.ok) {
        toast({ title: isEdit ? "แก้ไขรายการแล้ว" : "บันทึกรับเงินแล้ว" });
        reset();
        onOpenChange(false);
        onSaved ? onSaved() : router.refresh();
      } else {
        toast({ title: "บันทึกไม่สำเร็จ", description: result.error, variant: "destructive" });
      }
    });
  }

  function reset() {
    setSlipFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className={cn("inline-flex items-center gap-2", isRefund && "text-rose-400")}>
            {isRefund ? <Undo2 className="h-5 w-5" /> : <Wallet className="h-5 w-5 text-emerald-400" />}
            {isEdit ? "แก้ไขรายการเงิน" : isRefund ? "คืนเงิน" : "บันทึกรับเงิน"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* หัว: งาน + ยอด */}
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="text-sm font-medium">
              <span className="font-mono">{job.jobCode}</span>
              {job.jobLabel ? ` · ${job.jobLabel}` : ""} · {job.customerName}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
              <div>
                <div className="text-[10px] text-muted-foreground">ยอดสุทธิ</div>
                <div className="font-mono font-semibold">{formatBaht(job.net)}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">รับแล้ว</div>
                <div className="font-mono font-semibold text-emerald-400">{formatBaht(job.paid)}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">คงเหลือ</div>
                <div className={cn("font-mono font-semibold", job.net - job.paid > 0 ? "text-amber-400" : "text-emerald-400")}>
                  {formatBaht(Math.max(0, job.net - job.paid))}
                </div>
              </div>
            </div>
          </div>

          {job.net <= 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-300">
              ⚠️ งานนี้ยังไม่ได้ใส่ราคา — บันทึกได้ แต่สถานะอาจไม่ครบถ้วน
            </div>
          )}

          {/* ยอดเงิน (บนสุด + autofocus) */}
          <div className="space-y-2">
            <Label className="text-xs">จำนวนเงิน (บาท)</Label>
            <Input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSave(); } }}
              placeholder="0.00"
              className="h-11 text-lg font-semibold"
            />
            <div className={cn("text-xs font-medium", preview.tone)}>{preview.text}</div>
          </div>

          {/* ปุ่มลัด (ซ่อนตอนคืนเงิน) */}
          {!isRefund && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                <QuickBtn onClick={() => fillPct(30)}>มัดจำ 30%</QuickBtn>
                <QuickBtn onClick={() => fillPct(50)}>มัดจำ 50%</QuickBtn>
                <QuickBtn onClick={() => fillPct(70)}>มัดจำ 70%</QuickBtn>
                {remainingToFill > 0 && (
                  <button
                    type="button"
                    onClick={fillRemaining}
                    className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-emerald-500"
                  >
                    รับส่วนที่เหลือ {formatBaht(remainingToFill)}
                  </button>
                )}
              </div>
              {coverPct > 0 && (
                <button
                  type="button"
                  onClick={fillCover}
                  className="flex w-full items-center justify-between gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-200 transition hover:border-amber-400"
                >
                  <span>📦 มัดจำครอบค่าโรงงาน ({coverPct}%)</span>
                  <span className="font-mono font-bold tabular-nums">{formatBaht(coverAmount)}</span>
                </button>
              )}
            </div>
          )}

          {/* รายละเอียดเพิ่มเติม (พับได้) + สลิป */}
          <div className="space-y-2">
            <Label className="text-xs">แนบสลิป (รูป/PDF ≤ 10MB)</Label>
            <div
              className="flex cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-border bg-card/40 p-3 text-sm text-muted-foreground hover:border-primary/50"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              {slipFile ? slipFile.name : isEdit && payment?.slip_path ? "มีสลิปอยู่แล้ว — เลือกไฟล์เพื่อเปลี่ยน" : "คลิกเพื่อเลือกไฟล์ (ไม่บังคับ)"}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setSlipFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition", showDetails && "rotate-180")} /> รายละเอียดเพิ่มเติม
          </button>
          {showDetails && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">วันที่/เวลาที่จ่าย</Label>
                <Input type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">หมายเหตุ</Label>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="เช่น โอนผ่าน SCB" />
              </div>
            </div>
          )}

          {/* สลับโหมดคืนเงิน */}
          <button
            type="button"
            onClick={() => setIsRefund((v) => !v)}
            className={cn("text-xs underline-offset-2 hover:underline", isRefund ? "text-emerald-400" : "text-rose-400")}
          >
            {isRefund ? "↩ กลับเป็นรับเงิน" : "นี่คือการคืนเงิน"}
          </button>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => { reset(); onOpenChange(false); }}>ยกเลิก</Button>
          <Button
            onClick={handleSave}
            disabled={isPending || uploading || !amount}
            className={cn(isRefund && "bg-rose-600 text-white hover:bg-rose-500")}
          >
            {uploading ? "อัปโหลดสลิป..." : isPending ? "บันทึก..." : isEdit ? "บันทึกการแก้ไข" : "บันทึก"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function QuickBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md border border-border bg-card/40 px-2.5 py-1 text-xs transition hover:border-emerald-400/50"
    >
      {children}
    </button>
  );
}

// ISO → ค่า datetime-local (เวลาเครื่อง)
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 16);
}
