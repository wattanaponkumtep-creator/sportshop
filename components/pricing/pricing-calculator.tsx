"use client";
import { useMemo, useState, useTransition } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import { cn, formatBaht } from "@/lib/utils";
import { calcQuote, type PricingConfig } from "@/lib/pricing/calc";
import { createQuotation } from "@/app/(admin)/pricing/actions";
import { Check, Minus, Plus, FileText, TrendingDown } from "lucide-react";

const MANUAL = "__manual__";

export function PricingCalculator({
  config,
  defaultDepositPct,
}: {
  config: PricingConfig;
  defaultDepositPct: number;
}) {
  const [productId, setProductId] = useState<string>(config.products[0]?.id ?? MANUAL);
  const [manualUnit, setManualUnit] = useState<string>("");
  const [manualName, setManualName] = useState<string>("");
  const [quantity, setQuantity] = useState<number>(30);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [sizeCounts, setSizeCounts] = useState<Record<string, number>>({});
  const [discount, setDiscount] = useState<string>("");
  const [depositPct, setDepositPct] = useState<number>(defaultDepositPct);

  const [customerName, setCustomerName] = useState<string>("");
  const [customerPhone, setCustomerPhone] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [validUntil, setValidUntil] = useState<string>("");

  const [isPending, startTransition] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const isManual = productId === MANUAL;

  const result = useMemo(
    () =>
      calcQuote(
        {
          productId: isManual ? null : productId,
          manualUnitPrice: isManual ? Number(manualUnit) || 0 : null,
          productNameOverride: isManual ? manualName : null,
          quantity,
          addonIds,
          sizeCounts,
          discount: Number(discount) || 0,
          depositPct,
        },
        config,
      ),
    [isManual, productId, manualUnit, manualName, quantity, addonIds, sizeCounts, discount, depositPct, config],
  );

  function toggleAddon(id: string) {
    setAddonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function setSize(size: string, v: number) {
    setSizeCounts((prev) => ({ ...prev, [size]: Math.max(0, v) }));
  }

  function onSave() {
    setErr(null);
    if (!customerName.trim()) {
      setErr("กรุณาใส่ชื่อลูกค้า/ทีม ก่อนสร้างใบเสนอราคา");
      return;
    }
    startTransition(async () => {
      const res = await createQuotation({
        customer_name: customerName,
        customer_phone: customerPhone || null,
        product_id: isManual ? null : productId,
        product_name_override: isManual ? manualName : null,
        manual_unit_price: isManual ? Number(manualUnit) || 0 : null,
        quantity,
        addon_ids: addonIds,
        size_counts: sizeCounts,
        discount: Number(discount) || 0,
        deposit_pct: depositPct,
        note: note || null,
        valid_until: validUntil || null,
      });
      if (res && "ok" in res && !res.ok) {
        setErr(res.error);
        toast({ title: "บันทึกไม่สำเร็จ", description: res.error, variant: "destructive" });
      }
      // สำเร็จ → action redirect ไปหน้ารายละเอียดใบเสนอราคาเอง
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      {/* ---------- ฝั่งกรอก ---------- */}
      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle className="text-base">แบบเสื้อ + จำนวน</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>แบบเสื้อ</Label>
                <Select value={productId} onValueChange={setProductId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {config.products.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                    <SelectItem value={MANUAL}>+ ตั้งราคาเอง</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="qty">จำนวน (ตัว)</Label>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => setQuantity((q) => Math.max(0, q - 1))}>
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input id="qty" type="number" min="0" className="text-center" value={quantity}
                    onChange={(e) => setQuantity(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                  <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => setQuantity((q) => q + 1)}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>

            {isManual && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="mname">ชื่อแบบ (ตั้งเอง)</Label>
                  <Input id="mname" value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="เช่น เสื้อกันหนาว" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="munit">ราคาต่อตัว (บาท)</Label>
                  <Input id="munit" type="number" min="0" step="1" value={manualUnit} onChange={(e) => setManualUnit(e.target.value)} placeholder="เช่น 250" />
                </div>
              </div>
            )}

            {!isManual && result.matchedTier && (
              <div className="rounded-lg border border-border bg-card/40 p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">ราคาต่อตัว (จำนวน {quantity} ตัว)</span>
                  <span className="font-mono font-bold text-primary">{formatBaht(result.unitBase)}</span>
                </div>
                {result.nextTier && (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-400">
                    <TrendingDown className="h-3.5 w-3.5" />
                    สั่งครบ {result.nextTier.min_qty} ตัว → เหลือ {formatBaht(result.nextTier.unit_price)}/ตัว
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {config.addons.length > 0 && (
          <Card>
            <CardHeader><CardTitle className="text-base">ออปชันเสริม (บวกต่อตัว)</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {config.addons.map((a) => {
                const on = addonIds.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => toggleAddon(a.id)}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm transition-colors",
                      on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:bg-accent",
                    )}
                  >
                    <span className={cn("flex h-4 w-4 items-center justify-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>
                      {on && <Check className="h-3 w-3" />}
                    </span>
                    {a.name} <span className="font-mono text-xs">+{formatBaht(Number(a.price))}</span>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        )}

        {config.sizes.length > 0 && (
          <Card>
            <CardHeader><CardTitle className="text-base">ไซส์ใหญ่ (ถ้ามี) — บวกต่อตัว</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {config.sizes.map((s) => (
                <div key={s.id} className="space-y-1.5">
                  <Label className="text-xs">{s.size} <span className="text-muted-foreground">(+{formatBaht(Number(s.surcharge))})</span></Label>
                  <Input type="number" min="0" value={sizeCounts[s.size] ?? 0}
                    onChange={(e) => setSize(s.size, Math.floor(Number(e.target.value) || 0))} />
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle className="text-base">ส่วนลด + มัดจำ</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="discount">ส่วนลด (บาท)</Label>
              <Input id="discount" type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="deposit">มัดจำ (%)</Label>
              <Input id="deposit" type="number" min="0" max="100" value={depositPct}
                onChange={(e) => setDepositPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">ลูกค้า + หมายเหตุ</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cname">ชื่อลูกค้า / ทีม *</Label>
                <Input id="cname" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="เช่น ทีม PUA United" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cphone">เบอร์โทร (ไม่บังคับ)</Label>
                <Input id="cphone" type="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="081-234-5678" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="valid">ยืนราคาถึงวันที่ (ไม่บังคับ)</Label>
                <Input id="valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="note">หมายเหตุ (จะแสดงในใบเสนอราคา)</Label>
              <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ราคานี้รวมสกรีนชื่อ-เบอร์แล้ว / มัดจำก่อนผลิต 50%" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ---------- ฝั่งสรุป (sticky) ---------- */}
      <div className="lg:sticky lg:top-4 lg:self-start">
        <Card className="border-primary/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">สรุปราคา</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5 text-sm">
              {result.items.map((it, i) => (
                <div key={i} className="flex items-start justify-between gap-2">
                  <span className="text-muted-foreground">
                    {it.label}
                    {it.qty > 0 && <span className="text-xs"> · {it.qty}×{formatBaht(it.unit)}</span>}
                  </span>
                  <span className="shrink-0 font-mono">{formatBaht(it.amount)}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-border pt-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">รวมย่อย</span>
                <span className="font-mono">{formatBaht(result.subtotal)}</span>
              </div>
              {result.discount > 0 && (
                <div className="flex justify-between text-rose-400">
                  <span>ส่วนลด</span>
                  <span className="font-mono">-{formatBaht(result.discount)}</span>
                </div>
              )}
            </div>

            <div className="flex items-end justify-between border-t border-border pt-3">
              <span className="text-sm font-medium">ยอดรวมสุทธิ</span>
              <span className="font-mono text-2xl font-bold text-primary">{formatBaht(result.total)}</span>
            </div>

            <div className="rounded-lg bg-secondary/50 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">มัดจำ {result.depositPct}%</span>
                <span className="font-mono font-semibold">{formatBaht(result.depositAmount)}</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-muted-foreground">คงเหลือ</span>
                <span className="font-mono">{formatBaht(result.remaining)}</span>
              </div>
              {result.quantity > 0 && (
                <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                  <span>เฉลี่ยต่อตัว</span>
                  <span className="font-mono">{formatBaht(Math.round(result.total / result.quantity))}</span>
                </div>
              )}
            </div>

            {err && <p className="text-sm text-destructive">{err}</p>}

            <Button className="w-full" size="lg" onClick={onSave} disabled={isPending || result.quantity <= 0}>
              <FileText className="h-4 w-4" />
              {isPending ? "กำลังบันทึก..." : "สร้างใบเสนอราคา"}
            </Button>
            <p className="text-center text-[11px] text-muted-foreground">
              บันทึกแล้วจะเปิดหน้าใบเสนอราคา — พิมพ์/ส่งลูกค้า หรือกดเปิดเป็นงานได้
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
