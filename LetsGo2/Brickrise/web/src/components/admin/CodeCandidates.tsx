"use client";
import { useRef, useState } from "react";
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
 * 시안 이미지를 저장해 톡톡으로 보내고, 고객이 맞다고 하면 '이 코드로 재검증'.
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
          ? <>결제 내용과 비슷한 <b>미사용 코드</b>예요. 시안 이미지를 저장해 톡톡으로 보내고, 고객이 맞다고 하면 재검증하세요.</>
          : <>결제 내용과 맞는 미사용 코드를 찾지 못했어요. 톡톡으로 고객에게 사진·옵션을 확인해 주세요.</>}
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
  const box = useRef<HTMLDivElement>(null);
  const save = () => {
    // 톡톡으로 보낼 큰 이미지 (숨겨 둔 600×450 캔버스)
    const cv = box.current?.querySelector<HTMLCanvasElement>(".cand-big canvas");
    if (!cv) return;
    // 흰 배경을 깔아 톡톡에서 잘 보이게 저장
    const out = document.createElement("canvas");
    out.width = cv.width; out.height = cv.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height); ctx.drawImage(cv, 0, 0);
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png"); a.download = `brickrise-${c.code}.png`;
    document.body.appendChild(a); a.click(); a.remove();
  };
  const tags = [
    c.sameOption && "옵션 같음", c.sameQty && "수량 같음", c.sameAmount && "금액 같음",
    c.distance !== null && c.distance <= 2 && (c.distance === 0 ? "입력 코드와 같음" : `입력 코드와 ${c.distance}글자 차이`),
  ].filter(Boolean) as string[];
  return (
    <div className="cand">
      <div ref={box} className="cand-view">
        {c.model ? <BrickCanvas model={c.model} flat={c.flat} rot={3} width={220} height={165} /> : <span className="small">시안 없음</span>}
        {c.model && <div className="cand-big" aria-hidden="true"><BrickCanvas model={c.model} flat={c.flat} rot={3} width={600} height={450} /></div>}
      </div>
      <div className="cand-body">
        <div className="mono" style={{ fontWeight: 700 }}>{c.code}</div>
        <div className="small">{c.option} · 블럭 {c.blockCount.toLocaleString()}개 (10개 × {c.blockQty}) · {c.payment}</div>
        <div className="small">발급 {c.issuedAt}</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", margin: "4px 0" }}>{tags.map((t) => <span key={t} className="badge ok">{t}</span>)}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="btn ghost sm" onClick={save} disabled={!c.model}>시안 이미지 저장</button>
          <Link className="btn ghost sm" href={`/admin/orders/${encodeURIComponent(c.code)}`} target="_blank">작업지시서</Link>
          <button type="button" className="btn sm" disabled={busy} onClick={onPick}>이 코드로 재검증</button>
        </div>
      </div>
    </div>
  );
}
