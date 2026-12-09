import { isAiConfigured } from "@/lib/ai/generate";
import { MarketingStudio } from "@/components/ai/marketing-studio";
import { AiSetupNotice } from "@/components/ai/ai-setup-notice";
import { Megaphone } from "lucide-react";

export const dynamic = "force-dynamic";

export default function MarketingPage() {
  const configured = isAiConfigured();
  return (
    <div className="container space-y-4 p-3 sm:space-y-6 sm:p-4 md:p-8">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Megaphone className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">การตลาด / สร้างคอนเทนต์</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          ให้ AI ช่วยเขียนโพสต์ Facebook / LINE / IG พร้อมแฮชแท็ก — ใส่สิ่งที่อยากโปรโมท กดสร้าง แล้วก็อปไปโพสต์
        </p>
      </header>

      {!configured && <AiSetupNotice />}

      <MarketingStudio configured={configured} />
    </div>
  );
}
