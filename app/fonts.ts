import localFont from "next/font/local";

// LINE Seed Sans TH — self-hosted (ไม่มีใน Google Fonts)
// ที่มา: npm @fontpkg/line-seed-sans-th@1.0.1 (SIL OFL)
export const lineSeedTH = localFont({
  src: [
    { path: "./fonts/LINESeedSansTH_Rg.ttf", weight: "400", style: "normal" },
    { path: "./fonts/LINESeedSansTH_Bd.ttf", weight: "700", style: "normal" },
    { path: "./fonts/LINESeedSansTH_XBd.ttf", weight: "800", style: "normal" },
  ],
  variable: "--font-thai",
  display: "swap",
});
