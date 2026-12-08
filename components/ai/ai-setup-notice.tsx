import { KeyRound } from "lucide-react";

export function AiSetupNotice() {
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
      <div className="flex items-center gap-2 font-medium text-amber-200">
        <KeyRound className="h-4 w-4" /> ต้องตั้งค่า API key ก่อนใช้ผู้ช่วย AI
      </div>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>สมัคร/เติมเครดิตที่ <code className="rounded bg-muted px-1">console.anthropic.com</code> แล้วสร้าง API key</li>
        <li>ไปที่ Vercel → โปรเจกต์ sportshop → Settings → Environment Variables</li>
        <li>เพิ่มตัวแปร <code className="rounded bg-muted px-1">ANTHROPIC_API_KEY</code> = คีย์ของคุณ</li>
        <li>กด Redeploy</li>
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">
        💡 ค่าใช้จ่ายคิดตามการใช้งานจริง (โมเดลประหยัด Haiku ราคาถูกมาก) — เป็นเรื่องที่เจ้าของตัดสินใจเติมเครดิตเองครับ
      </p>
    </div>
  );
}
