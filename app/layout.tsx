import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { lineSeedTH } from "./fonts";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "SportShop — ระบบจัดการร้านเสื้อกีฬา",
  description: "ระบบจัดการออเดอร์ ลูกค้า โรงงาน และไฟล์งานสำหรับร้านรับผลิตเสื้อกีฬาพิมพ์ลาย",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={`${inter.variable} ${lineSeedTH.variable}`} suppressHydrationWarning>
      <body className="font-sans">
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
