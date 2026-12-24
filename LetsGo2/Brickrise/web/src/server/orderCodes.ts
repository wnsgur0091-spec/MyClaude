import "server-only";
import { CODE_VALID_DAYS, EXAMPLE_CODE, formatCode, formatTierCode, normalizeCode, parseCode } from "@/shared/orderCode";
import { itemLabel, type ShapeType, type SizeCm } from "@/shared/options";
import { calcPrice, calcTierPrice, MAX_BLOCKS, won } from "@/shared/pricing";
import { TIER_INFO, type Tier } from "@/shared/tiers";
import { getStore, paymentTotal, type CheckResult, type OrderCode, type OrderVerification, type VerificationSource } from "./db";
import { newId, randomCodeChars } from "./ids";

/** 시안에 대한 주문 코드 발급. 같은 시안에 아직 유효한 코드가 있으면 그대로 돌려준다 */
export async function issueOrderCode(draftId: string, deviceId: string): Promise<OrderCode | null> {
  const store = getStore();
  const draft = await store.getDraft(draftId);
  if (!draft || draft.deviceId !== deviceId) return null;
  const now = new Date();
  const active = await store.findActiveCodeForDraft(draftId, now);
  if (active) return active;

  // 블럭 수 상한을 넘는 시안에는 코드를 발급하지 않는다
  const cap = draft.tier ? TIER_INFO[draft.tier].maxBlocks : MAX_BLOCKS[draft.type][draft.size];
  if (draft.blockCount > cap) return null;
  const p = draft.tier ? calcTierPrice(draft.tier, draft.blockCount) : calcPrice(draft.type, draft.size, draft.blockCount);
  for (let attempt = 0; attempt < 10; attempt++) {
    const random4 = randomCodeChars(4);
    const oc: OrderCode = {
      code: draft.tier ? formatTierCode(draft.tier, now, random4) : formatCode(draft.type, draft.size, random4),
      draftId, type: draft.type, size: draft.size, tier: draft.tier,
      blockCount: draft.blockCount, blockQty: 0, productTotal: p.productTotal, shippingFee: p.shipping,
      createdAt: now, expiresAt: new Date(now.getTime() + CODE_VALID_DAYS * 86400_000), usedAt: null, orderId: null,
    };
    if (oc.code === EXAMPLE_CODE) continue; // 입력칸 예시와 같은 코드는 발급하지 않음
    if (await store.createOrderCode(oc)) return oc;
  }
  throw new Error("주문 코드 발급 실패 (중복이 계속됨)");
}

/**
 * 결제 내용. tier: 결제한 스마트스토어 상품의 단계(새 상품). 예전 옵션 상품이면 null이고 type·size로 대조한다.
 * qty: 정찰제 이전 추가상품 '블럭 10개' 수량. 지금은 검증에 쓰지 않고 기록만 한다
 */
export type PaidInfo = { code: string; naverOrderNo: string; tier?: Tier | null; type: ShapeType; size: SizeCm; qty: number; amount: number };

/**
 * 결제 후 검증 3단계: 코드 존재·유효 / 옵션 = 코드의 형태·크기 / 금액 (크기별 정찰제 + 배송비, 2026-12-14부터 블럭 수량 결제 없음).
 * 처음 걸린 단계에서 멈추고, 불일치 시 네이버 톡톡 안내 문구를 함께 돌려준다.
 */
export function runChecks(oc: OrderCode | null, paid: PaidInfo, now: Date): CheckResult[] {
  const out: CheckResult[] = [];
  const entered = normalizeCode(paid.code);

  if (!oc || !parseCode(entered)) {
    out.push({ key: "code", ok: false, title: "등록되지 않은 코드", message: `입력된 코드 '${entered || "(빈칸)"}'는 발급 기록에 없어요. 네이버 톡톡으로 고객에게 사진 내용·만든 시각을 물어 아래 후보 시안과 비교한 뒤 재검증해 주세요.` });
    return out;
  }
  if (oc.usedAt) {
    out.push({ key: "code", ok: false, title: "이미 사용된 코드", message: `이 코드는 ${oc.usedAt.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}에 이미 주문에 사용됐어요. 중복 주문인지 확인해 주세요.` });
    return out;
  }
  if (oc.expiresAt <= now) {
    out.push({ key: "code", ok: false, title: "만료된 코드", message: "발급 후 7일이 지난 코드예요. 네이버 톡톡으로 시안을 다시 만들어 새 코드로 주문해 달라고 안내해 주세요." });
    return out;
  }
  out.push({ key: "code", ok: true, title: "주문 코드 확인", message: "발급된 코드 · 7일 이내 · 처음 사용" });

  // 상품(단계) 대조: 새 코드는 결제한 상품의 단계와, 예전 코드는 형태·크기 옵션과
  const paidLabel = itemLabel({ tier: paid.tier ?? null, type: paid.type, size: paid.size });
  const sameItem = oc.tier ? paid.tier === oc.tier : !paid.tier && paid.type === oc.type && paid.size === oc.size;
  if (!sameItem) {
    out.push({ key: "opt", ok: false, title: "상품 불일치", message: `결제한 상품은 '${paidLabel}'인데 코드는 '${itemLabel(oc)}'예요. 네이버 톡톡으로 안내하고, 주문을 취소한 뒤 맞는 상품으로 다시 결제받아 주세요.` });
    return out;
  }
  out.push({ key: "opt", ok: true, title: "상품 일치", message: itemLabel(oc) });

  const expected = paymentTotal(oc);
  if (paid.amount !== expected) {
    out.push({ key: "amt", ok: false, title: "금액 불일치", message: `결제 금액 ${won(paid.amount)}이 시안 결제 금액 ${won(expected)}(배송비 ${won(oc.shippingFee)} 포함)과 달라요. 판매자센터의 상품 가격·배송비 설정을 확인해 주세요.` });
    return out;
  }
  out.push({ key: "amt", ok: true, title: "금액 확인", message: `${won(expected)} (상품 ${won(oc.productTotal)} + 배송비 ${won(oc.shippingFee)})` });
  return out;
}

export async function verifyOrder(
  paid: PaidInfo,
  opts: { source?: VerificationSource; naverProductOrderIds?: string[] } = {},
): Promise<OrderVerification> {
  const store = getStore();
  const source = opts.source ?? "manual";
  const code = normalizeCode(paid.code);
  const oc = parseCode(code) ? await store.getOrderCode(code) : null;
  const now = new Date();
  const orderNo = paid.naverOrderNo.trim();

  // 같은 네이버 주문으로 이미 통과한 코드면 그 결과를 그대로 돌려준다 (중복 검증·중복 발주확인 방지)
  if (oc?.usedAt && oc.orderId && orderNo) {
    const prev = await store.getVerification(oc.orderId);
    if (prev && prev.naverOrderNo === orderNo) return prev;
  }

  const checks = runChecks(oc, paid, now);
  let passed = checks.at(-1)?.key === "amt" && checks.every((c) => c.ok);
  const id = newId();
  if (passed && !(await store.markCodeUsed(code, id, now))) {
    // 동시에 다른 검증이 먼저 코드를 쓴 경우
    passed = false;
    checks.splice(0, checks.length, { key: "code", ok: false, title: "이미 사용된 코드", message: "방금 다른 주문 검증에서 이 코드가 사용됐어요." });
  }
  const v: OrderVerification = {
    id, code, naverOrderNo: orderNo, paidType: paid.type, paidSize: paid.size, paidTier: paid.tier ?? null,
    paidQty: paid.qty, paidAmount: paid.amount, passed, checks, createdAt: now,
    source, naverProductOrderIds: opts.naverProductOrderIds ?? [],
    confirmStatus: source === "bridge" ? (passed ? "pending" : "not_needed") : "manual",
    confirmError: null, resolvedAt: null,
  };
  await store.saveVerification(v);
  // 통과하면 같은 코드로 남아 있던 처리 대기 건은 해결된 것으로 닫는다
  if (passed) {
    for (const p of await store.listPending(200)) if (p.code === code && p.id !== id) await store.resolveVerification(p.id, now);
  }
  return v;
}
