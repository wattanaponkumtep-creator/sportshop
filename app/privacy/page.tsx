import type { Metadata } from "next";
import { PublicHeader, PublicFooter } from "@/components/public/public-layout";
import { SHOP_PHONE } from "@/lib/chatbot/catalog";

export const metadata: Metadata = { title: "นโยบายความเป็นส่วนตัว | PUA SPORT สัตหีบ" };

const SECTIONS: { id?: string; title: string; items: string[] }[] = [
  { title: "ข้อมูลที่ร้านเก็บ", items: [
    "ข้อความ รูป และไฟล์ที่คุณส่งให้ร้านทาง LINE, Facebook Messenger หรือเว็บไซต์ รวมถึงชื่อโปรไฟล์และรหัสผู้ใช้ของแอปแชท",
    "ข้อมูลสั่งซื้อ เช่น ชื่อ เบอร์โทร ที่อยู่จัดส่ง รายชื่อ เบอร์เสื้อ และไซส์",
    "หลักฐานการโอนเงินที่คุณส่งมา ร้านไม่ขอรหัสผ่านหรือเลขบัตรเครดิต",
  ] },
  { title: "ร้านใช้ข้อมูลทำอะไร", items: [
    "ตอบคำถาม เสนอราคา ออกแบบ ผลิต จัดส่ง และดูแลหลังการขาย",
    "ทำบัญชีและเก็บหลักฐานการซื้อขาย",
    "แจ้งข่าวของร้านแก่ผู้ที่เป็นเพื่อนกับ LINE ร้าน หยุดรับได้โดยบล็อกบัญชีร้าน",
    "ร้านไม่ขายข้อมูลของคุณ",
  ] },
  { title: "การตอบแชทด้วย AI", items: [
    "ร้านใช้ระบบอัตโนมัติช่วยตอบแชท ข้อความในแชทจึงถูกส่งให้ผู้ให้บริการ AI ประมวลผลเพื่อสร้างคำตอบ",
    "พิมพ์ขอคุยกับเจ้าของร้านได้ทุกเมื่อ",
  ] },
  { title: "ร้านส่งข้อมูลให้ใคร", items: [
    "โรงงานผลิต ได้รับแบบ จำนวน รายชื่อ เบอร์เสื้อ และไซส์เท่าที่ต้องใช้ผลิต",
    "บริษัทขนส่ง ได้รับชื่อ เบอร์โทร และที่อยู่ที่ใช้จัดส่ง",
    "ผู้ให้บริการระบบของร้าน ได้แก่ ที่เก็บข้อมูลและเว็บไซต์ แอปแชท และ AI ซึ่งบางรายเก็บข้อมูลนอกประเทศไทย",
    "หน่วยงานรัฐ เมื่อกฎหมายกำหนด",
  ] },
  { title: "เก็บไว้นานแค่ไหน", items: [
    "เก็บเท่าที่จำเป็นต่อการดูแลออเดอร์ สั่งซ้ำ และทำบัญชี หรือจนกว่าคุณจะขอลบ ยกเว้นข้อมูลที่กฎหมายให้เก็บต่อ",
  ] },
  { id: "delete", title: "ขอดู แก้ไข หรือลบข้อมูล", items: [
    `ทักแชทร้านทางช่องทางที่เคยคุย แล้วพิมพ์ว่า "ขอลบข้อมูล" หรือโทร ${SHOP_PHONE}`,
    "บอกชื่อหรือเบอร์โทรที่ใช้สั่ง เพื่อให้ร้านค้นหาข้อมูลได้ถูกคน",
    "ร้านจะลบข้อมูลแชทและข้อมูลติดต่อภายใน 30 วัน แล้วแจ้งกลับ หลักฐานการซื้อขายที่กฎหมายให้เก็บ จะเก็บเท่าที่จำเป็น",
  ] },
];

export default function PrivacyPage() {
  return (
    <>
      <PublicHeader />
      <main className="container mx-auto max-w-3xl px-4 py-12">
        <h1 className="font-display text-3xl font-bold tracking-tight">นโยบายความเป็นส่วนตัว</h1>
        <p className="mt-3 text-muted-foreground">
          ร้าน PUA SPORT สัตหีบ รับทำเสื้อกีฬาพิมพ์ลาย ใช้นโยบายนี้กับเว็บไซต์ LINE และเพจ Facebook ของร้าน ปรับปรุงล่าสุด 2 มกราคม 2570
        </p>
        {SECTIONS.map((s) => (
          <section key={s.title} id={s.id} className="mt-8 scroll-mt-24">
            <h2 className="text-xl font-semibold">{s.title}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed">
              {s.items.map((i) => <li key={i}>{i}</li>)}
            </ul>
          </section>
        ))}
        <section className="mt-10 border-t pt-6 text-sm text-muted-foreground" lang="en">
          <h2 className="font-semibold text-foreground">Summary in English</h2>
          <p className="mt-2 leading-relaxed">
            PUA SPORT Sattahip collects the messages, images and order details you send us to answer questions, design, produce and deliver
            sportswear. Chats are processed by an automated assistant that uses AI service providers. We do not sell personal data. To have your
            data deleted, message the shop &quot;delete my data&quot; in the same chat or call {SHOP_PHONE}. We complete requests within 30 days.
          </p>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}
