import "server-only";
import { getReportData } from "@/lib/reports/queries";
import { getCashPosition } from "@/lib/reports/cash-position";
import { getPricingConfig } from "@/lib/pricing/data";
import { JOB_STATUS_LABEL } from "@/lib/constants";
import type { JobStatus } from "@/lib/types/database";

const baht = (n: number) => "฿" + Math.round(Number(n) || 0).toLocaleString("en-US");

function nowBangkok(): string {
  return new Date().toLocaleString("th-TH", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  });
}

/**
 * สร้าง "สรุปข้อมูลร้านล่าสุด" แบบย่อ ส่งให้ AI เป็น context
 * ดึงสดจาก DB ทุกครั้งที่ถาม — ตัวเลขจึงเป็นปัจจุบันเสมอ
 */
export async function buildShopSnapshot(): Promise<string> {
  const [report, cash, pricing] = await Promise.all([
    getReportData(),
    getCashPosition(),
    getPricingConfig({ activeOnly: true }).catch(() => null),
  ]);

  const L: string[] = [];
  L.push(`=== ข้อมูลร้าน PUA SPORT (อัปเดต ${nowBangkok()}) ===`);

  // ---------- เงินสด ----------
  L.push("", "【เงินสด / สภาพคล่อง】");
  if (cash.liveBalance != null) {
    L.push(`- เงินในบัญชีตอนนี้ (ประมาณ): ${baht(cash.liveBalance)}`);
  } else {
    L.push(`- เงินสดในระบบ (รับ−จ่ายที่บันทึก): ${baht(cash.cashOnHand)} (ยังไม่ได้ตั้งยอดบัญชีจริง)`);
  }
  L.push(`- ต้องสำรองจ่ายโรงงาน (งานกำลังผลิต ยังไม่จ่าย): ${baht(cash.factoryPayable)} (${cash.factoryPayableCount} งาน)`);
  L.push(`- ลูกค้ายังค้างจ่ายรวม (คาดว่าจะเก็บได้): ${baht(cash.outstandingReceivable)}`);
  L.push(`- กำไรที่ถอนออกมาใช้ได้ตอนนี้: ${baht(cash.withdrawableNow)} (กำไรจบวงจร ${baht(cash.realizedProfit)} จาก ${cash.realizedCount} งาน)`);
  L.push(`- กำไรที่ยังจมเป็นทุนหมุน: ${baht(cash.tiedUpAsCapital)}`);

  // ---------- ยอดขาย ----------
  const tm = report.thisMonth;
  const lm = report.lastMonth;
  L.push("", "【ยอดขาย / กำไร】");
  L.push(`- เดือนนี้ (${tm.label}): รายได้ ${baht(tm.revenue)}, กำไร ${baht(tm.profit)}, งานปิด ${tm.closedCount}, งานใหม่ ${tm.newCount}, เงินสดเข้า ${baht(tm.cashIn)}`);
  L.push(`- เดือนก่อน (${lm.label}): รายได้ ${baht(lm.revenue)}, กำไร ${baht(lm.profit)}, งานปิด ${lm.closedCount}`);
  L.push(`- ตั้งแต่ต้นปี: รายได้ ${baht(report.ytd.revenue)}, กำไร ${baht(report.ytd.profit)}, งานปิด ${report.ytd.closedCount}`);
  L.push(`- มัดจำที่รับเดือนนี้: ${baht(report.depositsThisMonth)}`);

  // ---------- งานในระบบ ----------
  L.push("", "【งานในระบบ】");
  L.push(`- งานที่กำลังทำ (ยังไม่ปิด): ${report.operations.activeJobs} งาน · เลยกำหนดส่งแล้ว: ${report.overdueCount} งาน`);
  const active = (Object.entries(report.statusDistribution) as [JobStatus, number][])
    .filter(([s, n]) => n > 0 && s !== "completed" && s !== "cancelled")
    .map(([s, n]) => `${JOB_STATUS_LABEL[s]} ${n}`);
  if (active.length) L.push(`- แยกตามสถานะ: ${active.join(" · ")}`);
  L.push(`- อัตราปิดงานสำเร็จ (ปีนี้): ${report.operations.completionRate.toFixed(0)}% · เฉลี่ยผลิต ${report.operations.avgProductionDays.toFixed(0)} วัน · ยกเลิกปีนี้ ${report.operations.cancelledYtd} งาน`);

  // ---------- ลูกค้า ----------
  L.push("", "【ลูกค้า】");
  if (report.topCustomers.length) {
    L.push("- ลูกค้ายอดซื้อสูงสุด: " + report.topCustomers.map((c) => `${c.name} ${baht(c.revenue)} (${c.count} งาน)`).join(", "));
  }
  if (report.outstanding.customers.length) {
    L.push("- ลูกค้าค้างจ่ายมากสุด: " + report.outstanding.customers.map((c) => `${c.name} ${baht(c.amount)} (ค้าง ${c.oldestDays} วัน)`).join(", "));
  } else {
    L.push("- ไม่มีลูกค้าค้างจ่าย");
  }

  // ---------- โรงงาน ----------
  if (report.topFactories.length) {
    L.push("", "【โรงงาน】");
    L.push("- ใช้บ่อย: " + report.topFactories.map((f) => `${f.name} (${f.jobs} งาน, มาร์จิ้น ${f.margin.toFixed(0)}%)`).join(", "));
  }

  // ---------- ชุดราคาขาย ----------
  if (pricing && pricing.products.length) {
    L.push("", "【ชุดราคาขาย (ตั้งไว้ในระบบ)】");
    for (const p of pricing.products) {
      const tiers = (p.tiers ?? [])
        .slice()
        .sort((a, b) => a.min_qty - b.min_qty)
        .map((t) => {
          const range = t.max_qty ? `${t.min_qty}-${t.max_qty}` : `${t.min_qty}+`;
          return `${range} ตัว=${baht(t.unit_price)}`;
        });
      if (tiers.length) L.push(`- ${p.name}: ${tiers.join(", ")} (ต่อตัว)`);
    }
    if (pricing.sizes.length) {
      L.push("- ไซส์ใหญ่บวกเพิ่ม: " + pricing.sizes.map((s) => `${s.size}+${baht(s.surcharge)}`).join(", "));
    }
    if (pricing.addons.length) {
      L.push("- ออปชันเสริม: " + pricing.addons.map((a) => `${a.name}+${baht(a.price)}`).join(", "));
    }
  }

  return L.join("\n");
}
