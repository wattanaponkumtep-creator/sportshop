-- =========================================================================
-- ข่าวถึงเพื่อนใน LINE ของร้าน ที่รอเจ้าของกดส่ง
-- เพิ่มชนิดเรื่องอย่างเดียว ไม่แก้ข้อมูลเดิม รันซ้ำได้ ต้องรัน 0046 มาก่อน
-- =========================================================================

alter table public.owner_tasks drop constraint if exists owner_tasks_kind_check;
alter table public.owner_tasks add constraint owner_tasks_kind_check
  check (kind in ('expense', 'post', 'news'));
