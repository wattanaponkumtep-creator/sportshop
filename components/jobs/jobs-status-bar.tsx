import Link from "next/link";
import { JOB_STATUS_LABEL, JOB_STATUS_ORDER } from "@/lib/constants";
import type { JobStatus } from "@/lib/types/database";

// สีของแต่ละสถานะ (hex — ใช้กับแถบกราฟ ไม่ใช่ badge class)
const STATUS_HEX: Record<JobStatus, string> = {
  received: "#64748b",
  designing: "#3b82f6",
  awaiting_approval: "#d97706",
  sent_to_factory: "#9333ea",
  producing: "#4f46e5",
  qc: "#0891b2",
  ready_to_ship: "#0d9488",
  shipped: "#059669",
  completed: "#16a34a",
  cancelled: "#dc2626",
};

// แถบสรุปงานตามสถานะ — โชว์สัดส่วนงานในแต่ละขั้น คลิกไปกรองที่หน้างาน
export function JobsStatusBar({ counts }: { counts: Record<string, number> }) {
  const segments = JOB_STATUS_ORDER.map((s) => ({ status: s, count: counts[s] ?? 0 })).filter((x) => x.count > 0);
  const total = segments.reduce((sum, x) => sum + x.count, 0);

  if (total === 0) {
    return (
      <div className="rounded-lg border border-border bg-card/40 p-4 text-center text-sm text-muted-foreground">
        ยังไม่มีงานในระบบ
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex h-8 overflow-hidden rounded-lg border border-border">
        {segments.map((x) => (
          <Link
            key={x.status}
            href={`/jobs?status=${x.status}`}
            title={`${JOB_STATUS_LABEL[x.status]} ${x.count} งาน`}
            className="flex items-center justify-center text-[11px] font-medium text-white transition hover:opacity-90"
            style={{ flexGrow: x.count, flexBasis: 0, minWidth: x.count > 0 ? 44 : 0, background: STATUS_HEX[x.status] }}
          >
            <span className="truncate px-1">
              {JOB_STATUS_LABEL[x.status]} {x.count}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
