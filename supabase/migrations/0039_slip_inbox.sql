-- =========================================================================
-- สลิปรอยืนยัน (spec-02) — ลูกค้าส่งสลิปใน LINE → AI อ่านยอด → แอดมินกดยืนยัน
-- ระบบไม่บันทึกเงินเองโดยไม่มีคนกดยืนยัน (สลิปปลอมได้ / AI อ่านผิดได้)
-- =========================================================================

create table if not exists public.slip_candidates (
  id uuid primary key default gen_random_uuid(),
  line_message_id text unique,                                  -- กันประมวลผลซ้ำเมื่อ LINE ส่ง event ซ้ำ
  line_user_id text,
  customer_id uuid references public.customers(id) on delete set null,
  image_path text,                                              -- path ใน R2
  image_sha256 text,                                            -- กันสลิปเดิมส่งซ้ำ
  is_slip boolean,                                              -- AI ตอบว่าเป็นสลิปหรือไม่
  amount numeric(12,2),
  transferred_at timestamptz,
  bank text,
  sender_name text,
  receiver_name text,
  reference text,                                               -- เลขอ้างอิงในสลิป ถ้ามี
  ai_raw jsonb,                                                 -- คำตอบ AI ทั้งหมด ไว้ดูย้อนหลัง
  suggested_job_id uuid references public.jobs(id) on delete set null,
  status text not null default 'pending'
    check (status in ('processing', 'pending', 'confirmed', 'rejected', 'not_slip', 'error')),
  payment_id uuid references public.payments(id) on delete set null,  -- หลังยืนยัน
  error text,
  decided_by uuid references public.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists slip_candidates_status_idx on public.slip_candidates(status);
create index if not exists slip_candidates_customer_idx on public.slip_candidates(customer_id);
create index if not exists slip_candidates_sha_idx on public.slip_candidates(image_sha256);

alter table public.slip_candidates enable row level security;
drop policy if exists slip_candidates_all on public.slip_candidates;
create policy slip_candidates_all on public.slip_candidates
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- เปิด realtime เพื่อให้กระดิ่ง/หน้าอัปเดตสด (ปลอดภัยถ้ารันซ้ำ)
do $$
begin
  begin
    execute 'alter publication supabase_realtime add table public.slip_candidates';
  exception when duplicate_object then
    null; -- มีอยู่แล้ว ข้าม
  end;
end $$;

-- (ปิดไว้เป็นค่าเริ่มต้น) ตอบลูกค้าอัตโนมัติเมื่อได้รับสลิป
alter table public.shop_info add column if not exists slip_auto_reply boolean not null default false;
