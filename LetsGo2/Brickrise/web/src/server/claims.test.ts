import { beforeEach, describe, expect, it } from "vitest";
import { cancelWarning, decideClaim, processBridgeClaims, recordClaimResults, RETURN_REJECT_REASON } from "./claims";
import { getStore } from "./db";
import { MemoryStore } from "./db/memory";

const g = globalThis as unknown as { __brickriseStore?: unknown };
beforeEach(() => { g.__brickriseStore = new MemoryStore(); });

const base = { orderId: "O1", productOrderId: "P1" };

describe("환불 규칙", () => {
  it("발송 전 취소 요청은 사유와 관계없이 자동 승인", () => {
    expect(decideClaim({ ...base, claimType: "CANCEL", claimStatus: "CANCEL_REQUEST", productOrderStatus: "PAYED", reason: "SIMPLE_INTENT_CHANGED" }).action).toBe("approve_cancel");
  });
  it("발송 후 들어온 취소 요청은 관리자 판단", () => {
    expect(decideClaim({ ...base, claimType: "CANCEL", claimStatus: "CANCEL_REQUEST", productOrderStatus: "DELIVERING" }).action).toBe("manual");
  });
  it("발송 후 단순 변심 반품은 자동 거부, 파손·누락은 관리자 판단", () => {
    for (const reason of ["SIMPLE_INTENT_CHANGED", "INTENT_CHANGED", "MISTAKE_ORDER", "WRONG_ORDER", "COLOR_AND_SIZE", "PRODUCT_UNSATISFIED"])
      expect(decideClaim({ ...base, claimType: "RETURN", claimStatus: "RETURN_REQUEST", productOrderStatus: "DELIVERED", reason }).action).toBe("reject_return");
    for (const reason of ["BROKEN", "BROKEN_AND_BAD", "DROPPED_DELIVERY", "WRONG_DELIVERY", "ETC", undefined])
      expect(decideClaim({ ...base, claimType: "RETURN", claimStatus: "RETURN_REQUEST", productOrderStatus: "DELIVERED", reason }).action).toBe("manual");
  });
  it("교환 요청은 관리자 판단, 취소 완료는 기록만", () => {
    expect(decideClaim({ ...base, claimType: "EXCHANGE", claimStatus: "EXCHANGE_REQUEST" }).action).toBe("manual");
    expect(decideClaim({ ...base, claimType: "CANCEL", claimStatus: "CANCEL_DONE" }).action).toBe("none");
  });
});

describe("클레임 처리", () => {
  it("자동 처리 지시는 한 번만, 실패하면 다시 지시하고 처리 대기에 올림", async () => {
    const claims = [
      { ...base, claimType: "CANCEL", claimStatus: "CANCEL_REQUEST", productOrderStatus: "PAYED", reason: "INTENT_CHANGED" },
      { orderId: "O2", productOrderId: "P2", claimType: "RETURN", claimStatus: "RETURN_REQUEST", productOrderStatus: "DELIVERED", reason: "SIMPLE_INTENT_CHANGED" },
      { orderId: "O3", productOrderId: "P3", claimType: "RETURN", claimStatus: "RETURN_REQUEST", productOrderStatus: "DELIVERED", reason: "BROKEN" },
    ];
    const first = await processBridgeClaims(claims);
    expect(first.map((i) => [i.productOrderId, i.action])).toEqual([["P1", "approve_cancel"], ["P2", "reject_return"]]);
    expect(first[1].rejectReason).toBe(RETURN_REJECT_REASON);
    expect((await getStore().listOpenClaims(10)).map((c) => c.productOrderId)).toEqual(["P3"]);

    await recordClaimResults([{ claimId: first[0].claimId, ok: true }, { claimId: first[1].claimId, ok: false, error: "104417" }]);
    const second = await processBridgeClaims(claims);
    expect(second.map((i) => i.productOrderId)).toEqual(["P2"]); // 성공한 취소 승인은 다시 지시하지 않음
    expect((await getStore().listOpenClaims(10)).map((c) => c.productOrderId).sort()).toEqual(["P2", "P3"]);
  });
  it("작업지시서 경고: 취소 요청·취소 완료", async () => {
    await processBridgeClaims([{ ...base, claimType: "CANCEL", claimStatus: "CANCEL_REQUEST", productOrderStatus: "PAYED" }]);
    expect(cancelWarning(await getStore().listClaimsForOrder("O1"))).toContain("작업을 멈추세요");
    await processBridgeClaims([{ ...base, claimType: "CANCEL", claimStatus: "CANCEL_DONE" }]);
    expect(cancelWarning(await getStore().listClaimsForOrder("O1"))).toContain("작업하지 마세요");
    expect(cancelWarning([])).toBeNull();
  });
});
