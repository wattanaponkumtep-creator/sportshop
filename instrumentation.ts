/** ตอนเซิร์ฟเวอร์เริ่ม เช็กคีย์ Claude หนึ่งครั้ง จะได้รู้จาก log โดยไม่ต้องรอลูกค้าทัก */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL_ENV !== "production") return;
  const { checkClaudeKey } = await import("./lib/ai/generate");
  console.log("[ai] claude key:", await checkClaudeKey());
}
