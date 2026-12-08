import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getPricingConfig } from "@/lib/pricing/data";
import { PricingSettings } from "@/components/pricing/pricing-settings";
import { ArrowLeft, Settings2 } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PricingSettingsPage() {
  const supabase = await createClient();
  const [config, shopRes] = await Promise.all([
    getPricingConfig(),
    supabase.from("shop_info").select("default_deposit_pct").eq("id", 1).maybeSingle(),
  ]);
  const deposit = Number((shopRes.data as { default_deposit_pct: number } | null)?.default_deposit_pct ?? 50);

  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <Link href="/pricing" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> กลับไปหน้าคำนวณราคา
      </Link>
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Settings2 className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">ตั้งราคา</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          กำหนดราคาต่อตัวตามจำนวนสั่ง, ค่าไซส์ใหญ่, ออปชันเสริม และมัดจำเริ่มต้น — ใช้ในหน้าคำนวณราคา
        </p>
      </header>

      <PricingSettings config={config} defaultDeposit={deposit} />
    </div>
  );
}
