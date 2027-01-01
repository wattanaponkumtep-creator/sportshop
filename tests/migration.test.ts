import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { COLLAR_GROUPS, TIER_MIN, LONG_SLEEVE, FABRICS, LOGO_3D, WOVEN_COLLAR, WOVEN_CUFF, PANTS, SOCKS } from "@/lib/chatbot/catalog";

test("migration 0043 รันได้ รันซ้ำได้ และเริ่มที่ปิด", async () => {
  const db = new PGlite();
  await db.exec(`create role authenticated; create function public.is_staff() returns boolean language sql as 'select true';
    create table public.quotations (id uuid primary key default gen_random_uuid());
    create table public.digest_recipients (line_user_id text, is_active boolean); insert into public.digest_recipients values ('Uo', true);`);
  const sql = readFileSync("supabase/migrations/0043_sales_chatbot.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
  const { rows } = await db.query("select mode, owner_line_ids from public.chat_bot_settings");
  assert.deepEqual(rows, [{ mode: "off", owner_line_ids: ["Uo"] }]);
  await db.exec("insert into public.chat_conversations (channel, external_id) values ('line','U1')");
  await assert.rejects(db.exec("insert into public.chat_conversations (channel, external_id) values ('line','U1')"));
});

test("migration 0044 ใส่ราคาจริงตรงกับบอท ปิดราคาตัวอย่าง และรันซ้ำได้", async () => {
  const db = new PGlite();
  await db.exec(`create role authenticated; create function public.is_staff() returns boolean language sql as 'select true';
    create table public.customers (id uuid primary key); create table public.jobs (id uuid primary key);
    create table public.users (id uuid primary key); create table public.shop_info (id int);`);
  await db.exec(readFileSync("supabase/migrations/0042_pricing_and_quotations.sql", "utf8"));
  const sql = readFileSync("supabase/migrations/0044_real_prices.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
  const { rows } = await db.query<{ name: string; prices: number[]; mins: number[] }>(
    `select p.name, array_agg(t.unit_price::int order by t.min_qty) prices, array_agg(t.min_qty order by t.min_qty) mins
     from public.pricing_products p join public.pricing_tiers t on t.product_id = p.id
     where p.is_active group by p.id order by p.sort_order`,
  );
  assert.deepEqual(rows, COLLAR_GROUPS.map((g) => ({ name: g.names.join(" / "), prices: g.prices, mins: [...TIER_MIN] })));
  const addons = await db.query<{ price: number }>("select price::int from public.pricing_addons where is_active order by sort_order");
  assert.deepEqual(
    addons.rows.map((r) => r.price),
    [LONG_SLEEVE, FABRICS["ดรายเทค"], LOGO_3D, LOGO_3D, WOVEN_COLLAR, WOVEN_CUFF, PANTS, SOCKS],
  );
  const size = await db.query("select 1 from public.pricing_size_surcharges where surcharge > 0");
  assert.equal(size.rows.length, 0);
});
