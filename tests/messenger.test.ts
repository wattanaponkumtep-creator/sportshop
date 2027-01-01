import { test } from "node:test";
import assert from "node:assert/strict";
import { isFacebookImage, PAGE_ID, planPageEvent, PROBE_WORD, shopEvents, type PageEvent } from "../lib/chatbot/messenger-events";

const ev = (message: PageEvent["message"]): PageEvent => ({ sender: { id: "u1" }, recipient: { id: "r1" }, message: { mid: "m1", ...message } });

test("ช่วงลอง: ตอบเฉพาะคำทดสอบ ไม่ยุ่งกับลูกค้าจริงหรือข้อความที่ร้านตอบ", () => {
  assert.deepEqual(planPageEvent(ev({ text: ` ${PROBE_WORD} ` }), false, "9"), { do: "probe", psid: "u1" });
  for (const m of [{ text: "สั่งเสื้อ 20 ตัว" }, { text: PROBE_WORD, is_echo: true }, { attachments: [{ type: "image" }] }]) {
    assert.equal(planPageEvent(ev(m), false, "9").do, "ignore");
  }
});

test("เปิดจริง: แยกลูกค้า ร้านตอบเอง บอทตอบเอง รูป และสติกเกอร์", () => {
  const plan = (m: PageEvent["message"]) => planPageEvent(ev(m), true, "9");
  assert.equal(plan({ text: "x", is_echo: true, app_id: 9 }).do, "ignore");
  assert.deepEqual(plan({ text: "x", is_echo: true, app_id: 8 }), { do: "owner", psid: "r1", mid: "m1", text: "x" });
  const url = "https://scontent.xx.fbcdn.net/a.jpg";
  assert.deepEqual(plan({ attachments: [{ type: "image", payload: { url } }, { type: "image", payload: { url } }] }),
    { do: "customer", psid: "u1", mid: "m1", text: "", kind: "image", imageUrls: [url, url] });
  const s = plan({ attachments: [{ type: "image", payload: { url, sticker_id: 1 } }] });
  assert.ok(s.do === "customer" && s.kind === "sticker" && !s.imageUrls.length);
  assert.equal(planPageEvent({ sender: { id: "u1" } }, true, "9").do, "ignore");
});

test("รับเฉพาะเพจ PUA SPORT แม้แอปผูกเพจอื่นไว้", () => {
  const e = ev({ text: PROBE_WORD });
  assert.deepEqual(shopEvents([{ id: "102117695063807", messaging: [e] }, { messaging: [e] }]), []);
  assert.deepEqual(shopEvents([{ id: PAGE_ID, messaging: [e] }]), [e]); assert.deepEqual(shopEvents(), []);
});

test("โหลดรูปจาก Facebook เท่านั้น", () => {
  assert.ok(isFacebookImage("https://scontent.xx.fbcdn.net/a.jpg")); assert.ok(isFacebookImage("https://cdn.fbsbx.com/a"));
  for (const u of ["http://a.fbcdn.net/x", "https://evilfbcdn.net/x", "https://fbcdn.net.evil.com/x", "https://169.254.169.254/", "x"]) assert.ok(!isFacebookImage(u));
});
