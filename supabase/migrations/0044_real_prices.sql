-- =========================================================================
-- ราคาจริงของร้าน (ตามตารางราคา 1 ม.ค. 2570) แทนราคาตัวอย่างจาก 0042
--   • ไม่ลบของเดิม: ปิดการใช้ประเภท/ออปชันตัวอย่าง และตั้งค่าไซส์ใหญ่เป็น 0
--   • ต้องตรงกับ lib/chatbot/catalog.ts (มีเทสต์เทียบให้ใน tests/migration.test.ts)
--   • รันซ้ำได้: ถ้ามีราคาจริงแล้วจะไม่ทำอะไร
-- =========================================================================
do $$
declare
  g record;
  pid uuid;
begin
  if exists (select 1 from public.pricing_products where name like 'คอกลม / %') then
    return;
  end if;

  update public.pricing_products set is_active = false where is_active;
  update public.pricing_addons set is_active = false where is_active;
  update public.pricing_size_surcharges set surcharge = 0 where surcharge <> 0; -- ราคาเท่ากันทุกไซส์

  for g in
    select * from (values
      (101, 'คอกลม / คอกลมไขว้ / คอวีปกติ / คอวีคางหมู / คอวีไขว้', 180, 175, 170, 165),
      (102, 'คอวี 5 เหลี่ยม', 200, 190, 185, 180),
      (103, 'คอวาย / คอคางหมูปิดสาบหน้า / คอวี 5 เหลี่ยมปิดสาบหน้า', 220, 210, 205, 200),
      (104, 'คอ Adidas / คอไนกี้ / คออาเซนอล', 230, 220, 215, 210),
      (105, 'คอจีน / คอปก / คอปกวินเทจ / คอวีปกไขว้ / คอวีปกปิดสาบหน้า / คอวีปกชน / คอวายปก', 250, 240, 230, 220)
    ) as v(ord, name, p5, p20, p50, p100)
  loop
    insert into public.pricing_products (name, sort_order) values (g.name, g.ord) returning id into pid;
    insert into public.pricing_tiers (product_id, min_qty, max_qty, unit_price, sort_order) values
      (pid, 5, 19, g.p5, 1), (pid, 20, 49, g.p20, 2), (pid, 50, 99, g.p50, 3), (pid, 100, null, g.p100, 4);
  end loop;

  insert into public.pricing_addons (name, price, sort_order) values
    ('แขนยาว', 50, 101),
    ('เนื้อผ้าพิเศษ (ดรายเทค ลูกกอล์ฟ ฉลุ วินเทจ แจ็คการ์ด)', 20, 102),
    ('โลโก้ 3D จุดที่ 1', 45, 103),
    ('โลโก้ 3D จุดที่ 2', 45, 104),
    ('ปกทอ', 40, 105),
    ('ปลายแขนทอ', 20, 106),
    ('กางเกง (ครบทุกตัว)', 130, 107),
    ('ถุงเท้า (ครบทุกตัว)', 80, 108);
end $$;
