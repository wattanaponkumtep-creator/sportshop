# พนักงานขาย AI (LINE OA + Facebook)

ลูกค้าทัก → AI ตอบและเก็บออเดอร์ → **โค้ด**คิดราคา → ลูกค้ายืนยัน → เจ้าของออกแบบแล้วพิมพ์ `ส่งแบบ <เลข>` → ลูกค้าอนุมัติ → ส่งบัญชีร้าน → รับสลิป → เจ้าของยืนยันเงิน

- ราคาและข้อมูลร้านที่บอทใช้: `lib/chatbot/catalog.ts` (ไม่ได้ใช้ราคาในหน้า /settings/pricing)
- กฎการคุยและเรื่องที่ต้องส่งต่อ: `lib/chatbot/brain.ts`
- ลำดับงานและคำสั่งของเจ้าของ: `lib/chatbot/engine.ts`
- ทดสอบ: `npm test`

## เปิดใช้
1. รัน `supabase/migrations/0043_sales_chatbot.sql` ก่อน deploy (ค่าเริ่มต้นคือปิด)
   และ `supabase/migrations/0044_real_prices.sql` เพื่อใส่ราคาจริงในหน้าคำนวณราคา (ปิดราคาตัวอย่าง ไม่ลบ)
2. ตรวจว่า `chat_bot_settings.owner_line_ids` เป็น LINE ของเจ้าของร้าน
3. AI ใช้ `ANTHROPIC_API_KEY` ก่อน ถ้าไม่มีจะใช้ `GEMINI_API_KEY`
4. เจ้าของพิมพ์ใน LINE ของร้าน: `บอท ทดสอบ` แล้วลองคุย จากนั้น `บอท เปิด` พิมพ์ `คำสั่ง` เพื่อดูคำสั่งทั้งหมด
5. ปิดข้อความตอบกลับอัตโนมัติใน LINE OA Manager ไม่อย่างนั้นลูกค้าจะได้สองคำตอบ

LINE ไม่แจ้งบอทเมื่อเจ้าของพิมพ์ตอบเองใน LINE OA ให้พิมพ์ `หยุด <เลข>` ก่อนคุยเอง ส่วน Facebook บอทหยุดให้เอง

## Facebook
ตั้งใน Vercel: `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`, `FB_APP_ID`, `FB_APP_SECRET`, `FB_VERIFY_TOKEN` (และ `FB_GRAPH_VERSION` ถ้าต้องการ)
Webhook: `/api/webhooks/messenger` เลือก `messages` และ `message_echoes`
ต้องได้สิทธิ์ `pages_messaging` จาก Meta ก่อนตอบลูกค้าทั่วไป และปิด Meta Business Agent เมื่อเปิดบอทนี้
