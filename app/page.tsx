import Link from "next/link";
import { createServiceClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowRight, Sparkles, Clock, Shield, Award, MessageCircle, Star } from "lucide-react";
import { PublicHeader, PublicFooter } from "@/components/public/public-layout";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = createServiceClient();

  const { data: shopRows } = await supabase
    .from("shop_info")
    .select("shop_name, phone, charge_customer_shipping, free_ship_min_qty, customer_ship_fee")
    .eq("id", 1)
    .limit(1);

  const shop = shopRows?.[0] as {
    shop_name: string | null;
    phone: string | null;
    charge_customer_shipping?: boolean;
    free_ship_min_qty?: number;
    customer_ship_fee?: number;
  } | undefined;
  const shopName = shop?.shop_name ?? "SportShop";
  const shipPolicy = shop?.charge_customer_shipping
    ? { minQty: Number(shop.free_ship_min_qty), fee: Number(shop.customer_ship_fee) }
    : null;

  return (
    <>
      <PublicHeader />
      <main>
        {/* HERO */}
        <section className="relative overflow-hidden bg-gradient-to-br from-orange-500/15 via-background to-rose-500/10 py-16 sm:py-24">
          <div className="container mx-auto max-w-6xl px-4 text-center">
            <Badge className="mb-4 bg-orange-500/15 text-orange-300 backdrop-blur">
              <Sparkles className="mr-1 h-3 w-3" /> ผลิตเสื้อกีฬาคุณภาพ พิมพ์ลายซับลิเมชั่น
            </Badge>
            <h1 className="font-display text-4xl font-bold tracking-tight sm:text-6xl">
              <span className="bg-gradient-to-r from-orange-400 via-rose-400 to-orange-400 bg-clip-text text-transparent">
                {shopName}
              </span>
              <br />
              เสื้อกีฬาทีมคุณ — เนี้ยบ ทันเวลา
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">
              ออกแบบเสื้อทีม / สโมสร / ทัวร์นาเมนต์ — เลือกเนื้อผ้า + คอเสื้อ + แบบได้ตามต้องการ
              <br />ส่งตรงเวลา ราคาเป็นกันเอง
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2 sm:mt-8 sm:gap-3">
              <Link
                href="/quote"
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-orange-500/30 transition hover:shadow-orange-500/50 sm:text-base"
              >
                <Sparkles className="h-4 w-4" /> ขอใบเสนอราคาฟรี <ArrowRight className="h-4 w-4" />
              </Link>
              {shop?.phone && (
                <a
                  href={`tel:${shop.phone}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card/40 px-6 py-3 text-sm font-semibold transition hover:bg-accent sm:text-base"
                >
                  <MessageCircle className="h-4 w-4" /> โทร {shop.phone}
                </a>
              )}
            </div>

            {shipPolicy && (
              <div className="mx-auto mt-5 inline-flex max-w-xl items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-xs text-cyan-200 sm:text-sm">
                <span className="text-base">🚚</span>
                <span>
                  สั่งตั้งแต่ <strong className="text-white">{shipPolicy.minQty} ตัวขึ้นไป ส่งฟรี!</strong>{" "}
                  · น้อยกว่า {shipPolicy.minQty} ตัว มีค่าจัดส่ง{" "}
                  {shipPolicy.fee > 0
                    ? new Intl.NumberFormat("th-TH", { style: "currency", currency: "THB", maximumFractionDigits: 0 }).format(shipPolicy.fee)
                    : "ตามจริง"}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* FEATURES */}
        <section className="border-y border-border/60 bg-card/30 py-12 sm:py-16">
          <div className="container mx-auto max-w-6xl px-4">
            <h2 className="text-center font-display text-2xl font-bold sm:text-3xl">ทำไมเลือกเรา?</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { icon: Clock, title: "ส่งตรงเวลา", desc: "ไม่ส่งช้า ไม่เลื่อนงาน — มีระบบ tracking ทุก JOB" },
                { icon: Award, title: "คุณภาพดี", desc: "เลือกใช้แต่ผ้าคุณภาพดี + พิมพ์สีคมชัด" },
                { icon: Shield, title: "รับประกัน", desc: "ของไม่ตรงสเปค ยินดีแก้ไข + คืนเงิน" },
                { icon: Sparkles, title: "ราคาเป็นกันเอง", desc: "สั่งจำนวนน้อยก็ทำให้ ไม่บังคับ MOQ ใหญ่" },
              ].map((f) => (
                <Card key={f.title} className="border-border bg-card/40">
                  <CardContent className="p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-orange-500/15 text-orange-400">
                      <f.icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 font-semibold">{f.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="border-t border-border/60 bg-gradient-to-br from-orange-500/10 to-rose-500/10 py-16 sm:py-24">
          <div className="container mx-auto max-w-4xl px-4 text-center">
            <div className="flex justify-center gap-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <Star key={i} className="h-5 w-5 fill-amber-400 text-amber-400" />
              ))}
            </div>
            <h2 className="mt-4 font-display text-3xl font-bold sm:text-4xl">พร้อมเริ่มออกแบบเสื้อทีมคุณแล้ว?</h2>
            <p className="mx-auto mt-3 max-w-xl text-base text-muted-foreground sm:text-lg">
              ฝากชื่อ-เบอร์ทิ้งไว้ ทางร้านติดต่อกลับภายใน 24 ชม.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/quote"
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-6 py-3 text-base font-semibold text-white shadow-lg shadow-orange-500/30 transition hover:shadow-orange-500/50"
              >
                <Sparkles className="h-5 w-5" /> ขอใบเสนอราคาฟรี
              </Link>
              {shop?.phone && (
                <a
                  href={`tel:${shop.phone}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card/60 px-6 py-3 text-base font-semibold backdrop-blur transition hover:bg-accent"
                >
                  <MessageCircle className="h-5 w-5" /> โทร {shop.phone}
                </a>
              )}
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-lg border border-dashed border-border px-6 py-3 text-sm font-medium text-muted-foreground transition hover:bg-accent"
              >
                Admin Login
              </Link>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}
