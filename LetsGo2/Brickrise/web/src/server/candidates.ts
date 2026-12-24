import "server-only";
import { getStore, paymentTotal, type OrderCode, type OrderVerification } from "./db";
import { normalizeCode } from "@/shared/orderCode";
import { itemLabel } from "@/shared/options";
import { verifyOrder } from "./orderCodes";

const CODE_DAYS = 7;

/** 코드 오타 후보: 결제 전 7일 안에 발급되고 아직 쓰이지 않은 코드 중 결제 내용·입력 코드와 비슷한 것 */
export type CodeCandidate = {
  code: string; draftId: string; type: OrderCode["type"]; size: OrderCode["size"]; tier: OrderCode["tier"]; label: string;
  blockCount: number; paymentTotal: number; createdAt: Date;
  sameOption: boolean; sameAmount: boolean; distance: number | null; score: number;
};

/** 코드 오타로 처리 대기에 오른 검증인지 (해석 실패·옵션 불일치 등은 제외) */
export function isCodeProblem(v: OrderVerification) {
  return !v.passed && !v.resolvedAt && v.checks.some((c) => c.key === "code" && !c.ok);
}

/** 'BR-' 뒤의 글자만 비교한 편집 거리 (한두 글자 오타 찾기) */
export function codeDistance(a: string, b: string) {
  const s = normalizeCode(a).replace(/^BR/, "").replace(/-/g, ""), t = normalizeCode(b).replace(/^BR/, "").replace(/-/g, "");
  if (!s || !t) return null;
  const d = Array.from({ length: s.length + 1 }, (_, i) => [i, ...Array(t.length).fill(0)]);
  for (let j = 1; j <= t.length; j++) d[0][j] = j;
  for (let i = 1; i <= s.length; i++)
    for (let j = 1; j <= t.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
  return d[s.length][t.length];
}

export function rankCandidates(v: OrderVerification, codes: OrderCode[], limit = 3): CodeCandidate[] {
  const out: CodeCandidate[] = [];
  for (const c of codes) {
    if (c.usedAt || c.createdAt > v.createdAt || c.expiresAt <= v.createdAt || +v.createdAt - +c.createdAt > CODE_DAYS * 86400_000) continue;
    const sameOption = c.tier || v.paidTier ? c.tier === v.paidTier : c.type === v.paidType && c.size === v.paidSize;
    const sameAmount = paymentTotal(c) === v.paidAmount;
    const distance = codeDistance(v.code, c.code);
    const near = distance !== null && distance <= 2;
    // 결제 내용이 모두 같거나, 입력 코드와 한두 글자만 다를 때만 후보로 본다
    if (!(near || (sameOption && sameAmount))) continue;
    const score = (sameOption ? 3 : 0) + (sameAmount ? 2 : 0) + (near ? (3 - distance!) * 2 : 0);
    out.push({ code: c.code, draftId: c.draftId, type: c.type, size: c.size, tier: c.tier, label: itemLabel(c), blockCount: c.blockCount,
      paymentTotal: paymentTotal(c), createdAt: c.createdAt, sameOption, sameAmount, distance, score });
  }
  // 점수가 같으면 결제 시각에 가까운(늦게 발급된) 코드 먼저
  return out.sort((a, b) => b.score - a.score || +b.createdAt - +a.createdAt).slice(0, limit);
}

/** 처리 대기 여러 건의 후보를 한 번에 (발급 코드 조회 1회) */
export async function candidatesFor(list: OrderVerification[]) {
  const targets = list.filter(isCodeProblem);
  const result = new Map<string, CodeCandidate[]>();
  if (!targets.length) return result;
  const from = new Date(Math.min(...targets.map((v) => +v.createdAt)) - CODE_DAYS * 86400_000);
  const to = new Date(Math.max(...targets.map((v) => +v.createdAt)));
  const codes = await getStore().listUnusedCodes(from, to, 1000);
  for (const v of targets) result.set(v.id, rankCandidates(v, codes));
  return result;
}

export class ReverifyError extends Error {}

/**
 * 처리 대기 건을 바른 코드로 다시 검증. 결제 내용(네이버 주문번호·옵션·금액)은 그대로 쓰고 코드만 바꾼다.
 * 통과하면 원래 건은 닫히고, 연동 서버 주문이면 연동 서버가 다음 조회 때 자동으로 발주확인한다.
 */
export async function reverifyWithCode(id: string, code: string) {
  const store = getStore();
  const v = await store.getVerification(id);
  if (!v) throw new ReverifyError("검증 기록을 찾지 못했어요.");
  if (v.passed || v.resolvedAt) throw new ReverifyError("이미 처리된 항목이에요.");
  if (!isCodeProblem(v)) throw new ReverifyError("코드 문제로 대기 중인 항목만 다시 검증할 수 있어요.");
  const next = await verifyOrder(
    { code, naverOrderNo: v.naverOrderNo, tier: v.paidTier, type: v.paidType, size: v.paidSize, qty: v.paidQty, amount: v.paidAmount },
    { source: v.source, naverProductOrderIds: v.naverProductOrderIds },
  );
  // 통과: 원래 건을 닫는다. 실패: 기록은 남기되 처리 대기에는 원래 건 하나만 보이게 새 건을 닫는다
  await store.resolveVerification(next.passed ? v.id : next.id, new Date());
  return next;
}
