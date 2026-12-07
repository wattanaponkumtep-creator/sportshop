import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { r2PublicUrl } from "@/lib/storage/r2";
import { isLineConfigured, getLineProfile } from "@/lib/line/client";
import { getOpenJobsWithRemaining, type OpenJob } from "@/lib/jobs/suggest-slip-job";
import { SlipCard, type SlipCardData } from "@/components/payments/slip-card";
import { cn } from "@/lib/utils";
import { Inbox } from "lucide-react";

export const dynamic = "force-dynamic";

type Tab = "pending" | "not_slip" | "confirmed";

type SlipRow = {
  id: string;
  status: string;
  image_path: string | null;
  amount: number | null;
  transferred_at: string | null;
  bank: string | null;
  sender_name: string | null;
  reference: string | null;
  ai_raw: Record<string, unknown> | null;
  customer_id: string | null;
  suggested_job_id: string | null;
  line_user_id: string | null;
  error: string | null;
  customers: { name: string } | null;
};

const SLIP_SELECT =
  "id, status, image_path, amount, transferred_at, bank, sender_name, reference, ai_raw, customer_id, suggested_job_id, line_user_id, error, customers(name)";

async function resolveLineNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userIds: string[],
  useApi: boolean,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (userIds.length === 0) return map;

  const { data: chans } = await supabase
    .from("customer_channels")
    .select("external_id, display_name")
    .eq("channel_type", "line_oa")
    .in("external_id", userIds);
  for (const c of (chans ?? []) as Array<{ external_id: string; display_name: string | null }>) {
    if (c.display_name) map.set(c.external_id, c.display_name);
  }

  const missing = userIds.filter((id) => !map.has(id));
  if (missing.length) {
    const { data: evs } = await supabase
      .from("line_webhook_events")
      .select("line_user_id, raw_payload, created_at")
      .eq("event_type", "profile_fetched")
      .in("line_user_id", missing)
      .order("created_at", { ascending: false });
    for (const e of (evs ?? []) as Array<{ line_user_id: string; raw_payload: Record<string, unknown> }>) {
      const name = (e.raw_payload?.displayName as string | undefined) ?? undefined;
      if (name && !map.has(e.line_user_id)) map.set(e.line_user_id, name);
    }
  }

  const stillMissing = userIds.filter((id) => !map.has(id));
  if (useApi && stillMissing.length && isLineConfigured()) {
    await Promise.all(
      stillMissing.map(async (id) => {
        const p = await getLineProfile(id);
        if (p.ok && p.displayName) map.set(id, p.displayName);
      }),
    );
  }
  return map;
}

function toCardData(row: SlipRow, lineName: string | null): SlipCardData {
  const ai = row.ai_raw ?? {};
  const confidence = typeof ai.confidence === "number" ? ai.confidence : null;
  return {
    id: row.id,
    status: row.status,
    imageUrl: row.image_path ? r2PublicUrl(row.image_path) : null,
    amount: row.amount != null ? Number(row.amount) : null,
    transferredAt: row.transferred_at,
    bank: row.bank,
    senderName: row.sender_name,
    reference: row.reference,
    confidence,
    duplicate: !!ai.duplicate_of,
    lineUserId: row.line_user_id,
    lineName,
    customerId: row.customer_id,
    customerName: row.customers?.name ?? null,
    suggestedJobId: row.suggested_job_id,
    error: row.error,
  };
}

export default async function SlipInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = sp.tab === "not_slip" || sp.tab === "confirmed" ? sp.tab : "pending";

  const supabase = await createClient();

  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  // นับจำนวนแต่ละแท็บ
  const [pendingCount, notSlipCount, confirmedCount] = await Promise.all([
    supabase.from("slip_candidates").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("slip_candidates").select("id", { count: "exact", head: true }).eq("status", "not_slip"),
    supabase
      .from("slip_candidates")
      .select("id", { count: "exact", head: true })
      .eq("status", "confirmed")
      .gte("decided_at", since30d),
  ]);

  // ดึงรายการตามแท็บ
  const fetchRows = async () => {
    if (tab === "pending") {
      return supabase
        .from("slip_candidates")
        .select(SLIP_SELECT)
        .in("status", ["processing", "pending", "error"])
        .order("created_at", { ascending: false });
    }
    if (tab === "not_slip") {
      return supabase
        .from("slip_candidates")
        .select(SLIP_SELECT)
        .eq("status", "not_slip")
        .order("created_at", { ascending: false })
        .limit(50);
    }
    return supabase
      .from("slip_candidates")
      .select(SLIP_SELECT)
      .eq("status", "confirmed")
      .gte("decided_at", since30d)
      .order("decided_at", { ascending: false })
      .limit(100);
  };
  const { data } = await fetchRows();
  const rows = (data ?? []) as unknown as SlipRow[];

  // ชื่อ LINE (เรียก API เฉพาะแท็บรอยืนยัน เพราะรายการสั้น)
  const lineUserIds = [...new Set(rows.map((r) => r.line_user_id).filter((x): x is string => !!x))];
  const lineNames = await resolveLineNames(supabase, lineUserIds, tab === "pending");

  // งานค้าง + รายชื่อลูกค้า (เฉพาะแท็บรอยืนยันที่ต้องเลือกงาน/ลูกค้า)
  const openJobsByCustomer = new Map<string, OpenJob[]>();
  let customers: Array<{ id: string; name: string; phone: string | null }> = [];
  if (tab === "pending") {
    const customerIds = [...new Set(rows.map((r) => r.customer_id).filter((x): x is string => !!x))];
    await Promise.all(
      customerIds.map(async (cid) => {
        openJobsByCustomer.set(cid, await getOpenJobsWithRemaining(supabase, cid));
      }),
    );
    const { data: custData } = await supabase
      .from("customers")
      .select("id, name, phone")
      .order("name", { ascending: true });
    customers = (custData ?? []) as Array<{ id: string; name: string; phone: string | null }>;
  }

  const tabs: Array<{ key: Tab; label: string; count: number | null }> = [
    { key: "pending", label: "รอยืนยัน", count: pendingCount.count ?? null },
    { key: "not_slip", label: "ไม่ใช่สลิป", count: notSlipCount.count ?? null },
    { key: "confirmed", label: "ยืนยันแล้ว", count: confirmedCount.count ?? null },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <Inbox className="h-5 w-5" /> สลิปรอยืนยัน
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          ลูกค้าส่งสลิปใน LINE → AI อ่านยอดให้ → ตรวจกับแอปธนาคารแล้วกดยืนยัน
        </p>
      </div>

      {/* แท็บ */}
      <div className="flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/payments/inbox?tab=${t.key}`}
            className={cn(
              "flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors",
              tab === t.key
                ? "border-primary font-medium text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.count != null && t.count > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10px] font-bold",
                  t.key === "pending" ? "bg-amber-500 text-white" : "bg-secondary text-secondary-foreground",
                )}
              >
                {t.count}
              </span>
            )}
          </Link>
        ))}
      </div>

      {/* รายการ */}
      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center">
          <div className="mb-2 text-3xl">📭</div>
          <p className="text-sm text-muted-foreground">
            {tab === "pending" ? "ไม่มีสลิปรอยืนยัน" : tab === "not_slip" ? "ไม่มีรายการที่ถูกตัดว่าไม่ใช่สลิป" : "ยังไม่มีสลิปที่ยืนยันใน 30 วันล่าสุด"}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <SlipCard
              key={row.id}
              slip={toCardData(row, row.line_user_id ? lineNames.get(row.line_user_id) ?? null : null)}
              openJobs={row.customer_id ? openJobsByCustomer.get(row.customer_id) ?? [] : []}
              customers={customers}
            />
          ))}
        </div>
      )}
    </div>
  );
}
