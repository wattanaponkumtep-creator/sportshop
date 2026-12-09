import { KeyRound, Gift } from "lucide-react";

export function AiSetupNotice() {
  return (
    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 text-sm">
      <div className="flex items-center gap-2 font-medium text-emerald-300">
        <Gift className="h-4 w-4" /> เปิดใช้ AI ฟรี (Google Gemini) — ทำครั้งเดียวจบ
      </div>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>
          เข้า <code className="rounded bg-muted px-1">aistudio.google.com/apikey</code> ล็อกอินด้วยบัญชี Google
          (ที่มีอยู่แล้วก็ได้)
        </li>
        <li>กด <b>“Create API key”</b> → คัดลอกคีย์ (ฟรี ไม่ต้องผูกบัตร)</li>
        <li>ไปที่ Vercel → โปรเจกต์ sportshop → Settings → Environment Variables</li>
        <li>
          เพิ่มตัวแปร <code className="rounded bg-muted px-1">GEMINI_API_KEY</code> = คีย์ที่คัดลอกมา
        </li>
        <li>กด Redeploy แล้วกลับมาหน้านี้ใช้งานได้เลย</li>
      </ol>
      <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
        <Gift className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
        <span>
          โควตาฟรีของ Gemini เหลือเฟือสำหรับร้าน (ร่างข้อความ/คอนเทนต์วันละหลายสิบครั้งก็ยังฟรี) —
          ไม่ต้องเติมเงิน ไม่ต้องผูกบัตร
        </span>
      </p>
      <p className="mt-1 flex items-start gap-1.5 text-[11px] text-muted-foreground/70">
        <KeyRound className="mt-0.5 h-3 w-3 shrink-0" />
        <span>
          ถ้าวันหลังอยากได้คุณภาพสูงขึ้น (เสียเงิน) ตั้ง <code className="rounded bg-muted px-1">ANTHROPIC_API_KEY</code>{" "}
          แทนได้ — ระบบจะสลับให้อัตโนมัติ
        </span>
      </p>
    </div>
  );
}
