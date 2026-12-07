"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Send, MessageCircle, MessageSquare, Phone, Copy, Check, Wallet, Info, ChevronDown } from "lucide-react";
import { formatBaht } from "@/lib/utils";
import { buildBillItems } from "@/lib/jobs/billing";
import { toast } from "@/components/ui/use-toast";

type Channel = {
  channel_type: string;
  external_id: string | null;
  display_name: string | null;
};

type ShopInfo = {
  shop_name: string | null;
  phone: string | null;
  bank_info: string | null;
};

type Preset = "deposit" | "balance" | "full" | "custom";

const PRESET_META: Record<Preset, { label: string; description: string }> = {
  deposit: { label: "💰 ขอมัดจำ", description: "ขอมัดจำเริ่มงาน (ปกติ 50%)" },
  balance: { label: "💵 ขอส่วนที่เหลือ", description: "ขอส่วนที่ค้างจ่ายทั้งหมด" },
  full: { label: "💯 ขอเต็มจำนวน", description: "ขอเต็มจำนวนรวด" },
  custom: { label: "✏️ กำหนดเอง", description: "ระบุยอดเอง" },
};

type BillLineItem = {
  product_type: string | null;
  collar_type: string | null;
  description: string | null;
  quantity: number;
  unit_sale_price: number;
};

type Props = {
  jobCode: string;
  jobLabel: string | null;
  trackToken: string;
  customerName: string;
  phone: string | null;
  channels: Channel[];
  lineItems?: BillLineItem[];
  quantity?: number;
  productType?: string | null;
  salePrice: number;
  totalPaid: number;
  factoryCost?: number;
  shopInfo: ShopInfo | null;
};

export function PaymentRequestDialog({
  jobCode,
  jobLabel,
  trackToken,
  customerName,
  phone,
  channels,
  lineItems = [],
  quantity = 0,
  productType,
  salePrice,
  totalPaid,
  factoryCost = 0,
  shopInfo,
}: Props) {
  const [open, setOpen] = useState(false);
  const outstanding = Math.max(0, salePrice - totalPaid);

  // มัดจำที่ "ครอบค่าโรงงาน" — กันต้องควักเงินเองจ่ายโรงงาน
  const coverPct = salePrice > 0 && factoryCost > 0 ? Math.min(100, Math.ceil((factoryCost / salePrice) * 100)) : 0;
  const coverAmount = Math.round((salePrice * coverPct) / 100);
  // ตั้งต้นมัดจำ: ถ้ารู้ค่าโรงงาน ใช้ยอดที่ครอบค่าโรงงาน (อย่างน้อย 50%)
  const initialDepositPct = coverPct > 0 ? Math.max(50, coverPct) : 50;

  const [preset, setPreset] = useState<Preset>(outstanding > 0 && totalPaid === 0 ? "deposit" : "balance");
  const [customAmount, setCustomAmount] = useState<string>(outstanding.toString());
  const [depositPct, setDepositPct] = useState<number>(initialDepositPct);
  const [copied, setCopied] = useState(false);

  const requestedAmount = useMemo(() => {
    switch (preset) {
      case "deposit":
        return Math.round((salePrice * depositPct) / 100);
      case "balance":
        return outstanding;
      case "full":
        return salePrice;
      case "custom":
        return Math.max(0, Number(customAmount) || 0);
    }
  }, [preset, salePrice, outstanding, depositPct, customAmount]);

  const siteUrl = typeof window !== "undefined" ? window.location.origin : "";
  const trackUrl = `${siteUrl}/track/${trackToken}`;

  const defaultMessage = useMemo(() => {
    const lines: (string | null)[] = [
      `💰 แจ้งชำระเงิน — งาน ${jobCode}`,
      jobLabel ? `📦 ${jobLabel}` : null,
    ];

    // รายละเอียดสินค้า: อะไร กี่ตัว เป็นเงินเท่าไหร่ (มี fallback เมื่อไม่มี Line Items)
    const { items, total } = buildBillItems(lineItems, {
      name: jobLabel || productType || "สินค้า",
      quantity,
      total: salePrice,
    });
    if (items.length > 0) {
      lines.push("");
      lines.push("📋 รายการสินค้า:");
      for (const it of items) {
        const unitPart = it.unitPrice > 0 ? ` (${formatBaht(Math.round(it.unitPrice))}/ตัว)` : "";
        lines.push(`• ${it.name} ×${it.quantity} ตัว = ${formatBaht(it.subtotal)}${unitPart}`);
      }
      lines.push(`รวมค่าสินค้า: ${formatBaht(total)}`);
    }

    lines.push("");
    lines.push(`ยอดที่ขอเก็บ: ${formatBaht(requestedAmount)}`);

    if (preset === "deposit" && totalPaid === 0) {
      lines.push(`(มัดจำ ${depositPct}% จาก ${formatBaht(salePrice)})`);
    } else if (preset === "balance" && totalPaid > 0) {
      lines.push(`(ยอดรวม ${formatBaht(salePrice)} • ชำระแล้ว ${formatBaht(totalPaid)})`);
    }

    lines.push("");
    lines.push("💳 ช่องทางชำระ:");
    if (shopInfo?.bank_info?.trim()) {
      lines.push(shopInfo.bank_info.trim());
    } else {
      lines.push("(ยังไม่ได้ตั้งค่าข้อมูลบัญชี — ไป Settings → ข้อมูลร้าน)");
    }

    lines.push("");
    lines.push("📩 หลังโอนกรุณาส่งสลิปกลับมาด้วยครับ");
    lines.push(`🔗 ดูสถานะงาน: ${trackUrl}`);
    if (shopInfo?.shop_name) {
      lines.push("");
      lines.push(`ขอบคุณครับ — ${shopInfo.shop_name}`);
    }

    return lines.filter((l) => l !== null).join("\n");
  }, [jobCode, jobLabel, lineItems, quantity, productType, requestedAmount, preset, totalPaid, salePrice, depositPct, shopInfo, trackUrl]);

  const [message, setMessage] = useState(defaultMessage);

  // Reset message when preset changes
  useState(() => {
    setMessage(defaultMessage);
  });
  const [messageDirty, setMessageDirty] = useState(false);
  if (!messageDirty && message !== defaultMessage) {
    // Only auto-update if user hasn't edited yet
    setMessage(defaultMessage);
  }

  function handleCopy() {
    navigator.clipboard.writeText(message);
    setCopied(true);
    toast({ title: "Copy ข้อความแล้ว ✅" });
    setTimeout(() => setCopied(false), 2000);
  }

  function openLine() {
    const lineChannel = channels.find(
      (c) => (c.channel_type === "line" || c.channel_type === "line_oa") && c.external_id,
    );
    if (lineChannel?.external_id) {
      handleCopy();
      window.open(`https://line.me/R/ti/p/${lineChannel.external_id}`, "_blank");
    } else {
      handleCopy();
      window.open(`https://line.me/R/share?text=${encodeURIComponent(message)}`, "_blank");
    }
  }

  function openSMS() {
    if (!phone) {
      toast({ title: "ลูกค้าไม่มีเบอร์โทร", variant: "destructive" });
      return;
    }
    handleCopy();
    window.location.href = `sms:${phone}?body=${encodeURIComponent(message)}`;
  }

  function openCall() {
    if (!phone) {
      toast({ title: "ลูกค้าไม่มีเบอร์โทร", variant: "destructive" });
      return;
    }
    window.location.href = `tel:${phone}`;
  }

  const lineId = channels.find((c) => c.channel_type === "line" || c.channel_type === "line_oa")?.external_id;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10">
          <Wallet className="h-4 w-4" /> แจ้งขอชำระเงิน
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="inline-flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-400" /> แจ้งขอชำระเงิน — {customerName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Summary */}
          <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-muted/30 p-3 text-center">
            <div>
              <div className="text-[10px] text-muted-foreground">ยอดรวม</div>
              <div className="font-mono text-sm font-bold">{formatBaht(salePrice)}</div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">ชำระแล้ว</div>
              <div className="font-mono text-sm font-bold text-emerald-400">{formatBaht(totalPaid)}</div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">คงเหลือ</div>
              <div className={`font-mono text-sm font-bold ${outstanding > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                {formatBaht(outstanding)}
              </div>
            </div>
          </div>

          {/* Preset selector */}
          <div className="space-y-2">
            <Label className="text-xs">เลือกประเภทการขอเก็บ</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(PRESET_META) as Preset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setPreset(p);
                    setMessageDirty(false);
                  }}
                  className={`rounded-md border-2 p-2 text-left text-xs transition ${
                    preset === p
                      ? "border-emerald-400 bg-emerald-500/10"
                      : "border-border bg-card/40 hover:border-emerald-400/40"
                  }`}
                >
                  <div className="font-semibold">{PRESET_META[p].label}</div>
                  <div className="mt-0.5 text-[10px] text-muted-foreground">{PRESET_META[p].description}</div>
                </button>
              ))}
            </div>

            {/* Sub-options based on preset */}
            {preset === "deposit" && (
              <div className="space-y-2 rounded-md border border-border bg-card/40 p-2">
                <div className="flex items-center gap-2">
                  <Label className="text-xs whitespace-nowrap">มัดจำ:</Label>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    value={depositPct}
                    onChange={(e) => {
                      setDepositPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)));
                      setMessageDirty(false);
                    }}
                    className="h-8 w-20"
                  />
                  <span className="text-xs">% = </span>
                  <span className="font-mono text-sm font-bold text-emerald-400">{formatBaht(requestedAmount)}</span>
                  <div className="ml-auto flex gap-1">
                    {[30, 50].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => { setDepositPct(p); setMessageDirty(false); }}
                        className={`rounded border px-2 py-0.5 text-[11px] transition ${depositPct === p ? "border-emerald-400 bg-emerald-500/10 text-emerald-300" : "border-border hover:border-emerald-400/40"}`}
                      >
                        {p}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* แนะนำมัดจำให้ครอบค่าโรงงาน */}
                {coverPct > 0 && (
                  <button
                    type="button"
                    onClick={() => { setDepositPct(coverPct); setMessageDirty(false); }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition ${
                      depositPct >= coverPct
                        ? "border-emerald-500/40 bg-emerald-500/10"
                        : "border-amber-500/50 bg-amber-500/10 hover:border-amber-400"
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span>📦</span>
                      <span className={depositPct >= coverPct ? "text-emerald-200" : "text-amber-200"}>
                        {depositPct >= coverPct ? "มัดจำนี้ครอบค่าโรงงานแล้ว" : `แนะนำมัดจำครอบค่าโรงงาน (${coverPct}%)`}
                      </span>
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatBaht(coverAmount)}
                    </span>
                  </button>
                )}
                {coverPct > 0 && depositPct < coverPct && (
                  <p className="text-[11px] text-amber-300">
                    ⚠️ มัดจำ {formatBaht(requestedAmount)} ยังไม่พอค่าโรงงาน {formatBaht(factoryCost)} — ต้องควักเองอีก {formatBaht(Math.max(0, factoryCost - requestedAmount))}
                  </p>
                )}
              </div>
            )}
            {preset === "custom" && (
              <div className="flex items-center gap-2 rounded-md border border-border bg-card/40 p-2">
                <Label className="text-xs whitespace-nowrap">จำนวนเงิน (บาท):</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={customAmount}
                  onChange={(e) => {
                    setCustomAmount(e.target.value);
                    setMessageDirty(false);
                  }}
                  className="h-8 flex-1"
                />
              </div>
            )}
          </div>

          {/* Warning if no bank info */}
          {!shopInfo?.bank_info?.trim() && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              <Info className="mr-1 inline h-3 w-3" /> ยังไม่ได้ตั้งข้อมูลบัญชีธนาคาร — ไปเพิ่มที่ <strong>Settings → ข้อมูลร้าน</strong>
            </div>
          )}

          {/* Message editor */}
          <div className="space-y-1.5">
            <Label className="text-xs">ข้อความที่จะส่ง (แก้ไขได้)</Label>
            <Textarea
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setMessageDirty(true);
              }}
              rows={10}
              className="font-mono text-xs"
            />
            <p className="text-[10px] text-muted-foreground">
              💡 ข้อความจะ reset เมื่อเปลี่ยน preset — แก้แล้วจะคงไว้
            </p>
          </div>

          {/* Channels available */}
          {channels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
              <Info className="h-3 w-3" /> ลูกค้ามี:
              {channels.map((c, i) => (
                <Badge key={i} variant="outline" className="text-[10px]">
                  {c.channel_type}{c.display_name ? `: ${c.display_name}` : ""}
                </Badge>
              ))}
            </div>
          )}

          {/* Quick send buttons */}
          <div className="space-y-2">
            <Label className="text-xs">ส่งผ่าน</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Button onClick={handleCopy} variant="outline" className="w-full">
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copy แล้ว!" : "Copy"}
              </Button>
              <Button onClick={openLine} className="w-full bg-[#06C755] text-white hover:bg-[#05a647]">
                <MessageCircle className="h-4 w-4" />
                {lineId ? "LINE" : "แชร์ LINE"}
              </Button>
              <Button onClick={openSMS} disabled={!phone} variant="outline" className="w-full">
                <MessageSquare className="h-4 w-4" /> SMS
              </Button>
              <Button onClick={openCall} disabled={!phone} variant="outline" className="w-full">
                <Phone className="h-4 w-4" /> โทร
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>ปิด</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
