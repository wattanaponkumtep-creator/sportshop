-- =========================================================================
-- คิวอนุมัติของ CEO: แต่ละฝ่ายเตรียมงาน แล้วรอเจ้าของร้านกดอนุมัติใน LINE ก่อนส่งต่อ
--   • chat_bot_settings.approvals_mode — ปิด / ทดสอบ / เปิด (ค่าเริ่มต้นคือปิด)
--   • job_approvals — หนึ่งแถวต่องานต่อจุดตรวจ
-- เพิ่มอย่างเดียว ไม่แก้ข้อมูลเดิม รันซ้ำได้ ต้องรัน 0043 มาก่อน
-- =========================================================================

alter table public.chat_bot_settings
  add column if not exists approvals_mode text not null default 'off'
  check (approvals_mode in ('off', 'test', 'on'));

create table if not exists public.job_approvals (
  id uuid primary key default gen_random_uuid(),
  ref int generated always as identity unique,      -- เลขสั้นที่เจ้าของใช้ใน LINE
  job_id uuid not null references public.jobs(id) on delete cascade,
  gate text not null check (gate in ('factory', 'shipping')),
  is_test boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'sent_back', 'closed')),
  shown_key text,                                   -- ข้อมูลชุดที่เจ้าของเห็นล่าสุด กันการอนุมัติข้อมูลที่เปลี่ยนไปแล้ว
  shown_complete boolean not null default false,
  core_key text,                                    -- ข้อมูลสำคัญตอนอนุมัติ ถ้าเปลี่ยนทีหลังต้องอนุมัติใหม่
  reason text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, gate, is_test)
);

alter table public.job_approvals enable row level security;
drop policy if exists job_approvals_all on public.job_approvals;
create policy job_approvals_all on public.job_approvals
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
