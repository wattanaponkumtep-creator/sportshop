"use client";
import { useState, useTransition } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import { generateMarketingContent } from "@/app/(admin)/marketing/actions";
import { Megaphone, Copy, Check, Loader2 } from "lucide-react";

const CHANNELS = [
  { value: "facebook", label: "Facebook" },
  { value: "line", label: "LINE" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
];
const TONES = [
  { value: "friendly", label: "เป็นกันเอง สนุก" },
  { value: "sale", label: "เร่งปิดการขาย / โปรโมชัน" },
  { value: "formal", label: "ทางการ น่าเชื่อถือ" },
];

export function MarketingStudio({ configured }: { configured: boolean }) {
  const [channel, setChannel] = useState("facebook");
  const [tone, setTone] = useState("friendly");
  const [topic, setTopic] = useState("");
  const [sellingPoints, setSellingPoints] = useState("");
  const [result, setResult] = useState("");
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  function go() {
    setResult("");
    startTransition(async () => {
      const res = await generateMarketingContent({ channel, tone, topic, sellingPoints });
      if (res.ok) setResult(res.text);
      else toast({ title: "ไม่สำเร็จ", description: res.error, variant: "destructive" });
    });
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardContent className="space-y-4 pt-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>ช่องทาง</Label>
              <Select value={channel} onValueChange={setChannel}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{CHANNELS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>โทน</Label>
              <Select value={tone} onValueChange={setTone}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{TONES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="topic">อยากโปรโมทอะไร? *</Label>
            <Input id="topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="เช่น โปรรับผลิตเสื้อบอลทีม สั่ง 30 ตัวขึ้นไป ลด 10%" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sp">จุดขายที่อยากเน้น (ไม่บังคับ)</Label>
            <Textarea id="sp" rows={3} value={sellingPoints} onChange={(e) => setSellingPoints(e.target.value)} placeholder="เช่น ผ้าไมโครเกรดดี พิมพ์ซับลิเมชันสีไม่ลอก ส่งไว งานด่วนได้" />
          </div>
          <Button onClick={go} disabled={isPending || !topic.trim()} className="w-full">
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
            {isPending ? "AI กำลังเขียน..." : "สร้างคอนเทนต์"}
          </Button>
          {!configured && <p className="text-xs text-emerald-400">* ตั้ง GEMINI_API_KEY (ฟรี) ก่อน ถึงจะได้ผลลัพธ์จริง — ดูวิธีด้านบน</p>}
        </CardContent>
      </Card>

      <Card className={result ? "border-primary/30" : "border-dashed"}>
        <CardContent className="space-y-3 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-primary">คอนเทนต์ที่ได้</span>
            {result && (
              <Button size="sm" variant="outline" onClick={copy}>
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? "ก็อปแล้ว" : "ก็อปปี้"}
              </Button>
            )}
          </div>
          {result ? (
            <div className="whitespace-pre-wrap rounded-lg bg-secondary/40 p-3 text-sm leading-relaxed">{result}</div>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">กรอกข้อมูลด้านซ้าย แล้วกด &quot;สร้างคอนเทนต์&quot;</p>
          )}
          {result && <p className="text-[11px] text-muted-foreground">ตรวจทาน/ปรับให้เข้ากับร้านก่อนโพสต์จริงนะครับ</p>}
        </CardContent>
      </Card>
    </div>
  );
}
