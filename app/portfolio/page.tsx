import Link from "next/link";
import type { Metadata } from "next";
import { createServiceClient } from "@/lib/supabase/server";
import { r2PublicUrl } from "@/lib/storage/r2";
import { PublicHeader, PublicFooter } from "@/components/public/public-layout";
import { PortfolioGrid } from "@/components/public/portfolio-grid";
import { Sparkles, ArrowRight, Images } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ผลงานของเรา — SportShop",
  description: "รวมผลงานเสื้อกีฬาพิมพ์ลายซับลิเมชั่นที่เราเคยผลิต",
};

const MAX_IMAGES = 150;

export default async function PortfolioPage() {
  const supabase = createServiceClient();

  // เฉพาะม็อกอัพที่อนุมัติแล้ว + มีรูป — 1 รูปต่อ 1 งาน (ล่าสุดก่อน)
  // ไม่ดึงชื่อลูกค้า/รหัสงาน เพื่อความเป็นส่วนตัว
  const { data } = await supabase
    .from("mockups")
    .select("job_id, storage_paths, created_at")
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(400);

  const rows = (data ?? []) as { job_id: string; storage_paths: string[] | null; created_at: string }[];

  const seen = new Set<string>();
  const images: string[] = [];
  for (const m of rows) {
    if (!m.storage_paths || m.storage_paths.length === 0) continue;
    if (seen.has(m.job_id)) continue;
    seen.add(m.job_id);
    images.push(r2PublicUrl(m.storage_paths[0]));
    if (images.length >= MAX_IMAGES) break;
  }

  return (
    <>
      <PublicHeader />
      <main>
        {/* Hero */}
        <section className="bg-gradient-to-br from-orange-500/15 via-background to-rose-500/10 py-12 sm:py-16">
          <div className="container mx-auto max-w-6xl px-4 text-center">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/15 px-3 py-1 text-xs font-medium text-orange-300">
              <Images className="h-3.5 w-3.5" /> ผลงานที่เราเคยทำ
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-5xl">
              ผลงานของเรา
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base">
              ตัวอย่างเสื้อกีฬาพิมพ์ลายซับลิเมชั่นที่เราออกแบบและผลิตให้ลูกค้า — ชอบแบบไหน ทักมาทำได้เลย
            </p>
          </div>
        </section>

        {/* Gallery */}
        <section className="container mx-auto max-w-6xl px-4 py-10 sm:py-12">
          {images.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/40 py-16 text-center">
              <Images className="h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 text-sm font-medium">กำลังรวบรวมผลงาน</p>
              <p className="mt-1 text-xs text-muted-foreground">เร็วๆ นี้จะมีตัวอย่างงานมาโชว์ที่นี่</p>
              <Link
                href="/quote"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-4 py-2 text-sm font-semibold text-white transition hover:shadow-lg hover:shadow-orange-500/30"
              >
                ขอใบเสนอราคา <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <PortfolioGrid images={images} />
          )}
        </section>

        {/* CTA */}
        <section className="border-t border-border/60 bg-gradient-to-br from-orange-500/10 to-rose-500/10 py-14 sm:py-20">
          <div className="container mx-auto max-w-4xl px-4 text-center">
            <h2 className="font-display text-2xl font-bold sm:text-3xl">ชอบงานแบบนี้? ทำให้ทีมคุณได้เลย</h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-muted-foreground sm:text-base">
              ส่งแบบที่ชอบมาให้เราดู แล้วบอกจำนวน — เดี๋ยวจัดให้
            </p>
            <Link
              href="/quote"
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-6 py-3 text-base font-semibold text-white shadow-lg shadow-orange-500/30 transition hover:shadow-orange-500/50"
            >
              <Sparkles className="h-5 w-5" /> ขอใบเสนอราคาฟรี
            </Link>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}
