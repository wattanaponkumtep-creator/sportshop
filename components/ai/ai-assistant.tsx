"use client";
import { useState, useTransition } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import { runAssistant } from "@/app/(admin)/ai/actions";
import { Sparkles, Copy, Check, Loader2, MessageSquareReply, HandCoins, FileText, Wand2 } from "lucide-react";

const TASKS = [
  { key: "reply", label: "ร่างข้อความตอบลูกค้า", icon: MessageSquareReply, placeholder: "วางข้อความลูกค้า หรือพิมพ์สรุปว่าลูกค้าถามอะไร เช่น ลูกค้าถามราคาเสื้อบอล 25 ตัว งบ 5000" },
  { key: "deposit", label: "แจ้งเก็บมัดจำ", icon: HandCoins, placeholder: "ใส่รายละเอียด เช่น ทีมโรจน์ สั่งเสื้อ 30 ตัว ยอด 5,100 บาท เก็บมัดจำ 50%" },
  { key: "summarize", label: "สรุป/ย่อข้อความ", icon: FileText, placeholder: "วางข้อความยาวๆ ที่อยากให้ย่อ" },
  { key: "polish", label: "เกลาให้สุภาพ", icon: Wand2, placeholder: "วางข้อความที่อยากให้เกลาให้อ่านลื่น สุภาพ" },
  { key: "freeform", label: "พิมพ์โจทย์เอง", icon: Sparkles, placeholder: "พิมพ์สิ่งที่อยากให้ช่วย เช่น เขียนคำอวยพรปีใหม่ให้ลูกค้า" },
] as const;

export function AiAssistant({ configured }: { configured: boolean }) {
  const [task, setTask] = useState<string>("reply");
  const [input, setInput] = useState("");
  const [result, setResult] = useState("");
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  const active = TASKS.find((t) => t.key === task) ?? TASKS[0];

  function go() {
    setResult("");
    startTransition(async () => {
      const res = await runAssistant({ task, input });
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
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {TASKS.map((t) => {
          const Icon = t.icon;
          const on = t.key === task;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTask(t.key)}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm transition-colors",
                on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:bg-accent",
              )}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={5}
            placeholder={active.placeholder}
          />
          <Button onClick={go} disabled={isPending || !input.trim()} className="w-full sm:w-auto">
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {isPending ? "AI กำลังคิด..." : "ให้ AI ช่วย"}
          </Button>
          {!configured && (
            <p className="text-xs text-emerald-400">* ตั้ง GEMINI_API_KEY (ฟรี) ก่อน ถึงจะได้ผลลัพธ์จริง — ดูวิธีด้านบน</p>
          )}
        </CardContent>
      </Card>

      {result && (
        <Card className="border-primary/30">
          <CardContent className="space-y-3 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-primary">ผลลัพธ์จาก AI</span>
              <Button size="sm" variant="outline" onClick={copy}>
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? "ก็อปแล้ว" : "ก็อปปี้"}
              </Button>
            </div>
            <div className="whitespace-pre-wrap rounded-lg bg-secondary/40 p-3 text-sm leading-relaxed">{result}</div>
            <p className="text-[11px] text-muted-foreground">AI อาจมีพลาดได้ — ตรวจทานก่อนส่งลูกค้าทุกครั้ง</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
