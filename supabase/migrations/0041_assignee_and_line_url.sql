-- 0041: ผู้รับผิดชอบงาน (assignee) บน jobs + ลิงก์ LINE ของร้านบน shop_info
-- เพิ่มคอลัมน์ใหม่แบบ nullable — ไม่กระทบข้อมูลเดิม
alter table public.jobs
  add column if not exists assignee uuid references public.users(id) on delete set null;

comment on column public.jobs.assignee is 'ผู้รับผิดชอบงาน (อ้างอิง users.id) — null = ยังไม่มอบหมาย';

create index if not exists jobs_assignee_idx on public.jobs(assignee);

alter table public.shop_info
  add column if not exists line_url text;

comment on column public.shop_info.line_url is 'ลิงก์เพิ่มเพื่อน LINE OA (เช่น https://lin.ee/xxxx) สำหรับปุ่มทักแชทหน้าร้าน';
