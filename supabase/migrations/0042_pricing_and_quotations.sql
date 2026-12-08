-- =========================================================================
-- Pricing engine + Quotations (แผนก "การขาย")
--   • pricing_products      — ประเภทเสื้อ (พร้อมช่วงราคาตามจำนวน)
--   • pricing_tiers         — ราคาต่อตัวตามจำนวนสั่ง (ขั้นบันได)
--   • pricing_size_surcharges — ค่าไซส์ใหญ่ (3XL+, บวกต่อตัว)
--   • pricing_addons        — ออปชันเสริม (สกรีนชื่อ, โลโก้สปอนเซอร์ ฯลฯ) บวกต่อตัว
--   • quotations            — ใบเสนอราคา (เก็บ snapshot ของราคาที่คำนวณ)
-- ตั้งค่าได้เองหน้า /settings/pricing — seed ด้วยราคาตัวอย่าง (เจ้าของแก้ได้)
-- =========================================================================

-- ---------- ประเภทสินค้า + ช่วงราคา ----------
create table if not exists public.pricing_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.pricing_tiers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.pricing_products(id) on delete cascade,
  min_qty int not null default 1 check (min_qty >= 1),
  max_qty int,                                  -- null = ไม่จำกัด (ขั้นสูงสุด)
  unit_price numeric(10,2) not null default 0 check (unit_price >= 0),
  sort_order int not null default 0
);
create index if not exists pricing_tiers_product_idx on public.pricing_tiers(product_id, min_qty);

-- ---------- ค่าไซส์ใหญ่ (บวกต่อตัวตามไซส์) ----------
create table if not exists public.pricing_size_surcharges (
  id uuid primary key default gen_random_uuid(),
  size text not null,                           -- เช่น 3XL, 4XL
  surcharge numeric(10,2) not null default 0 check (surcharge >= 0),
  sort_order int not null default 0
);

-- ---------- ออปชันเสริม (บวกต่อตัว) ----------
create table if not exists public.pricing_addons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price numeric(10,2) not null default 0 check (price >= 0),
  is_active boolean not null default true,
  sort_order int not null default 0
);

-- ---------- ใบเสนอราคา ----------
create sequence if not exists public.quote_seq;

create or replace function public.generate_quote_code() returns text
language plpgsql as $$
declare
  yy text;
  seq_val int;
begin
  yy := lpad(((extract(year from now())::int + 543) % 100)::text, 2, '0');
  seq_val := nextval('public.quote_seq');
  return 'QT' || yy || lpad(seq_val::text, 4, '0');
end $$;

create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  quote_code text not null unique default public.generate_quote_code(),
  customer_name text not null,
  customer_phone text,
  customer_id uuid references public.customers(id) on delete set null,
  product_name text not null default '',
  quantity int not null default 0,
  unit_price numeric(10,2) not null default 0,   -- ราคาต่อตัว (ฐาน ก่อนออปชัน/ไซส์)
  items jsonb not null default '[]'::jsonb,       -- รายการย่อย: [{label, qty, unit, amount}]
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  deposit_pct numeric(5,2) not null default 50,
  deposit_amount numeric(12,2) not null default 0,
  note text,
  valid_until date,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'converted', 'expired', 'cancelled')),
  converted_job_id uuid references public.jobs(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists quotations_created_idx on public.quotations(created_at desc);
create index if not exists quotations_status_idx on public.quotations(status);
create index if not exists quotations_customer_idx on public.quotations(customer_id);

-- ---------- มัดจำเริ่มต้น (%) ----------
alter table public.shop_info add column if not exists default_deposit_pct numeric(5,2) not null default 50;
comment on column public.shop_info.default_deposit_pct is 'เปอร์เซ็นต์มัดจำเริ่มต้นสำหรับใบเสนอราคา';

-- ---------- RLS: ทีมงานเท่านั้น ----------
alter table public.pricing_products enable row level security;
alter table public.pricing_tiers enable row level security;
alter table public.pricing_size_surcharges enable row level security;
alter table public.pricing_addons enable row level security;
alter table public.quotations enable row level security;

drop policy if exists pricing_products_all on public.pricing_products;
create policy pricing_products_all on public.pricing_products
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists pricing_tiers_all on public.pricing_tiers;
create policy pricing_tiers_all on public.pricing_tiers
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists pricing_size_surcharges_all on public.pricing_size_surcharges;
create policy pricing_size_surcharges_all on public.pricing_size_surcharges
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists pricing_addons_all on public.pricing_addons;
create policy pricing_addons_all on public.pricing_addons
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists quotations_all on public.quotations;
create policy quotations_all on public.quotations
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- ---------- Seed ราคาตัวอย่าง (เจ้าของแก้ได้หน้า /settings/pricing) ----------
do $$
declare
  p_round uuid;
  p_polo  uuid;
  p_long  uuid;
begin
  if not exists (select 1 from public.pricing_products) then
    insert into public.pricing_products (name, sort_order) values ('เสื้อบอลคอกลม (ซับลิเมชัน)', 1) returning id into p_round;
    insert into public.pricing_products (name, sort_order) values ('เสื้อโปโล', 2) returning id into p_polo;
    insert into public.pricing_products (name, sort_order) values ('เสื้อแขนยาว', 3) returning id into p_long;

    insert into public.pricing_tiers (product_id, min_qty, max_qty, unit_price, sort_order) values
      (p_round, 1, 29, 200, 1), (p_round, 30, 49, 170, 2), (p_round, 50, 99, 150, 3), (p_round, 100, null, 135, 4),
      (p_polo, 1, 29, 250, 1),  (p_polo, 30, 49, 220, 2),  (p_polo, 50, 99, 195, 3),  (p_polo, 100, null, 175, 4),
      (p_long, 1, 29, 270, 1),  (p_long, 30, 49, 240, 2),  (p_long, 50, 99, 215, 3),  (p_long, 100, null, 195, 4);
  end if;

  if not exists (select 1 from public.pricing_size_surcharges) then
    insert into public.pricing_size_surcharges (size, surcharge, sort_order) values
      ('3XL', 20, 1), ('4XL', 40, 2), ('5XL', 60, 3);
  end if;

  if not exists (select 1 from public.pricing_addons) then
    insert into public.pricing_addons (name, price, sort_order) values
      ('สกรีนชื่อ + เบอร์', 25, 1), ('โลโก้สปอนเซอร์', 20, 2);
  end if;
end $$;
