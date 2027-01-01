-- =========================================================================
-- ทุกฝ่ายทำงานผ่าน LINE: รายจ่ายและโพสต์ที่รอเจ้าของอนุมัติ และจุดตรวจของฝ่ายบัญชี
-- เพิ่มอย่างเดียว ไม่แก้ข้อมูลเดิม รันซ้ำได้ ต้องรัน 0045 มาก่อน
-- =========================================================================

alter table public.job_approvals drop constraint if exists job_approvals_gate_check;
alter table public.job_approvals add constraint job_approvals_gate_check
  check (gate in ('factory', 'shipping', 'accounting'));

create table if not exists public.owner_tasks (
  id uuid primary key default gen_random_uuid(),
  -- ใช้เลขชุดเดียวกับ job_approvals เพื่อให้ "อนุมัติ 12" หมายถึงเรื่องเดียวเสมอ
  ref int not null unique default nextval(pg_get_serial_sequence('public.job_approvals', 'ref')),
  kind text not null check (kind in ('expense', 'post')),
  payload jsonb not null,
  is_test boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'cancelled')),
  source_id text unique,                            -- เลขข้อความ LINE กันบันทึกซ้ำเมื่อ LINE ส่งซ้ำ
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

alter table public.owner_tasks enable row level security;
drop policy if exists owner_tasks_all on public.owner_tasks;
create policy owner_tasks_all on public.owner_tasks
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
