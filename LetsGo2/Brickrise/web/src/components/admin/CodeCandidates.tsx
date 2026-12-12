"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrickCanvas } from "@/components/BrickCanvas";
import type { BrickModel } from "@/shared/model";

export type CandidateView = {
  code: string; option: string; blockCount: number; blockQty: number; payment: string; issuedAt: string;
  sameOption: boolean; sameQty: boolean; sameAmount: boolean; distance: number | null;
  model: BrickModel | null; flat: boolean;
};

/**
 * 처리 대기(코드 문제) 아래에 붙는 후보 코드 목록.
 * 시안은 관리자만 본다. 후보가 다른 고객의 것일 수 있으므로 시안 이미지는 고객에게 보내지 않는다(초상권·개인정보).
 * 톡톡으로 고객에게 사진 내용·시안을 만든 시각·옵션을 물어 관리자 화면의 시안과 비교한 뒤 '이 코드로 재검증'.
 */
export function CodeCandidates({ verificationId, auto, candidates }: { verificationId: string; auto: boolean; candidates: CandidateView[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");

  async function reverify(code: string) {
    if (!window.confirm(`${code} 코드로 이 주문을 다시 검증할까요?\n결제 내용(옵션·수량·금액)은 그대로 두고 코드만 바꿔 검증합니다.`)) return;
    setBusy(true);
    const r = await fetch(`/api/admin/verifications/${verificationId}/reverify`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }),
    });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { window.alert(d.error || "다시 검증하지 못했어요."); return; }
    if (d.passed) {
      window.alert(auto
        ? "검증 통과. 주문 연동 서버가 1분 안에 자동으로 발주확인해요. 고객 화면은 '상품준비중'으로 바뀝니다."
        : "검증 통과. 판매자센터에서 이 주문을 직접 발주확인해 주세요.");
    } else {
      const bad = (d.checks as { ok: boolean; title: string; message: string }[] | undefined)?.find((c) => !c.ok);
      window.alert(`이 코드로도 맞지 않아요: ${bad ? `${bad.title}. ${bad.message}` : "불일치"}`);
    }
    router.refresh();
  }

  return (
    <div className="cands">
      <div className="small" style={{ marginBottom: 8 }}>
        {candidates.length
          ? <>결제 내용과 비슷한 <b>미사용 코드</b>예요. 톡톡으로 고객에게 <b>어떤 사진으로 만들었는지, 언제쯤 만들었는지</b> 물어 아래 시안과 비교한 뒤 재검증하세요.</>
          : <>결제 내용과 맞는 미사용 코드를 찾지 못했어요. 톡톡으로 고객에게 사진 내용·만든 시각·옵션을 물어 확인해 주세요.</>}
        <br /><b>시안 이미지는 고객에게 보내지 마세요.</b> 후보가 다른 고객의 시안일 수 있어요.
      </div>
      {candidates.length > 0 && (
        <div className="cand-list">
          {candidates.map((c) => <Candidate key={c.code} c={c} busy={busy} onPick={() => reverify(c.code)} />)}
        </div>
      )}
      <form className="cand-typed" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) reverify(typed.trim()); }}>
        <input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="고객이 알려 준 코드 BR-2D10-XXXX" aria-label="고객이 알려 준 코드" />
        <button className="btn ghost sm" disabled={busy || !typed.trim()}>이 코드로 재검증</button>
      </form>
    </div>
  );
}

function Candidate({ c, busy, onPick }: { c: CandidateView; busy: boolean; onPick: () => void }) {
  const tags = [
    c.sameOption && "옵션 같음", c.sameQty && "수량 같음", c.sameAmount && "금액 같음",
    c.distance !== null && c.distance <= 2 && (c.distance === 0 ? "입력 코드와 같음" : `입력 코드와 ${c.distance}글자 차이`),
  ].filter(Boolean) as string[];
  return (
    <div className="cand">
      <div className="cand-view">{c.model ? <BrickCanvas model={c.model} flat={c.flat} rot={3} width={220} height={165} /> : <span className="small">시안 없음</span>}</div>
      <div className="cand-body">
        <div className="mono" style={{ fontWeight: 700 }}>{c.code}</div>
        <div className="small">{c.option} · 블럭 {c.blockCount.toLocaleString()}개 (10개 × {c.blockQty}) · {c.payment}</div>
        <div className="small">발급 {c.issuedAt}</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", margin: "4px 0" }}>{tags.map((t) => <span key={t} className="badge ok">{t}</span>)}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Link className="btn ghost sm" href={`/admin/orders/${encodeURIComponent(c.code)}`} target="_blank">작업지시서</Link>
          <button type="button" className="btn sm" disabled={busy} onClick={onPick}>이 코드로 재검증</button>
        </div>
      </div>
    </div>
  );
}
