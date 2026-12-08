import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { r2PublicUrl } from "@/lib/storage/r2";
import { cn } from "@/lib/utils";
import { Images, ArrowRight, ExternalLink } from "lucide-react";
import type { MockupStatus } from "@/lib/types/database";

export const dynamic = "force-dynamic";

type MockupRow = {
  job_id: string;
  version: number;
  status: MockupStatus;
  storage_paths: string[];
  created_at: string;
  jobs:
    | {
        job_code: string;
        job_label: string | null;
        customers: { name: string } | { name: string }[] | null;
      }
    | {
        job_code: string;
        job_label: string | null;
        customers: { name: string } | { name: string }[] | null;
      }[]
    | null;
};

const STATUS_META: Record<MockupStatus, { label: string; className: string }> = {
  approved: { label: "อนุมัติแล้ว", className: "bg-emerald-500/90 text-white" },
  awaiting_approval: { label: "รออนุมัติ", className: "bg-amber-500/90 text-white" },
  rejected: { label: "ตีกลับ", className: "bg-rose-500/90 text-white" },
  draft: { label: "ร่าง", className: "bg-black/60 text-white" },
};

export default async function GalleryPage() {
  const supabase = await createClient();

  const { data } = await supabase
    .from("mockups")
    .select("job_id, version, status, storage_paths, created_at, jobs(job_code, job_label, customers(name))")
    .order("created_at", { ascending: false })
    .limit(300);

  const rows = (data ?? []) as MockupRow[];

  // งานเดียวกันเก็บเฉพาะม็อกอัพล่าสุด (มาก่อน = ใหม่สุด) + ต้องมีรูป
  const seen = new Set<string>();
  const tiles = rows
    .filter((m) => Array.isArray(m.storage_paths) && m.storage_paths.length > 0)
    .filter((m) => {
      if (seen.has(m.job_id)) return false;
      seen.add(m.job_id);
      return true;
    })
    .map((m) => {
      const job = Array.isArray(m.jobs) ? m.jobs[0] : m.jobs;
      const customer = job ? (Array.isArray(job.customers) ? job.customers[0] : job.customers) : null;
      return {
        jobId: m.job_id,
        imageUrl: r2PublicUrl(m.storage_paths[0]),
        imageCount: m.storage_paths.length,
        status: m.status,
        jobCode: job?.job_code ?? "-",
        jobLabel: job?.job_label ?? null,
        customerName: customer?.name ?? "-",
      };
    });

  return (
    <div className="container space-y-6 p-3 duration-500 animate-in fade-in sm:p-4 md:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">ผลงานที่เคยทำ</p>
          <h1 className="mt-0.5 flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
            <Images className="h-6 w-6 text-primary" /> แกลเลอรีผลงาน
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            รวมม็อกอัพงานที่เคยทำ — แตะที่รูปเพื่อเปิดงานนั้น ({tiles.length} งาน)
          </p>
        </div>
        <Link
          href="/portfolio"
          target="_blank"
          className="inline-flex shrink-0 items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
        >
          <ExternalLink className="h-4 w-4" /> เปิดหน้าสาธารณะ (ส่งให้ลูกค้า)
        </Link>
      </header>

      {tiles.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/40 py-16 text-center">
          <Images className="h-10 w-10 text-muted-foreground/50" />
          <p className="mt-3 text-sm font-medium">ยังไม่มีผลงาน</p>
          <p className="mt-1 text-xs text-muted-foreground">
            เมื่อมีการอัปโหลดม็อกอัพในงาน รูปจะมาโชว์ที่นี่อัตโนมัติ
          </p>
          <Link
            href="/jobs"
            className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            ไปที่งานทั้งหมด <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {tiles.map((t) => {
            const meta = STATUS_META[t.status];
            return (
              <Link
                key={t.jobId}
                href={`/jobs/${t.jobId}`}
                className="group relative block overflow-hidden rounded-xl border border-border bg-card transition-all duration-200 hover:-translate-y-1 hover:border-primary/50 hover:shadow-lg"
              >
                <div className="relative aspect-[4/5] overflow-hidden bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={t.imageUrl}
                    alt={`ผลงาน ${t.jobCode}`}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  {/* Status badge */}
                  <span className={cn("absolute left-2 top-2 rounded-md px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm", meta.className)}>
                    {meta.label}
                  </span>
                  {t.imageCount > 1 && (
                    <span className="absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                      +{t.imageCount - 1}
                    </span>
                  )}
                  {/* Gradient overlay */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2.5 pt-8">
                    <div className="font-mono text-xs font-bold text-white">{t.jobCode}</div>
                    {t.jobLabel && <div className="truncate text-[11px] text-white/90">{t.jobLabel}</div>}
                    <div className="truncate text-[11px] text-white/70">{t.customerName}</div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
