import { redirect } from "next/navigation";

// รวมการตลาด/คอนเทนต์เข้ากับผู้ช่วย AI แล้ว — แค่พิมพ์ขอให้ผู้ช่วยเขียนโพสต์ได้เลย
export default function MarketingPage() {
  redirect("/ai");
}
