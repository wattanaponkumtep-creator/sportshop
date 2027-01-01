-- =========================================================================
-- บอทขายถามเจ้าของแล้วคุยกับลูกค้าต่อ และรับส่งงานออกแบบผ่าน LINE
-- เพิ่มอย่างเดียว ไม่แก้ข้อมูลเดิม รันซ้ำได้ ต้องรัน 0043 มาก่อน
-- =========================================================================

alter table public.chat_conversations
  add column if not exists pending jsonb not null default '[]'::jsonb;

-- รับงานออกแบบผ่าน LINE: เริ่มรอแบบเมื่อไร และทวงเจ้าของล่าสุดเมื่อไร
alter table public.chat_conversations
  add column if not exists design_since timestamptz,
  add column if not exists design_chased_at timestamptz;

-- รูปจากแชท: รูปอ้างอิงของลูกค้าที่ส่งต่อให้เจ้าของ และรูปแบบที่เจ้าของส่งให้ลูกค้า (ไม่เก็บสลิป)
create table if not exists public.chat_images (
  id uuid primary key default gen_random_uuid(),
  source_id text not null unique,                   -- เลขข้อความ LINE กันรับซ้ำ
  role text not null check (role in ('owner', 'customer')),
  conversation_id uuid references public.chat_conversations(id) on delete cascade, -- เจ้าของรูป หรือลูกค้าที่ได้รับแบบ
  url text not null,
  preview_url text not null,
  used_at timestamptz,                              -- ส่งต่อหรือทิ้งแล้ว
  created_at timestamptz not null default now()
);
create index if not exists chat_images_waiting_idx on public.chat_images(role, created_at) where used_at is null;

alter table public.chat_images enable row level security;
drop policy if exists chat_images_all on public.chat_images;
create policy chat_images_all on public.chat_images
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
