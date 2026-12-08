"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  DndContext,
  type DragEndEvent,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
} from "@dnd-kit/core";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { JOB_STATUS_LABEL, JOB_STATUS_ORDER, PRIORITY_COLOR, PRIORITY_LABEL } from "@/lib/constants";
import { cn, formatBaht, formatDateShort } from "@/lib/utils";
import type { JobStatus, PriorityLevel } from "@/lib/types/database";
import { updateJobStatus } from "@/app/(admin)/jobs/actions";
import { toast } from "@/components/ui/use-toast";
import { createClient } from "@/lib/supabase/client";

type KanbanJob = {
  id: string;
  job_code: string;
  job_label?: string | null;
  status: JobStatus;
  priority: PriorityLevel;
  quantity: number;
  sale_price: number;
  due_date: string | null;
  customers?: { name: string } | { name: string }[] | null;
  thumbnail_url?: string | null;
  pay_status?: "unpaid" | "partial" | "paid" | null;
  pay_remaining?: number;
  assignee_name?: string | null;
};

const PAY_CHIP: Record<"unpaid" | "partial" | "paid", { label: string; className: string }> = {
  paid: { label: "จ่ายครบ", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  partial: { label: "ค้างชำระ", className: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  unpaid: { label: "ยังไม่จ่าย", className: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400" },
};

export function KanbanBoard({ initialJobs }: { initialJobs: KanbanJob[] }) {
  const [jobs, setJobs] = useState<KanbanJob[]>(initialJobs);
  const [, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } })
  );

  // Sync กับข้อมูลใหม่จาก server เมื่อ router.refresh() (การ์ดจึงขยับตามแม้ realtime ไม่ทำงาน)
  useEffect(() => {
    setJobs(initialJobs);
  }, [initialJobs]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("kanban-jobs")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "jobs" },
        (payload) => {
          if (payload.eventType === "INSERT" && payload.new) {
            setJobs((cur) => [payload.new as KanbanJob, ...cur]);
          } else if (payload.eventType === "UPDATE" && payload.new) {
            setJobs((cur) => cur.map((j) => (j.id === (payload.new as KanbanJob).id ? { ...j, ...(payload.new as KanbanJob) } : j)));
          } else if (payload.eventType === "DELETE" && payload.old) {
            setJobs((cur) => cur.filter((j) => j.id !== (payload.old as { id: string }).id));
          }
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  function handleDragEnd(event: DragEndEvent) {
    const jobId = String(event.active.id);
    const targetStatus = event.over?.id ? (String(event.over.id) as JobStatus) : null;
    if (!targetStatus) return;
    const job = jobs.find((j) => j.id === jobId);
    if (!job || job.status === targetStatus) return;

    setJobs((cur) => cur.map((j) => (j.id === jobId ? { ...j, status: targetStatus } : j)));
    startTransition(async () => {
      const result = await updateJobStatus(jobId, targetStatus);
      if (!result.ok) {
        setJobs((cur) => cur.map((j) => (j.id === jobId ? { ...j, status: job.status } : j)));
        toast({ title: "อัปเดตไม่สำเร็จ", description: result.error, variant: "destructive" });
      }
    });
  }

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {JOB_STATUS_ORDER.map((status) => {
          const colJobs = jobs.filter((j) => j.status === status);
          return <KanbanColumn key={status} status={status} jobs={colJobs} />;
        })}
      </div>
    </DndContext>
  );
}

function KanbanColumn({ status, jobs }: { status: JobStatus; jobs: KanbanJob[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-lg border border-border bg-card/40 p-3 transition-colors",
        isOver && "border-primary bg-primary/5"
      )}
    >
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{JOB_STATUS_LABEL[status]}</h3>
        <Badge variant="secondary" className="text-[10px]">{jobs.length}</Badge>
      </div>
      <div className="space-y-2 overflow-y-auto" style={{ maxHeight: "calc(100vh - 360px)" }}>
        {jobs.map((j) => <KanbanCard key={j.id} job={j} />)}
        {jobs.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">ว่าง</p>}
      </div>
    </div>
  );
}

function KanbanCard({ job }: { job: KanbanJob }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: job.id });
  const customer = Array.isArray(job.customers) ? job.customers[0] : job.customers;

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 50, opacity: isDragging ? 0.5 : 1 }
    : undefined;

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="touch-none">
      <Link href={`/jobs/${job.id}`} onClick={(e) => isDragging && e.preventDefault()}>
        <Card className="overflow-hidden border-border/60 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md">
          {job.thumbnail_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={job.thumbnail_url}
              alt={`mockup ${job.job_code}`}
              className="h-24 w-full object-cover"
              draggable={false}
            />
          )}
          <CardContent className="space-y-1.5 p-2.5">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xs font-bold">{job.job_code}</span>
              <Badge className={cn("h-5 px-1.5 text-[10px]", PRIORITY_COLOR[job.priority])}>
                {PRIORITY_LABEL[job.priority]}
              </Badge>
            </div>
            {job.job_label && (
              <div className="truncate text-xs font-medium text-foreground">{job.job_label}</div>
            )}
            <div className="truncate text-xs text-muted-foreground">👤 {customer?.name ?? "-"}</div>
            {job.assignee_name && (
              <div className="flex items-center gap-1 text-[11px] text-primary">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary/15 text-[9px] font-bold">
                  {job.assignee_name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="truncate">{job.assignee_name}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{job.quantity} ตัว</span>
              <span className="tabular-nums">{formatBaht(Number(job.sale_price))}</span>
            </div>
            <div className="flex items-center justify-between gap-1">
              {job.due_date ? (
                <span className="text-[11px] text-muted-foreground">📅 {formatDateShort(job.due_date)}</span>
              ) : (
                <span />
              )}
              {job.pay_status && (
                <Badge
                  variant="outline"
                  className={cn("h-5 px-1.5 text-[10px] font-medium", PAY_CHIP[job.pay_status].className)}
                >
                  {job.pay_status === "partial" && job.pay_remaining
                    ? `ค้าง ${formatBaht(job.pay_remaining)}`
                    : PAY_CHIP[job.pay_status].label}
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>
      </Link>
    </div>
  );
}
