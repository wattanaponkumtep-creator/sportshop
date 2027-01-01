-- =========================================================================
-- พนักงานขาย AI: ตอบแชท LINE OA + Facebook Messenger จนถึงรับมัดจำ
--   • chat_bot_settings  — สวิตช์ปิด / ทดสอบ / เปิด และ LINE ของเจ้าของร้าน
--   • chat_conversations — ลูกค้าหนึ่งคนต่อหนึ่งช่องทาง พร้อมออเดอร์ที่เก็บได้
--   • chat_messages      — ประวัติแชทที่ AI ใช้ตอบ
-- เพิ่มตารางใหม่อย่างเดียว ไม่แก้ตารางเดิม ค่าเริ่มต้นคือ "ปิด"
-- =========================================================================

create table if not exists public.chat_bot_settings (
  id int primary key default 1 check (id = 1),
  mode text not null default 'off' check (mode in ('off', 'test', 'on')),
  owner_line_ids text[] not null default '{}',
  enabled_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ตั้ง LINE เจ้าของร้านให้เองเฉพาะเมื่อมีผู้รับสรุปประจำวันคนเดียว
insert into public.chat_bot_settings (id, owner_line_ids)
select 1, case when count(*) = 1 then array_agg(line_user_id) else '{}'::text[] end
from public.digest_recipients where is_active
on conflict (id) do nothing;

create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  ref int generated always as identity unique,   -- เลขสั้นที่เจ้าของใช้สั่งงาน
  channel text not null check (channel in ('line', 'messenger')),
  external_id text not null,
  display_name text,
  mode text not null default 'bot' check (mode in ('bot', 'human')),
  stage text not null default 'selling'
    check (stage in ('selling', 'designing', 'design_review', 'awaiting_deposit', 'slip_sent', 'deposit_paid')),
  order_data jsonb not null default '{}'::jsonb,
  quoted_key text,                               -- ออเดอร์ที่ลูกค้าเห็นสรุปราคาแล้ว
  quotation_id uuid references public.quotations(id) on delete set null,
  last_alert_at timestamptz,
  owner_cleared boolean not null default false,   -- เจ้าของดูแล้วและสั่งให้บอทคุยต่อ
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel, external_id)
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  role text not null check (role in ('customer', 'bot', 'owner')),
  kind text not null default 'text',
  body text not null default '',
  external_id text unique,                       -- กันข้อความซ้ำเมื่อ LINE/Facebook ส่งซ้ำ
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_conv_idx on public.chat_messages(conversation_id, seq desc);

alter table public.chat_bot_settings enable row level security;
alter table public.chat_conversations enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists chat_bot_settings_all on public.chat_bot_settings;
create policy chat_bot_settings_all on public.chat_bot_settings
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists chat_conversations_all on public.chat_conversations;
create policy chat_conversations_all on public.chat_conversations
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists chat_messages_all on public.chat_messages;
create policy chat_messages_all on public.chat_messages
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
