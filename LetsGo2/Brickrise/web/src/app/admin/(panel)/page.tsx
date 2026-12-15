import { Fragment } from "react";
import Link from "next/link";
import { VerifyForm } from "@/components/admin/VerifyForm";
import { ResolveButton } from "@/components/admin/ResolveButton";
import { AutoRefresh } from "@/components/admin/AutoRefresh";
import { CodeCandidates, type CandidateView } from "@/components/admin/CodeCandidates";
import { candidatesFor, isCodeProblem } from "@/server/candidates";
import { BRIDGE_STATE_KEY, getBridgeControl } from "@/server/bridge";
import { AutoProcessSwitch, type AppliedState } from "@/components/admin/AutoProcessSwitch";
import { cancelWarning } from "@/server/claims";
import { listDispatchWarnings, summarizeShipment } from "@/server/shipments";
import type { OrderClaim, OrderShipment, OrderVerification } from "@/server/db";
import { getStore, paymentTotal } from "@/server/db";
import { optionLabel } from "@/shared/options";
import { won } from "@/shared/pricing";

const fmt = (d: Date) => d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

/** 서울 기준 오늘 0시 */
function startOfTodayKst(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600_000);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3600_000);
}
const STALE_MIN = 30;
const kstDayKey = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 어제 대비 증감 표시. better: 늘어나는 게 좋은 값이면 "up", 줄어드는 게 좋은 값이면 "down" */
function Delta({ diff, better }: { diff: number | null; better: "up" | "down" }) {
  if (diff === null) return <span className="delta none">어제 기록 없음</span>;
  if (diff === 0) return <span className="delta zero">어제와 같음</span>;
  const good = better === "up" ? diff > 0 : diff < 0;
  return <span className={`delta ${good ? "good" : "bad"}`}>{diff > 0 ? "▲" : "▼"} {Math.abs(diff)} <small>어제 대비</small></span>;
}

/** 처리 대기 건수는 그때그때 바뀌는 값이라, 날짜별 마지막 값을 저장해 두고 어제 값과 비교한다 (최근 7일만 보관) */
const PENDING_DAILY_KEY = "admin-pending-daily";

function claimLabel(c: OrderClaim) {
  if (c.claimStatus === "CANCEL_REQUEST") return c.actionStatus === "failed" ? "취소 승인 실패" : "취소 요청";
  if (c.claimStatus === "RETURN_REQUEST") return c.actionStatus === "failed" ? "반품 거부 실패" : "반품 요청";
  if (c.claimStatus === "EXCHANGE_REQUEST") return "교환 요청";
  return c.claimStatus;
}

type BridgeState = { lastSeenAt?: string; lastOkAt?: string | null; lastError?: string | null; ordersSeen?: number; dryRun?: boolean | null; lock?: boolean | null };

const sourceBadge = (v: OrderVerification) => (v.source === "bridge" ? <span className="badge">자동</span> : <span className="badge">수동</span>);
type Ship = ReturnType<typeof summarizeShipment>;
/** 네이버 주문의 진행 상태 (취소가 발송보다 우선). 없으면 null */
type Progress = { ship: Ship; cancel: string | null };
function progressBadge({ ship, cancel }: Progress) {
  if (cancel) return <span className="badge bad" title={cancel}>{cancel.startsWith("취소·환불") ? "취소됨" : "취소 요청"}</span>;
  if (ship) return <span className="badge ok" title={`${ship.carrier} ${ship.tracking ?? ""}`}>{ship.label}</span>;
  return null;
}
function confirmBadge(v: OrderVerification, p: Progress) {
  const progress = progressBadge(p);
  if (progress) return progress;
  switch (v.confirmStatus) {
    case "confirmed": return <span className="badge ok">발주확인 완료</span>;
    case "pending": return <span className="badge wait">발주확인 대기</span>;
    case "failed": return <span className="badge bad">발주확인 실패</span>;
    case "not_needed": return <span className="badge">발주확인 안 함</span>;
    default: return v.passed ? <span className="badge wait">판매자센터에서 직접</span> : <span className="badge">-</span>;
  }
}

export default async function AdminHome() {
  const store = getStore();
  const now = new Date();
  const [codes, verifications, pending, claims, todayCount, bridge] = await Promise.all([
    store.listOrderCodes(50), store.listVerifications(50), store.listPending(50), store.listOpenClaims(50),
    store.countVerificationsSince(startOfTodayKst(now)), store.getState<BridgeState>(BRIDGE_STATE_KEY),
  ]);
  // 발송 정보: 최근 검증·발급 코드에 연결된 네이버 주문
  const verByOrderId = new Map(verifications.map((v) => [v.id, v]));
  const orderNos = [...new Set(verifications.map((v) => v.naverOrderNo).filter(Boolean))];
  const shipments = await store.listShipmentsForOrders(orderNos);
  const orderClaims = new Map(await Promise.all(orderNos.map(async (no) => [no, await store.listClaimsForOrder(no)] as const)));
  const progressOf = (orderNo: string): Progress => ({
    ship: orderNo ? summarizeShipment(shipments.filter((s: OrderShipment) => s.naverOrderNo === orderNo)) : null,
    cancel: orderNo ? cancelWarning(orderClaims.get(orderNo) ?? []) : null,
  });
  // 발송 기한 경고는 주문 연동 서버가 연결된 뒤에만 (송장 정보는 연동 서버가 가져오므로)
  const overdue = bridge ? await listDispatchWarnings(now) : [];
  const pendingCount = pending.length + claims.length + overdue.length;

  // 어제 대비: 오늘 검증 건수는 어제 0시~오늘 0시 건수와, 처리 대기는 어제 마지막으로 본 건수와 비교
  const todayStart = startOfTodayKst(now);
  const yesterdayStart = new Date(+todayStart - 86400_000);
  const yesterdayCount = (await store.countVerificationsSince(yesterdayStart)) - todayCount;
  const daily = (await store.getState<Record<string, number>>(PENDING_DAILY_KEY))?.value ?? {};
  const todayKey = kstDayKey(now), yesterdayKey = kstDayKey(yesterdayStart);
  if (daily[todayKey] !== pendingCount) {
    const keep = Object.keys(daily).sort().slice(-6);
    await store.setState(PENDING_DAILY_KEY, { ...Object.fromEntries(keep.map((k) => [k, daily[k]])), [todayKey]: pendingCount });
  }
  const pendingDiff = typeof daily[yesterdayKey] === "number" ? pendingCount - daily[yesterdayKey] : null;

  // 코드 문제로 대기 중인 주문: 비슷한 미사용 코드 후보와 그 시안
  const cands = await candidatesFor(pending);
  const draftIds = [...new Set([...cands.values()].flat().map((c) => c.draftId))];
  const drafts = new Map((await Promise.all(draftIds.map((id) => store.getDraft(id)))).filter((d) => d !== null).map((d) => [d!.id, d!]));
  const candView = (id: string): CandidateView[] => (cands.get(id) ?? []).map((c) => {
    const d = drafts.get(c.draftId);
    return {
      code: c.code, option: optionLabel(c.type, c.size), blockCount: c.blockCount, payment: won(c.paymentTotal),
      issuedAt: fmt(c.createdAt), sameOption: c.sameOption, sameAmount: c.sameAmount, distance: c.distance,
      model: d?.model ?? null, flat: (d?.type ?? c.type) === "flat",
    };
  });
  const last = bridge?.value.lastSeenAt ? new Date(bridge.value.lastSeenAt) : null;
  const minsAgo = last ? Math.floor((+now - +last) / 60000) : null;
  const syncBad = minsAgo === null || minsAgo > STALE_MIN || !!bridge?.value.lastError;
  // 자동 처리 스위치: 설정값과, 연동 서버가 마지막 조회에 실제로 적용한 상태
  const control = await getBridgeControl();
  const bv = bridge?.value;
  const applied: AppliedState = !bv || typeof bv.dryRun !== "boolean" ? "unknown" : bv.lock ? "locked" : bv.dryRun ? "off" : "on";
  return (
    <>
      <AutoRefresh />
      <div className="dash">
        <section className={`panel stat-card ${minsAgo === null ? "" : syncBad ? "bad" : "ok"}`}>
          <div className="label">주문 연동 서버 마지막 동기화</div>
          <b>{minsAgo === null ? "기록 없음" : minsAgo < 1 ? "방금" : `${minsAgo}분 전`}</b>
          <span className="small">
            {minsAgo === null ? "naver-bridge가 아직 연결되지 않았어요. 연결 전에는 수동 검증으로 처리해 주세요."
              : bridge?.value.lastError ? `오류: ${bridge.value.lastError}`
              : minsAgo > STALE_MIN ? `${STALE_MIN}분 넘게 신호가 없어요. 서버 상태를 확인하고, 그동안 판매자센터 주문을 수동으로 검증해 주세요.`
              : `정상 · ${last!.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}`}
          </span>
        </section>
        <section className={`panel stat-card ${pendingCount ? "bad" : "ok"}`}>
          <div className="label">처리 대기</div>
          <b>{pendingCount}건 <Delta diff={pendingDiff} better="down" /></b>
          <span className="small">{pendingCount ? "불일치·코드 없음·발주확인 실패·취소·반품 요청·발송 기한 임박. 아래 목록에서 처리해 주세요." : "처리할 주문이 없어요."}</span>
        </section>
        <section className="panel stat-card">
          <div className="label">오늘 검증한 주문</div>
          <b>{todayCount}건 <Delta diff={todayCount - yesterdayCount} better="up" /></b>
          <span className="small">판매자센터의 오늘 신규 주문 수와 같은지 비교해 주세요.</span>
        </section>
      </div>
      {overdue.length > 0 && (
        <section className="panel">
          <h2>발송 기한 임박·초과</h2>
          <p className="small" style={{ margin: 0 }}>스마트스토어 발송기한은 결제 후 <b>영업일 5일</b>(주말·공휴일 제외)이에요. 마감 하루 전 영업일까지 송장이 등록되지 않은 주문이에요. 늦어지면 판매자센터에서 발송 지연 처리를 하고 톡톡으로 안내해 주세요.</p>
          <div className="table-wrap">
            <table className="list">
              <thead><tr><th>검증</th><th>네이버 주문번호</th><th>코드</th><th>마감일</th><th>상태</th><th></th><th></th></tr></thead>
              <tbody>
                {overdue.map(({ v, d }) => {
                  return (
                    <tr key={v.id}>
                      <td>{fmt(v.createdAt)}</td>
                      <td className="mono">{v.naverOrderNo}</td>
                      <td className="mono">{v.code}</td>
                      <td>{d.dueDay.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short" })}</td>
                      <td><span className={d.late ? "badge bad" : "badge wait"}>{d.label}</span></td>
                      <td><Link href={`/admin/orders/${encodeURIComponent(v.code)}`}>작업지시서</Link></td>
                      <td><ResolveButton id={v.id} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {claims.length > 0 && (
        <section className="panel">
          <h2>취소·반품·교환 요청</h2>
          <p className="small" style={{ margin: 0 }}>발송 전 취소는 자동 승인, 발송 후 단순 변심 반품은 자동 거부돼요. 여기에는 관리자 판단이 필요하거나 자동 처리가 실패한 건만 올라와요.</p>
          <div className="table-wrap">
            <table className="list">
              <thead><tr><th>시각</th><th>네이버 주문번호</th><th>상품주문번호</th><th>요청</th><th>사유</th><th>안내</th><th></th></tr></thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.id}>
                    <td>{fmt(c.createdAt)}</td>
                    <td className="mono">{c.naverOrderNo}</td>
                    <td className="mono">{c.productOrderId}</td>
                    <td><span className="badge bad">{claimLabel(c)}</span></td>
                    <td className="mono small">{c.reason ?? "-"}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 260 }} className="small">{c.actionStatus === "failed" ? `자동 처리 실패: ${c.actionError ?? ""} 판매자센터에서 직접 처리해 주세요.` : c.detail}</td>
                    <td><ResolveButton id={c.id} kind="claim" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {pending.length > 0 && (
        <section className="panel">
          <h2>처리 대기</h2>
          <div className="table-wrap">
            <table className="list">
              <thead><tr><th>시각</th><th>출처</th><th>네이버 주문번호</th><th>코드</th><th>문제</th><th>안내</th><th></th></tr></thead>
              <tbody>
                {pending.map((v) => {
                  const bad = v.checks.find((c) => !c.ok);
                  const title = v.confirmStatus === "failed" ? "발주확인 실패" : bad?.title ?? "불일치";
                  const msg = v.confirmStatus === "failed" ? `${v.confirmError ?? ""} 판매자센터에서 직접 발주확인해 주세요.` : bad?.message ?? "";
                  return (
                    <Fragment key={v.id}>
                      <tr>
                        <td>{fmt(v.createdAt)}</td>
                        <td>{sourceBadge(v)}</td>
                        <td className="mono">{v.naverOrderNo || "-"}</td>
                        <td className="mono">{v.code || "-"}</td>
                        <td><span className="badge bad">{title}</span></td>
                        <td style={{ whiteSpace: "normal", minWidth: 260 }} className="small">{msg}</td>
                        <td><ResolveButton id={v.id} /></td>
                      </tr>
                      {isCodeProblem(v) && (
                        <tr>
                          <td colSpan={7} style={{ whiteSpace: "normal", paddingTop: 0 }}>
                            <CodeCandidates verificationId={v.id} auto={v.source === "bridge"} candidates={candView(v.id)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <div className="grid2 grid-verify">
        <section className="panel">
          <h2>주문 검증</h2>
          <p className="small" style={{ margin: 0 }}>판매자센터의 주문 정보를 입력하면 코드·옵션·금액을 차례로 대조합니다. 모두 맞으면 코드가 사용 처리됩니다.</p>
          <VerifyForm />
        </section>
        <section className="panel">
          <h2>최근 검증</h2>
          {verifications.length === 0 ? <p className="small">아직 없어요.</p> : (
            <div className="table-wrap">
              <table className="list">
                <thead><tr><th>시각</th><th>출처</th><th>네이버 주문번호</th><th>코드</th><th>결과</th><th>발주확인</th><th></th></tr></thead>
                <tbody>
                  {verifications.map((v) => {
                    const bad = v.checks.find((c) => !c.ok);
                    return (
                      <tr key={v.id}>
                        <td>{fmt(v.createdAt)}</td>
                        <td>{sourceBadge(v)}</td>
                        <td className="mono">{v.naverOrderNo || "-"}</td>
                        <td className="mono">{v.code || "-"}</td>
                        <td>{v.passed ? <span className="badge ok">통과</span> : <span className="badge bad">{bad?.title ?? "불일치"}</span>}</td>
                        <td>{confirmBadge(v, progressOf(v.naverOrderNo))}</td>
                        <td>{v.passed && <Link href={`/admin/orders/${encodeURIComponent(v.code)}`}>보기</Link>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <section className="panel">
        <h2>발급된 주문 코드</h2>
        {codes.length === 0 ? <p className="small">아직 없어요.</p> : (
          <div className="table-wrap">
            <table className="list">
              <thead><tr><th>발급</th><th>코드</th><th>옵션</th><th className="num">블럭 수</th><th className="num">결제 금액</th><th>상태</th><th></th></tr></thead>
              <tbody>
                {codes.map((c) => (
                  <tr key={c.code}>
                    <td>{fmt(c.createdAt)}</td>
                    <td className="mono">{c.code}</td>
                    <td>{optionLabel(c.type, c.size)}</td>
                    <td className="num">{c.blockCount.toLocaleString()}</td>
                    <td className="num">{won(paymentTotal(c))}</td>
                    <td>{c.usedAt ? (progressBadge(progressOf(verByOrderId.get(c.orderId ?? "")?.naverOrderNo ?? "")) ?? <span className="badge ok">주문 확인</span>)
                      : c.expiresAt <= now ? <span className="badge">만료</span> : <span className="badge wait">결제 대기</span>}</td>
                    <td><Link href={`/admin/orders/${encodeURIComponent(c.code)}`}>보기</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <AutoProcessSwitch autoProcess={control.autoProcess} changedAt={control.changedAt} applied={applied} appliedAt={bv?.lastSeenAt ?? null} />
    </>
  );
}
