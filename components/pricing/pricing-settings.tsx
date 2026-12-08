"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { formatBaht } from "@/lib/utils";
import type { PricingConfig } from "@/lib/pricing/calc";
import {
  saveProduct, deleteProduct, saveSizeSurcharges, saveAddons, saveDefaultDeposit,
  type SaveProductInput,
} from "@/app/(admin)/settings/pricing/actions";
import { Plus, Trash2, Save, Loader2, Package, Ruler, Sparkles, Percent } from "lucide-react";

type TierDraft = { min_qty: number; max_qty: number | null; unit_price: number };
type ProductDraft = { id: string | null; name: string; is_active: boolean; tiers: TierDraft[] };

export function PricingSettings({ config, defaultDeposit }: { config: PricingConfig; defaultDeposit: number }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) {
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) toast({ title: "ไม่สำเร็จ", description: res.error, variant: "destructive" });
      else {
        toast({ title: okMsg });
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-primary" />
          <h2 className="text-lg font-semibold">แบบเสื้อ + ราคาตามจำนวน</h2>
        </div>
        {config.products.map((p) => (
          <ProductEditor
            key={p.id}
            initial={{ id: p.id, name: p.name, is_active: p.is_active, tiers: p.tiers.map((t) => ({ min_qty: t.min_qty, max_qty: t.max_qty, unit_price: Number(t.unit_price) })) }}
            isPending={isPending}
            onSave={(d) => run(() => saveProduct(d), "บันทึกแบบเสื้อแล้ว")}
            onDelete={() => run(() => deleteProduct(p.id), "ลบแบบเสื้อแล้ว")}
          />
        ))}
        <ProductEditor
          isNew
          initial={{ id: null, name: "", is_active: true, tiers: [{ min_qty: 1, max_qty: 29, unit_price: 0 }] }}
          isPending={isPending}
          onSave={(d) => run(() => saveProduct(d), "เพิ่มแบบเสื้อแล้ว")}
        />
      </section>

      <SizeEditor
        initial={config.sizes.map((s) => ({ size: s.size, surcharge: Number(s.surcharge) }))}
        isPending={isPending}
        onSave={(rows) => run(() => saveSizeSurcharges(rows), "บันทึกค่าไซส์แล้ว")}
      />

      <AddonEditor
        initial={config.addons.map((a) => ({ name: a.name, price: Number(a.price), is_active: a.is_active }))}
        isPending={isPending}
        onSave={(rows) => run(() => saveAddons(rows), "บันทึกออปชันแล้ว")}
      />

      <DepositEditor
        initial={defaultDeposit}
        isPending={isPending}
        onSave={(pct) => run(() => saveDefaultDeposit(pct), "บันทึกมัดจำเริ่มต้นแล้ว")}
      />
    </div>
  );
}

// ---------- แบบเสื้อ ----------
function ProductEditor({
  initial, isNew, isPending, onSave, onDelete,
}: {
  initial: ProductDraft;
  isNew?: boolean;
  isPending: boolean;
  onSave: (d: SaveProductInput) => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [active, setActive] = useState(initial.is_active);
  const [tiers, setTiers] = useState<TierDraft[]>(initial.tiers);

  function setTier(i: number, patch: Partial<TierDraft>) {
    setTiers((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  }
  function addTier() {
    const last = tiers[tiers.length - 1];
    const nextMin = last ? (last.max_qty ?? last.min_qty) + 1 : 1;
    setTiers((prev) => [...prev, { min_qty: nextMin, max_qty: null, unit_price: 0 }]);
  }
  function removeTier(i: number) {
    setTiers((prev) => prev.filter((_, idx) => idx !== i));
  }
  function save() {
    onSave({ id: initial.id, name, is_active: active, sort_order: 0, tiers });
    if (isNew) { setName(""); setTiers([{ min_qty: 1, max_qty: 29, unit_price: 0 }]); }
  }

  return (
    <Card className={isNew ? "border-dashed" : undefined}>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={isNew ? "+ เพิ่มแบบเสื้อใหม่..." : "ชื่อแบบเสื้อ"} className="font-medium" />
          {!isNew && (
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
              ใช้งาน
            </label>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            <span>ตั้งแต่ (ตัว)</span><span>ถึง (ว่าง=ไม่จำกัด)</span><span>ราคา/ตัว</span><span />
          </div>
          {tiers.map((t, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2">
              <Input type="number" min="1" value={t.min_qty} onChange={(e) => setTier(i, { min_qty: Math.max(1, Number(e.target.value) || 1) })} />
              <Input type="number" min="1" value={t.max_qty ?? ""} placeholder="∞"
                onChange={(e) => setTier(i, { max_qty: e.target.value === "" ? null : Number(e.target.value) })} />
              <Input type="number" min="0" value={t.unit_price} onChange={(e) => setTier(i, { unit_price: Math.max(0, Number(e.target.value) || 0) })} />
              <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => removeTier(i)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={addTier}><Plus className="h-4 w-4" /> เพิ่มช่วงราคา</Button>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          {!isNew && onDelete ? (
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={onDelete} disabled={isPending}>
              <Trash2 className="h-4 w-4" /> ลบแบบนี้
            </Button>
          ) : <span />}
          <Button type="button" size="sm" onClick={save} disabled={isPending || !name.trim()}>
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : isNew ? <Plus className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {isNew ? "เพิ่มแบบเสื้อ" : "บันทึก"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- ไซส์ใหญ่ ----------
function SizeEditor({ initial, isPending, onSave }: { initial: { size: string; surcharge: number }[]; isPending: boolean; onSave: (rows: { size: string; surcharge: number }[]) => void }) {
  const [rows, setRows] = useState(initial);
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2"><Ruler className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">ค่าไซส์ใหญ่ (บวกต่อตัว)</h2></div>
      <Card><CardContent className="space-y-2 pt-4">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
            <Input value={r.size} onChange={(e) => setRows((p) => p.map((x, idx) => idx === i ? { ...x, size: e.target.value } : x))} placeholder="เช่น 3XL" />
            <Input type="number" min="0" value={r.surcharge} onChange={(e) => setRows((p) => p.map((x, idx) => idx === i ? { ...x, surcharge: Math.max(0, Number(e.target.value) || 0) } : x))} />
            <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => setRows((p) => p.filter((_, idx) => idx !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((p) => [...p, { size: "", surcharge: 0 }])}><Plus className="h-4 w-4" /> เพิ่มไซส์</Button>
          <Button type="button" size="sm" onClick={() => onSave(rows.filter((r) => r.size.trim()))} disabled={isPending}>
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} บันทึก
          </Button>
        </div>
      </CardContent></Card>
    </section>
  );
}

// ---------- ออปชันเสริม ----------
function AddonEditor({ initial, isPending, onSave }: { initial: { name: string; price: number; is_active: boolean }[]; isPending: boolean; onSave: (rows: { name: string; price: number; is_active: boolean }[]) => void }) {
  const [rows, setRows] = useState(initial);
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">ออปชันเสริม (บวกต่อตัว)</h2></div>
      <Card><CardContent className="space-y-2 pt-4">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_120px_auto] items-center gap-2">
            <Input value={r.name} onChange={(e) => setRows((p) => p.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))} placeholder="เช่น สกรีนชื่อ-เบอร์" />
            <Input type="number" min="0" value={r.price} onChange={(e) => setRows((p) => p.map((x, idx) => idx === i ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x))} />
            <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => setRows((p) => p.filter((_, idx) => idx !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((p) => [...p, { name: "", price: 0, is_active: true }])}><Plus className="h-4 w-4" /> เพิ่มออปชัน</Button>
          <Button type="button" size="sm" onClick={() => onSave(rows.filter((r) => r.name.trim()))} disabled={isPending}>
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} บันทึก
          </Button>
        </div>
      </CardContent></Card>
    </section>
  );
}

// ---------- มัดจำ ----------
function DepositEditor({ initial, isPending, onSave }: { initial: number; isPending: boolean; onSave: (pct: number) => void }) {
  const [pct, setPct] = useState(initial);
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2"><Percent className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">มัดจำเริ่มต้น</h2></div>
      <Card><CardContent className="flex items-end gap-3 pt-4">
        <div className="space-y-2">
          <Label htmlFor="dep">เปอร์เซ็นต์มัดจำ (%)</Label>
          <Input id="dep" type="number" min="0" max="100" value={pct} className="w-32"
            onChange={(e) => setPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
        </div>
        <p className="flex-1 text-xs text-muted-foreground">เช่น งาน {formatBaht(10000)} → เก็บมัดจำ {formatBaht(10000 * pct / 100)}</p>
        <Button type="button" size="sm" onClick={() => onSave(pct)} disabled={isPending}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} บันทึก
        </Button>
      </CardContent></Card>
    </section>
  );
}
