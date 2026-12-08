"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Wallet, Save, ArrowUpRight, ArrowDownRight, ArrowRight } from "lucide-react";
import { formatBaht, formatDateTH } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import { saveBankBalance } from "@/app/(admin)/reports/cash-actions";

// ศูนย์ควบคุมเงินสด — แถบพระเอกบนสุดของ Dashboard (กระแสเงินสดคือหัวใจของร้าน)
export function CashCommandCenter({
  effectiveCash,
  savedBalance,
  savedBalanceAt,
  deltaIn,
  deltaOut,
  factoryPayable,
  withdrawableNow,
  outstandingReceivable,
}: {
  effectiveCash: number;
  savedBalance: number | null;
  savedBalanceAt: string | null;
  deltaIn: number;
  deltaOut: number;
  factoryPayable: number;
  withdrawableNow: number;
  outstandingReceivable: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<string>("");

  const isAnchored = savedBalance != null;

  function handleSave() {
    const amount = Math.max(0, Number(value) || 0);
    startTransition(async () => {
      const r = await saveBankBalance({ amount });
      if (r.ok) {
        toast({ title: "ตั้งยอดเงินตั้งต้นแล้ว ✓ ระบบจะบวก-ลบตามเงินเข้า-ออกให้เอง" });
        setEditing(false);
        router.refresh();
      } else {
        toast({ title: "บันทึกไม่สำเร็จ", description: r.error, variant: "destructive" });
      }
    });
  }

  // แบ่งเงินสดก้อนปัจจุบันเป็น 3 ส่วน (กันจ่ายโรงงาน / ถอนได้ / ทุนหมุนเวียน)
  const cashPos = Math.max(0, effectiveCash);
  const reserve = Math.min(Math.max(0, factoryPayable), cashPos);
  const withdraw = Math.min(Math.max(0, withdrawableNow), cashPos - reserve);
  const working = Math.max(0, cashPos - reserve - withdraw);
  const pct = (n: number) => (cashPos > 0 ? (n / cashPos) * 100 : 0);

  const metrics = [
    { label: "ต้องจ่ายโรงงาน", value: factoryPayable, href: "/reports/factory-payables" },
    { label: "ถอนได้จริง", value: withdrawableNow, href: "/reports/finance" },
    { label: "ลูกค้าค้างจ่าย", value: outstandingReceivable, href: "/reports/receivables" },
    { label: "ทุนหมุนเวียน", value: working, href: "/reports/finance" },
  ];

  return (
    <div
      className="rounded-2xl p-4 text-white sm:p-5"
      style={{ background: "linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)" }}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        {/* ยอดเงินสด + ตั้งยอดจริง */}
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-white/85">
            <Wallet className="h-3.5 w-3.5" /> เงินในบัญชีตอนนี้
            {isAnchored ? <span className="text-emerald-200">· อัปเดตอัตโนมัติ</span> : <span>· (ประมาณ)</span>}
          </div>

          {editing ? (
            <div className="mt-2 flex items-center gap-2">
              <Input
                type="number"
                inputMode="numeric"
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSave()}
                placeholder={String(Math.round(effectiveCash))}
                className="h-9 w-40 border-white/30 bg-white/15 text-white placeholder:text-white/50"
              />
              <Button size="sm" onClick={handleSave} disabled={isPending} className="h-9 bg-white text-blue-700 hover:bg-white/90">
                <Save className="h-4 w-4" /> ตั้งยอด
              </Button>
              <button type="button" onClick={() => setEditing(false)} className="text-xs text-white/80 hover:text-white">
                ยกเลิก
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => { setValue(String(Math.round(effectiveCash))); setEditing(true); }}
              className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-left"
            >
              <span className="font-display text-3xl font-bold tabular-nums sm:text-4xl">{formatBaht(effectiveCash)}</span>
              <span className="rounded-md bg-white/15 px-2 py-0.5 text-xs text-white/90 hover:bg-white/25">✎ ตั้งยอดจริง</span>
            </button>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/85">
            {isAnchored && savedBalanceAt && (
              <span>ตั้งไว้ {formatBaht(savedBalance!)} ({formatDateTH(savedBalanceAt, "d MMM")})</span>
            )}
            {deltaIn > 0 && <span className="inline-flex items-center gap-0.5"><ArrowUpRight className="h-3 w-3" /> เข้า {formatBaht(deltaIn)}</span>}
            {deltaOut > 0 && <span className="inline-flex items-center gap-0.5"><ArrowDownRight className="h-3 w-3" /> ออก {formatBaht(deltaOut)}</span>}
          </div>
        </div>

        {/* ตัวเลขเงินสำคัญ 4 ช่อง */}
        <div className="grid shrink-0 grid-cols-2 gap-2 lg:w-[320px]">
          {metrics.map((m) => (
            <Link
              key={m.label}
              href={m.href}
              className="rounded-xl bg-white/15 px-3 py-2 transition hover:bg-white/25"
            >
              <div className="text-[11px] text-white/85">{m.label}</div>
              <div className="font-mono text-base font-bold tabular-nums sm:text-lg">{formatBaht(m.value)}</div>
            </Link>
          ))}
        </div>
      </div>

      {/* แถบแบ่งเงินสด */}
      {cashPos > 0 ? (
        <div className="mt-4">
          <div className="flex h-2 overflow-hidden rounded-full bg-white/20">
            <div style={{ width: `${pct(withdraw)}%`, background: "#a7f3d0" }} />
            <div style={{ width: `${pct(reserve)}%`, background: "#fde68a" }} />
            <div style={{ width: `${pct(working)}%`, background: "#bfdbfe" }} />
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-white/90">
            <span>● ถอนได้ {formatBaht(withdraw)}</span>
            <span>● กันจ่ายโรงงาน {formatBaht(reserve)}</span>
            <span>● ทุนหมุนเวียน {formatBaht(working)}</span>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-2 rounded-lg bg-white/15 px-3 py-2 text-xs text-white">
          <ArrowRight className="h-3.5 w-3.5" /> เงินสดไม่พอ/ติดลบ — ต้องเก็บเงินลูกค้าหรือพักจ่ายโรงงานก่อน
        </div>
      )}
    </div>
  );
}
