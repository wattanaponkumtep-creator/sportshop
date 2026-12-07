-- =========================================================================
-- ยกเลิกฟีเจอร์ "สลิปรอยืนยัน" (spec-02) — เจ้าของขอเอาออก (ยังไม่เวิร์ค)
-- ลบตาราง slip_candidates + คอลัมน์ shop_info.slip_auto_reply
-- (idempotent: ถ้าไม่เคยมี 0039 ก็ข้ามได้ไม่ error)
-- =========================================================================

drop table if exists public.slip_candidates cascade;
alter table public.shop_info drop column if exists slip_auto_reply;
