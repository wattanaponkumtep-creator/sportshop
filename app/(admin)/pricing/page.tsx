import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getPricingConfig } from "@/lib/pricing/data";
import { PricingCalculator } from "@/components/pricing/pricing-calculator";
import { Button } from "@/components/ui/button";
import { Calculator, FileText, Settings2 } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const supabase = await createClient();
  const [config, shopRes] = await Promise.all([
    getPricingConfig({ activeOnly: true }),
    supabase.from("shop_info").select("default_deposit_pct").eq("id", 1).maybeSingle(),
  ]);
  const defaultDepositPct = Number((shopRes.data as { default_deposit_pct: number } | null)?.default_deposit_pct ?? 50);

  const hasPrices = config.products.length > 0;

  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calculator className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">คำนวณราคา + ใบเสนอราคา</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            เลือกแบบเสื้อ ใส่จำนวน แล้วระบบคิดราคาให้ทันที — กดสร้างใบเสนอราคาส่งลูกค้าได้เลย
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/quotations"><FileText className="h-4 w-4" /> ใบเสนอราคาทั้งหมด</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/pricing"><Settings2 className="h-4 w-4" /> ตั้งราคา</Link>
          </Button>
        </div>
      </header>

      {!hasPrices ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-6 text-center">
          <p className="text-sm text-amber-200">ยังไม่มีแบบเสื้อ/ราคาในระบบ</p>
          <Button asChild className="mt-3" size="sm">
            <Link href="/settings/pricing"><Settings2 className="h-4 w-4" /> ไปตั้งราคา</Link>
          </Button>
        </div>
      ) : (
        <PricingCalculator config={config} defaultDepositPct={defaultDepositPct} />
      )}
    </div>
  );
}
