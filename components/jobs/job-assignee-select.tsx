"use client";
import { useTransition } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateJobAssignee } from "@/app/(admin)/jobs/actions";
import { toast } from "@/components/ui/use-toast";

const UNASSIGNED = "__none__";

type Member = { id: string; name: string | null; email: string };

export function JobAssigneeSelect({
  jobId,
  currentAssignee,
  members,
}: {
  jobId: string;
  currentAssignee: string | null;
  members: Member[];
}) {
  const [isPending, startTransition] = useTransition();

  function handleChange(v: string) {
    const next = v === UNASSIGNED ? null : v;
    startTransition(async () => {
      const result = await updateJobAssignee(jobId, next);
      if (result.ok) toast({ title: next ? "มอบหมายงานแล้ว" : "ยกเลิกมอบหมายแล้ว" });
      else toast({ title: "อัปเดตไม่สำเร็จ", description: result.error, variant: "destructive" });
    });
  }

  return (
    <Select value={currentAssignee ?? UNASSIGNED} onValueChange={handleChange} disabled={isPending}>
      <SelectTrigger className="w-[180px]">
        <SelectValue placeholder="ผู้รับผิดชอบ" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={UNASSIGNED}>👤 ยังไม่มอบหมาย</SelectItem>
        {members.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            {m.name?.trim() || m.email}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
