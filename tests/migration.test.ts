import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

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
