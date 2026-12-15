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
            스위치 설정 {fmt(changedAt)} · 연동 서버 실제 적용 {appliedLabel} ({fmt(appliedAt)} 기준)
            {waiting && <b> · 적용 대기 중 (최대 1분)</b>}
          </div>
        </div>
        <button type="button" className={autoProcess ? "btn danger" : "btn"} style={{ width: "auto" }} disabled={busy} onClick={toggle}>
          {autoProcess ? "긴급 정지 (자동 처리 끄기)" : "자동 처리 켜기"}
        </button>
      </div>
      <div className="switch-help">
        <p><b>이 스위치는 무엇인가요?</b> 주문 연동 서버는 1분마다 네이버 스마트스토어의 새 주문·취소·반품·발송을 확인합니다.
          이 스위치는 연동 서버가 확인한 결과에 따라 <b>네이버에 실제로 처리 요청을 보낼지</b> 정합니다.</p>
        <ul>
          <li><b>켜짐 (평소 운영):</b> 검증을 통과한 주문을 자동으로 <b>발주확인</b>합니다(고객 화면 &lsquo;상품준비중&rsquo;).
            택배 발송 전 <b>취소 요청은 자동 승인</b>(전액 환불), 발송 후 <b>단순 변심 반품은 자동 거부</b>합니다.</li>
          <li><b>꺼짐 (긴급 정지·테스트):</b> 주문 조회, 자동 검증, 발송 정보 기록은 그대로 하지만 <b>네이버에는 아무것도 보내지 않습니다</b>.
            검증을 통과한 주문은 &lsquo;발주확인 대기&rsquo;로 쌓이고, 다시 켜면 최근 7일 안의 대기 주문이 바로 발주확인됩니다.
            꺼져 있는 동안 들어온 취소·반품 요청은 아래 &lsquo;취소·반품·교환 요청&rsquo; 목록에 올라오니 <b>판매자센터에서 직접 처리</b>해 주세요.</li>
        </ul>
        <p><b>언제 끄나요?</b> 검증 결과가 이상할 때(맞는 주문이 실패하거나 틀린 주문이 통과), 네이버 오류가 반복될 때,
          테스트 결제를 할 때. <b>판단이 어려우면 먼저 끄고</b> 담당자에게 알려 주세요. 끈다고 주문이 사라지거나 취소되지는 않습니다.</p>
        <p><b>적용 시점:</b> 누른 뒤 <b>최대 1분</b>, 연동 서버의 다음 조회부터 적용됩니다. 위 &lsquo;연동 서버 실제 적용&rsquo;이 바뀌면 적용된 것입니다.
          &lsquo;서버 잠금&rsquo;은 연동 서버 설정(.env DRY_RUN=1)으로 막아 둔 상태라 이 스위치와 관계없이 항상 꺼짐으로 동작합니다(설치·점검용).</p>
      </div>
    </section>
  );
}
