"use client";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";

type Row = Record<string, string | number>;

export function JobsExportButton({ rows, filename = "jobs" }: { rows: Row[]; filename?: string }) {
  function handleExport() {
    if (!rows.length) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "งาน");
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `${filename}-${today}.xlsx`);
  }

  return (
    <Button type="button" variant="outline" onClick={handleExport} disabled={rows.length === 0}>
      <Download className="h-4 w-4" /> ส่งออก Excel
    </Button>
  );
}
