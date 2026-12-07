"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn, formatBaht } from "@/lib/utils";
import { RecordPaymentDialog, type RecordPaymentJob } from "./record-payment-dialog";
import type { PayStatus } from "@/lib/jobs/payment-status";

// ป้ายสถานะเงินของงาน — กดเพื่อบันทึกรับเงินได้เลย (ไม่ต้องเข้าหน้างาน)
export function PaymentStatusChip({
  job,
  status,
  remaining,
  disabled,
  className,
}: {
  job: RecordPaymentJob;
  status: PayStatus | "none";
  remaining: number;
  disabled?: boolean; // งานยกเลิก/ไม่มีราคา → แสดง "—"
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  if (disabled || status === "none") {
    return <span className={cn("text-xs text-muted-foreground", className)}>—</span>;
  }

  const base = "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition";

  if (status === "paid") {
    return (
      <span className={cn(base, "bg-emerald-500/15 text-emerald-300", className)}>🟢 ครบ</span>
    );
  }

  const label = status === "unpaid" ? "🔴 ยังไม่จ่าย" : `🟡 ค้าง ${formatBaht(remaining)}`;
  const tone = status === "unpaid"
    ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
    : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25";

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        className={cn(base, tone, "min-h-[32px] cursor-pointer", className)}
        title="แตะเพื่อบันทึกรับเงิน"
      >
        {label}
      </button>
      <RecordPaymentDialog
        job={job}
        open={open}
        onOpenChange={setOpen}
        onSaved={() => { setOpen(false); router.refresh(); }}
      />
    </>
  );
}
