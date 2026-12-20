"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import { askAssistant } from "@/app/(admin)/ai/actions";
import type { ChatMessage } from "@/lib/ai/generate";
import { Sparkles, Copy, Check, Loader2, Send, Eraser, User2 } from "lucide-react";

const SUGGESTIONS = [
  "สรุปสถานะร้านตอนนี้ให้หน่อย",
  "มีงานไหนเลยกำหนดส่งบ้าง",
  "คิวงานที่ต้องส่งใน 7 วันนี้",
  "งานไหนลูกค้ายังค้างจ่ายเยอะสุด",
  "ตอนนี้ถอนกำไรออกมาใช้ได้เท่าไหร่",
  "เสื้อโปโล 50 ตัว ราคาเท่าไหร่",
  "ช่วยเขียนโพสต์โปรโมทรับผลิตเสื้อทีมหน่อย",
  "ร้านควรโฟกัสอะไรเพื่อให้เงินสดคล่องขึ้น",
];

function Bubble({ m, onCopy }: { m: ChatMessage; onCopy: (t: string) => void }) {
  const isUser = m.role === "user";
  return (
    <div className={cn("flex gap-2", isUser ? "justify-end" : "justify-start")}>
      {!isUser && (
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
          <Sparkles className="h-4 w-4" />
        </div>
      )}
      <div
        className={cn(
          "group relative max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
          isUser
            ? "rounded-br-sm bg-primary text-primary-foreground"
            : "rounded-bl-sm bg-secondary/50",
        )}
      >
        {m.text}
        {!isUser && (
          <button
            type="button"
            onClick={() => onCopy(m.text)}
            className="absolute -right-2 -top-2 rounded-full border border-border bg-card p-1 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
            title="ก็อปปี้"
          >
            <Copy className="h-3 w-3" />
          </button>
        )}
      </div>
      {isUser && (
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          <User2 className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}

export function AiAssistant({ configured }: { configured: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const [isPending, startTransition] = useTransition();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, isPending]);

  function send(text: string) {
    const q = text.trim();
    if (!q || isPending) return;
    const next: ChatMessage[] = [...messages, { role: "user", text: q }];
    setMessages(next);
    setInput("");
    setErr("");
    startTransition(async () => {
      const res = await askAssistant(next);
      if (res.ok) {
        setMessages((prev) => [...prev, { role: "assistant", text: res.text }]);
      } else {
        setErr(res.error);
        toast({ title: "ไม่สำเร็จ", description: res.error, variant: "destructive" });
      }
    });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* ignore */
    }
  }

  const empty = messages.length === 0;

  return (
    <div className="flex h-[calc(100vh-13rem)] min-h-[420px] flex-col rounded-xl border border-border bg-card/40">
      {/* ประวัติแชท */}
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-4">
        {empty ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <Sparkles className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="font-medium">สวัสดีครับโอเว่น 👋 ถามอะไรเกี่ยวกับร้านก็ได้</p>
              <p className="text-sm text-muted-foreground">
                ผมเห็นข้อมูลร้านล่าสุด (ยอดขาย งาน ลูกค้า เงินสด โรงงาน ราคา) — ลองเลือกคำถามด้านล่าง
              </p>
            </div>
            <div className="flex max-w-xl flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={isPending}
                  onClick={() => send(s)}
                  className="rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((m, i) => (
              <Bubble key={i} m={m} onCopy={copy} />
            ))}
            {isPending && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> กำลังคิด...
              </div>
            )}
          </>
        )}
      </div>

      {/* ช่องพิมพ์ */}
      <div className="border-t border-border p-2 sm:p-3">
        {err && (
          <div className="mb-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            ⚠️ {err}
          </div>
        )}
        {copied && (
          <p className="mb-1 flex items-center gap-1 px-1 text-xs text-emerald-400">
            <Check className="h-3 w-3" /> ก็อปปี้แล้ว
          </p>
        )}
        <div className="flex items-end gap-2">
          {!empty && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0 text-muted-foreground"
              title="ล้างแชท"
              onClick={() => setMessages([])}
              disabled={isPending}
            >
              <Eraser className="h-4 w-4" />
            </Button>
          )}
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder={configured ? "พิมพ์คำถาม… (Enter ส่ง / Shift+Enter ขึ้นบรรทัดใหม่)" : "ตั้ง GEMINI_API_KEY ฟรีก่อน แล้วถามได้เลย"}
            className="max-h-40 min-h-[44px] flex-1 resize-none"
          />
          <Button
            type="button"
            size="icon"
            className="h-11 w-11 shrink-0"
            onClick={() => send(input)}
            disabled={isPending || !input.trim()}
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
          AI อาจพลาดได้ — ตรวจทานตัวเลข/ข้อความก่อนตัดสินใจหรือส่งลูกค้าทุกครั้ง
        </p>
      </div>
    </div>
  );
}
