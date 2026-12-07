"use client";
import { useState, useTransition } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import { formatBaht, formatDateTH } from "@/lib/utils";
import { AlertTriangle, Check, X, Link2, Loader2, Search, RotateCcw } from "lucide-react";
import { confirmSlip, rejectSlip, restoreSlip, getOpenJobsForCustomer } from "@/app/(admin)/payments/inbox/actions";
import type { OpenJob } from "@/lib/jobs/suggest-slip-job";

export type SlipCardData = {
  id: string;
  status: string;
  imageUrl: string | null;
  amount: number | null;
  transferredAt: string | null;
  bank: string | null;
  senderName: string | null;
  reference: string | null;
  confidence: number | null;
  duplicate: boolean;
  lineUserId: string | null;
  lineName: string | null;
  customerId: string | null;
  customerName: string | null;
  suggestedJobId: string | null;
  error: string | null;
};

type CustomerOption = { id: string; name: string; phone: string | null };

export function SlipCard({
  slip,
  openJobs,
  customers,
}: {
  slip: SlipCardData;
  openJobs: OpenJob[];
  customers: CustomerOption[];
}) {
  const [isPending, startTransition] = useTransition();

  const [amount, setAmount] = useState(slip.amount != null ? String(slip.amount) : "");
  const [customerId, setCustomerId] = useState(slip.customerId ?? "");
  const [customerName, setCustomerName] = useState(slip.customerName ?? "");
  const [rememberLine, setRememberLine] = useState(true);

  const [jobs, setJobs] = useState<OpenJob[]>(openJobs);
  const [jobId, setJobId] = useState(slip.suggestedJobId ?? "");
  const [loadingJobs, setLoadingJobs] = useState(false);

  const [search, setSearch] = useState("");

  const lowConfidence = slip.confidence != null && slip.confidence < 0.8;

  function pickCustomer(c: CustomerOption) {
    setCustomerId(c.id);
    setCustomerName(c.name);
    setSearch("");
    setJobId("");
    setLoadingJobs(true);
    startTransition(async () => {
      const list = await getOpenJobsForCustomer(c.id);
      setJobs(list);
      if (list.length === 1) setJobId(list[0].id);
      setLoadingJobs(false);
    });
  }

  function handleConfirm() {
    if (!customerId) {
      toast({ title: "เลือกลูกค้าก่อน", variant: "destructive" });
      return;
    }
    if (!jobId) {
      toast({ title: "เลือกงานที่จะลงเงิน", variant: "destructive" });
      return;
    }
    const amt = parseFloat(amount.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast({ title: "ใส่จำนวนเงินให้ถูกต้อง", variant: "destructive" });
      return;
    }
    startTransition(async () => {
      const res = await confirmSlip({
        candidate_id: slip.id,
        job_id: jobId,
        customer_id: customerId,
        amount: amt,
        remember_line: !slip.customerId && rememberLine,
        line_display_name: slip.lineName,
      });
      if (res.ok) {
        toast({ title: `บันทึกรับเงิน ${formatBaht(amt)} แล้ว` });
      } else {
        toast({ title: "ยืนยันไม่สำเร็จ", description: res.error, variant: "destructive" });
      }
    });
  }

  function handleReject() {
    startTransition(async () => {
      const res = await rejectSlip(slip.id);
      if (!res.ok) toast({ title: "ไม่สำเร็จ", description: res.error, variant: "destructive" });
    });
  }

  function handleRestore() {
    startTransition(async () => {
      const res = await restoreSlip(slip.id);
      if (!res.ok) toast({ title: "ไม่สำเร็จ", description: res.error, variant: "destructive" });
    });
  }

  // กำลังอ่านอยู่
  if (slip.status === "processing") {
    return (
      <Card className="flex items-center gap-3 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        กำลังอ่านสลิป...
      </Card>
    );
  }

  // อ่านไม่ได้
  if (slip.status === "error") {
    return (
      <Card className="space-y-3 border-destructive/40 p-4">
        <div className="flex items-start gap-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-medium">อ่านสลิปไม่สำเร็จ</div>
            <div className="text-xs text-muted-foreground">{slip.error ?? "ไม่ทราบสาเหตุ"}</div>
          </div>
        </div>
        {slip.imageUrl && <SlipImage url={slip.imageUrl} />}
        <Button variant="outline" size="sm" onClick={handleReject} disabled={isPending}>
          <X className="h-3.5 w-3.5" /> ข้าม
        </Button>
      </Card>
    );
  }

  const isConfirmed = slip.status === "confirmed";
  const isNotSlip = slip.status === "not_slip";
  const filtered =
    search.trim().length > 0
      ? customers
          .filter((c) => {
            const q = search.trim().toLowerCase();
            return c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q);
          })
          .slice(0, 8)
      : [];

  return (
    <Card className="space-y-3 p-4">
      {/* คำเตือน */}
      {!isConfirmed && (lowConfidence || slip.duplicate) && (
        <div className="flex items-start gap-2 rounded-md bg-amber-500/10 p-2.5 text-xs text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="space-y-0.5">
            {slip.duplicate && <div>อาจเป็นสลิปซ้ำกับที่เคยส่งมาแล้ว — ตรวจกับแอปธนาคารก่อนยืนยัน</div>}
            {lowConfidence && <div>AI ไม่มั่นใจยอดที่อ่าน ({Math.round((slip.confidence ?? 0) * 100)}%) — ตรวจยอดอีกครั้ง</div>}
          </div>
        </div>
      )}

      <div className="flex gap-3">
        {slip.imageUrl && <SlipImage url={slip.imageUrl} />}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-2xl font-bold tabular-nums">
            {slip.amount != null ? formatBaht(slip.amount) : "— อ่านยอดไม่ได้"}
          </div>
          <div className="text-xs text-muted-foreground">
            {slip.transferredAt ? formatDateTH(slip.transferredAt) : "ไม่ทราบเวลาโอน"}
          </div>
          {slip.bank && <div className="text-xs text-muted-foreground">{slip.bank}</div>}
          {slip.senderName && <div className="truncate text-xs text-muted-foreground">ผู้โอน: {slip.senderName}</div>}
          {slip.reference && <div className="truncate text-[11px] text-muted-foreground">อ้างอิง: {slip.reference}</div>}
        </div>
      </div>

      {/* ชื่อ LINE + ลูกค้า */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {slip.lineName && <Badge variant="outline">LINE: {slip.lineName}</Badge>}
        {customerName ? (
          <Badge variant="secondary">
            {slip.customerId ? "ลูกค้า: " : "จะผูกกับ: "}
            {customerName}
          </Badge>
        ) : (
          <span className="text-muted-foreground">ยังไม่รู้ว่าเป็นลูกค้าคนไหน</span>
        )}
      </div>

      {/* ยืนยันแล้ว / ไม่ใช่สลิป → read-only + ปุ่มย้อนกลับ */}
      {isConfirmed ? (
        <div className="flex items-center justify-between rounded-md bg-emerald-500/10 p-2.5 text-xs text-emerald-300">
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5" /> ยืนยันแล้ว · {formatBaht(slip.amount)}
          </span>
        </div>
      ) : isNotSlip ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">AI ตัดว่าไม่ใช่สลิป</span>
          <Button variant="outline" size="sm" onClick={handleRestore} disabled={isPending}>
            <RotateCcw className="h-3.5 w-3.5" /> นี่คือสลิป
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* เลือกลูกค้า (ถ้ายังไม่ผูก) */}
          {!slip.customerId && (
            <div className="space-y-1.5">
              {!customerId ? (
                <div className="relative">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="ค้นหาลูกค้า (ชื่อ / เบอร์)"
                      className="pl-8"
                    />
                  </div>
                  {filtered.length > 0 && (
                    <div className="mt-1 max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-border bg-popover p-1">
                      {filtered.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => pickCustomer(c)}
                          className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          <span className="truncate">{c.name}</span>
                          {c.phone && <span className="ml-2 shrink-0 text-xs text-muted-foreground">{c.phone}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5 text-sm">
                  <span className="truncate">{customerName}</span>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => { setCustomerId(""); setCustomerName(""); setJobs([]); setJobId(""); }}
                  >
                    เปลี่ยน
                  </button>
                </div>
              )}
              {customerId && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={rememberLine}
                    onChange={(e) => setRememberLine(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                  />
                  <Link2 className="h-3 w-3" /> จำ LINE นี้ไว้กับลูกค้าคนนี้ (ครั้งต่อไปจับคู่เอง)
                </label>
              )}
            </div>
          )}

          {/* เลือกงาน */}
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <Select value={jobId} onValueChange={setJobId} disabled={!customerId || loadingJobs}>
              <SelectTrigger>
                <SelectValue placeholder={loadingJobs ? "กำลังโหลดงาน..." : jobs.length ? "เลือกงาน" : "ไม่มีงานค้าง"} />
              </SelectTrigger>
              <SelectContent>
                {jobs.map((j) => (
                  <SelectItem key={j.id} value={j.id}>
                    {j.job_code} · คงเหลือ {formatBaht(j.remaining)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              placeholder="ยอด"
              className="text-right tabular-nums"
            />
          </div>

          <div className="flex gap-2">
            <Button className="flex-1" onClick={handleConfirm} disabled={isPending}>
              <Check className="h-4 w-4" /> ยืนยัน
            </Button>
            <Button variant="outline" onClick={handleReject} disabled={isPending}>
              <X className="h-4 w-4" /> ไม่ใช่สลิป
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function SlipImage({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="shrink-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt="สลิป"
        className="h-24 w-24 rounded-md border border-border object-cover transition hover:opacity-80"
      />
    </a>
  );
}
