"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { Send, CheckCircle2, Briefcase, Trash2, Loader2, XCircle } from "lucide-react";
import { setQuotationStatus, convertQuotationToJob, deleteQuotation } from "@/app/(admin)/pricing/actions";
import type { QuotationStatus } from "@/lib/types/database";

export function QuotationActions({
  id,
  status,
  convertedJobId,
}: {
  id: string;
  status: QuotationStatus;
  convertedJobId: string | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirmDel, setConfirmDel] = useState(false);

  function changeStatus(next: Exclude<QuotationStatus, "converted">) {
    startTransition(async () => {
      const res = await setQuotationStatus(id, next);
      if (res && !res.ok) toast({ title: "ไม่สำเร็จ", description: res.error, variant: "destructive" });
      else router.refresh();
    });
  }
  function convert() {
    startTransition(async () => {
      const res = await convertQuotationToJob(id);
      if (res && "ok" in res && !res.ok) toast({ title: "เปิดงานไม่สำเร็จ", description: res.error, variant: "destructive" });
      // สำเร็จ → redirect ไปหน้างานเอง
    });
  }
  function remove() {
    startTransition(async () => {
      const res = await deleteQuotation(id);
      if (res && "ok" in res && !res.ok) toast({ title: "ลบไม่สำเร็จ", description: res.error, variant: "destructive" });
      // สำเร็จ → redirect ไป /quotations เอง
    });
  }

  if (status === "converted" && convertedJobId) {
    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
        <p className="text-sm text-emerald-300">✅ เปิดเป็นงานแล้ว</p>
        <Button asChild size="sm" variant="outline" className="mt-2 w-full">
          <a href={`/jobs/${convertedJobId}`}><Briefcase className="h-4 w-4" /> ไปที่งาน</a>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {isPending && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> กำลังทำงาน...</div>
      )}

      <Button className="w-full" onClick={convert} disabled={isPending}>
        <Briefcase className="h-4 w-4" /> เปิดเป็นงาน (JOB)
      </Button>

      {status === "draft" && (
        <Button variant="outline" className="w-full" onClick={() => changeStatus("sent")} disabled={isPending}>
          <Send className="h-4 w-4" /> ทำเครื่องหมาย: ส่งลูกค้าแล้ว
        </Button>
      )}
      {(status === "draft" || status === "sent") && (
        <Button variant="outline" className="w-full" onClick={() => changeStatus("accepted")} disabled={isPending}>
          <CheckCircle2 className="h-4 w-4" /> ลูกค้าตกลง
        </Button>
      )}
      {status !== "cancelled" && (
        <Button variant="outline" className="w-full text-muted-foreground" onClick={() => changeStatus("cancelled")} disabled={isPending}>
          <XCircle className="h-4 w-4" /> ยกเลิกใบนี้
        </Button>
      )}

      {confirmDel ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-2">
          <p className="mb-2 text-xs text-destructive">ลบถาวร? ย้อนกลับไม่ได้</p>
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" className="flex-1" onClick={remove} disabled={isPending}>ลบเลย</Button>
            <Button size="sm" variant="outline" className="flex-1" onClick={() => setConfirmDel(false)} disabled={isPending}>ยกเลิก</Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" className="w-full text-muted-foreground hover:text-destructive" onClick={() => setConfirmDel(true)} disabled={isPending}>
          <Trash2 className="h-4 w-4" /> ลบใบเสนอราคา
        </Button>
      )}
    </div>
  );
}
