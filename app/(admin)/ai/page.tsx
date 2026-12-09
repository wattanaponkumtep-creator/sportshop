import { isAiConfigured } from "@/lib/ai/generate";
import { AiAssistant } from "@/components/ai/ai-assistant";
import { Sparkles } from "lucide-react";
import { AiSetupNotice } from "@/components/ai/ai-setup-notice";

export const dynamic = "force-dynamic";

export default function AiPage() {
  const configured = isAiConfigured();
  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Sparkles className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">ผู้ช่วย AI</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          ให้ AI ช่วยร่างข้อความตอบลูกค้า แจ้งเก็บมัดจำ สรุปข้อความ หรือเกลาให้สุภาพ — ก็อปไปใช้ได้เลย
        </p>
      </header>

      {!configured && <AiSetupNotice />}

      <AiAssistant configured={configured} />
    </div>
  );
}
