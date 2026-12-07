import "server-only";
import { getStore, type ClaimAction, type ClaimActionStatus, type OrderClaim } from "./db";
import { newId } from "./ids";

/**
 * 브릭라이즈 환불 규칙 (2026-12 결정)
 * - 택배 발송 전(결제 완료·상품준비중): 취소 요청은 사유와 관계없이 자동 승인 → 네이버가 환불
 * - 택배 발송 후: 맞춤 제작 상품이라 단순 변심 반품은 자동 거부. 상품 상세·공지에 고지한 내용
 * - 파손·불량·누락·오배송 등 판매자 책임이 있을 수 있는 반품, 교환 요청은 관리자가 판단 (처리 대기)
 */
export const RETURN_REJECT_REASON =
  "브릭라이즈는 고객님 사진으로 하나씩 만드는 맞춤 제작 상품이라, 상품 상세와 주문 전 안내대로 택배 발송 후 단순 변심에 의한 반품·환불은 불가합니다. 블럭 누락이나 파손은 네이버 톡톡으로 알려 주시면 바로 도와드릴게요.";

/** 구매자 사정에 의한 사유 (네이버 클레임 사유 코드) */
export const SIMPLE_CHANGE_REASONS: ReadonlySet<string> = new Set([
  "INTENT_CHANGED", "SIMPLE_INTENT_CHANGED", "MISTAKE_ORDER", "WRONG_ORDER", "COLOR_AND_SIZE", "PRODUCT_UNSATISFIED",
  "PRODUCT_UNSATISFIED_BY_PURCHASER", "INCORRECT_INFO_BY_PURCHASER", "DELAYED_DELIVERY_BY_PURCHASER",
]);

/** 발송 전 상품주문 상태 */
const BEFORE_DISPATCH = new Set(["PAYED", "PAYMENT_WAITING"]);

export type BridgeClaim = {
  orderId: string;
  productOrderId: string;
  /** CANCEL | RETURN | EXCHANGE | ADMIN_CANCEL | PURCHASE_DECISION_HOLDBACK */
  claimType: string;
  /** CANCEL_REQUEST | CANCEL_DONE | RETURN_REQUEST | EXCHANGE_REQUEST | ... */
  claimStatus: string;
  /** 상품주문 상태 (PAYED, DELIVERING, DELIVERED ...) */
  productOrderStatus?: string;
  reason?: string | null;
  detail?: string | null;
};

export type ClaimDecision = { action: ClaimAction; status: ClaimActionStatus; note: string };

export function decideClaim(c: BridgeClaim): ClaimDecision {
  if (c.claimStatus === "CANCEL_REQUEST") {
    if (!c.productOrderStatus || BEFORE_DISPATCH.has(c.productOrderStatus))
      return { action: "approve_cancel", status: "pending", note: "발송 전 취소 요청 → 자동 승인(환불). 작업 중이면 멈추세요." };
    return { action: "manual", status: "manual", note: "발송 뒤에 들어온 취소 요청이에요. 판매자센터에서 확인해 주세요." };
  }
  if (c.claimStatus === "RETURN_REQUEST") {
    if (c.reason && SIMPLE_CHANGE_REASONS.has(c.reason))
      return { action: "reject_return", status: "pending", note: "발송 후 단순 변심 반품 → 자동 거부(맞춤 제작 안내)." };
    return { action: "manual", status: "manual", note: "파손·누락·오배송 등일 수 있어요. 톡톡으로 확인 후 블럭 추가 발송·교환·반품 승인을 판매자센터에서 정해 주세요." };
  }
  if (c.claimStatus === "EXCHANGE_REQUEST")
    return { action: "manual", status: "manual", note: "교환 요청이에요. 톡톡으로 사유를 확인하고 판매자센터에서 처리해 주세요." };
  if (c.claimStatus === "CANCEL_DONE" || c.claimType === "ADMIN_CANCEL")
    return { action: "none", status: "info", note: "취소 완료. 이 주문은 작업하지 마세요." };
  return { action: "none", status: "info", note: "기록만 남겨요." };
}

export type ClaimInstruction = { claimId: string; productOrderId: string; action: "approve_cancel" | "reject_return"; rejectReason?: string };

/** 주문 연동 서버가 보낸 클레임을 기록하고, 자동 처리할 것(취소 승인·반품 거부)을 돌려준다. 같은 클레임은 한 번만 */
export async function processBridgeClaims(claims: BridgeClaim[]): Promise<ClaimInstruction[]> {
  const store = getStore();
  const out: ClaimInstruction[] = [];
  for (const c of claims) {
    const d = decideClaim(c);
    const now = new Date();
    const { claim } = await store.upsertClaim({
      id: newId(), naverOrderNo: c.orderId, productOrderId: c.productOrderId, claimType: c.claimType, claimStatus: c.claimStatus,
      reason: c.reason ?? null, detail: [d.note, c.detail].filter(Boolean).join(" / ") || null,
      action: d.action, actionStatus: d.status, actionError: null, createdAt: now, updatedAt: now, resolvedAt: null,
    });
    // 아직 처리 안 됐거나 실패한 자동 처리만 다시 지시
    if ((claim.action === "approve_cancel" || claim.action === "reject_return") && (claim.actionStatus === "pending" || claim.actionStatus === "failed"))
      out.push({ claimId: claim.id, productOrderId: claim.productOrderId, action: claim.action,
        ...(claim.action === "reject_return" ? { rejectReason: RETURN_REJECT_REASON } : {}) });
  }
  return out;
}

export type ClaimResult = { claimId: string; ok: boolean; error?: string | null };

export async function recordClaimResults(results: ClaimResult[]) {
  const store = getStore();
  for (const r of results) await store.updateClaimAction(r.claimId, r.ok ? "done" : "failed", r.ok ? null : (r.error ?? "처리 실패"));
}

/** 작업지시서 경고: 취소 요청·취소 완료된 주문 */
export function cancelWarning(claims: OrderClaim[]): string | null {
  const c = claims.findLast((x) => x.claimType === "CANCEL" || x.claimType === "ADMIN_CANCEL");
  if (!c) return null;
  if (c.claimStatus === "CANCEL_REJECT") return null;
  return c.claimStatus === "CANCEL_DONE" || c.actionStatus === "done"
    ? "취소·환불된 주문이에요. 작업하지 마세요."
    : "고객이 취소를 요청한 주문이에요. 작업을 멈추세요.";
}
