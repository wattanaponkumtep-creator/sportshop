"use client";
import { useState } from "react";
import { ImageOff } from "lucide-react";

// กริดรูปผลงานสำหรับหน้าสาธารณะ — ซ่อนรูปที่โหลดไม่ขึ้นอัตโนมัติ (ไม่ให้ลูกค้าเห็นรูปเสีย)
export function PortfolioGrid({ images }: { images: string[] }) {
  const [broken, setBroken] = useState<Set<number>>(new Set());

  const allBroken = images.length > 0 && broken.size === images.length;

  if (allBroken) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/40 py-16 text-center">
        <ImageOff className="h-10 w-10 text-muted-foreground/50" />
        <p className="mt-3 text-sm text-muted-foreground">กำลังเตรียมรูปผลงาน เร็วๆ นี้</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {images.map((src, i) =>
        broken.has(i) ? null : (
          <div
            key={i}
            className="group overflow-hidden rounded-xl border border-border bg-muted transition-all duration-200 hover:-translate-y-1 hover:border-primary/50 hover:shadow-lg"
          >
            <div className="aspect-[4/5] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt="ผลงานเสื้อกีฬา"
                loading="lazy"
                onError={() => setBroken((prev) => new Set(prev).add(i))}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </div>
          </div>
        )
      )}
    </div>
  );
}
