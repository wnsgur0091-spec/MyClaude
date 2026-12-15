"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export type AppliedState = "on" | "off" | "locked" | "unknown";

/**
 * 주문 연동 서버 '자동 처리' 스위치 (긴급 정지 버튼).
 * 켜짐이면 연동 서버가 네이버에 발주확인·취소 승인·반품 거부를 보내고, 꺼짐이면 조회·검증만 한다.
 */
export function AutoProcessSwitch({ autoProcess, changedAt, applied, appliedAt }: {
  autoProcess: boolean; changedAt: string | null; applied: AppliedState; appliedAt: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    const next = !autoProcess;
    const msg = next
      ? "자동 처리를 켤까요?\n\n1분 안에 연동 서버가 검증 통과 주문을 네이버에 발주확인하고, 발송 전 취소 요청은 자동 승인, 단순 변심 반품은 자동 거부합니다.\n꺼져 있던 동안 쌓인 '발주확인 대기' 주문(최근 7일)도 바로 발주확인됩니다."
      : "자동 처리를 끌까요? (긴급 정지)\n\n1분 안에 연동 서버가 네이버에 보내는 동작을 모두 멈춥니다. 주문 조회와 검증은 계속됩니다.\n꺼져 있는 동안 들어온 취소·반품 요청은 판매자센터에서 직접 처리해야 합니다.";
    if (!window.confirm(msg)) return;
    setBusy(true);
    const r = await fetch("/api/admin/bridge-control", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ autoProcess: next }),
    });
    setBusy(false);
    if (!r.ok) window.alert((await r.json().catch(() => ({}))).error || "바꾸지 못했어요.");
    router.refresh();
  }

  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-");
  const appliedLabel = {
    on: <span className="badge ok">켜짐</span>,
    off: <span className="badge wait">꺼짐</span>,
    locked: <span className="badge bad">서버 잠금 (.env DRY_RUN=1)</span>,
    unknown: <span className="badge">연동 서버 연결 전</span>,
  }[applied];
  const waiting = (applied === "on" || applied === "off") && (applied === "on") !== autoProcess;

  return (
    <section className={`panel switch-panel ${autoProcess ? "on" : "off"}`}>
      <div className="switch-head">
        <div>
          <h2 style={{ margin: 0 }}>자동 처리 {autoProcess ? "켜짐" : "꺼짐"}</h2>
          <div className="small">
            스위치 설정 {changedAt ? fmt(changedAt) : "기본값"} · 연동 서버 실제 적용 {appliedLabel} ({fmt(appliedAt)} 기준)
            {waiting && <b> · 적용 대기 중 (최대 1분)</b>}
          </div>
        </div>
        <button type="button" className={autoProcess ? "btn danger" : "btn"} style={{ width: "auto" }} disabled={busy} onClick={toggle}>
          {autoProcess ? "긴급 정지 (자동 처리 끄기)" : "자동 처리 켜기"}
        </button>
      </div>
      <ul className="switch-help">
        <li><b>켜짐</b> 검증 통과 주문 자동 발주확인 · 발송 전 취소 자동 승인 · 단순 변심 반품 자동 거부</li>
        <li><b>꺼짐</b> 조회·검증만 하고 네이버에는 안 보냄. 통과 주문은 &lsquo;발주확인 대기&rsquo;로 쌓였다가 켜면 처리, 취소·반품은 판매자센터에서 직접</li>
        <li><b>언제 끄나</b> 검증 결과가 이상하거나 오류가 반복될 때, 테스트할 때. 애매하면 먼저 끄고 담당자에게 공유</li>
        <li><b>적용</b> 최대 1분 뒤 (&lsquo;실제 적용&rsquo;이 바뀌면 완료) · 서버 잠금이면 스위치와 관계없이 꺼짐</li>
      </ul>
    </section>
  );
}
