"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** 처리 대기 → 처리 완료 (톡톡 안내나 판매자센터 수동 발주확인을 마친 뒤) */
export function ResolveButton({ id, kind = "verification" }: { id: string; kind?: "verification" | "claim" }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <button type="button" className="btn ghost sm" disabled={busy} onClick={async () => {
      if (!window.confirm("고객 안내나 판매자센터 처리를 마쳤나요? 처리 완료로 표시합니다.")) return;
      setBusy(true);
      const r = await fetch(`/api/admin/${kind === "claim" ? "claims" : "verifications"}/${id}/resolve`, { method: "POST" });
      setBusy(false);
      if (!r.ok) window.alert((await r.json().catch(() => ({}))).error || "처리하지 못했어요.");
      router.refresh();
    }}>처리 완료</button>
  );
}
