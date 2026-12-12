import { beforeEach, describe, expect, it } from "vitest";
import { getStore } from "./db";
import { MemoryStore } from "./db/memory";
import type { OrderCode } from "./db/types";
import { candidatesFor, codeDistance, reverifyWithCode } from "./candidates";
import { pendingConfirms, processBridgeOrders, recordConfirmations, type BridgeOrder } from "./bridge";

const g = globalThis as unknown as { __brickriseStore?: unknown };
beforeEach(() => { g.__brickriseStore = new MemoryStore(); });

async function seed(code: string, over: Partial<OrderCode> = {}) {
  const now = new Date();
  const oc: OrderCode = { code, draftId: "d-" + code, type: "flat", size: 10, blockCount: 59, blockQty: 6, productTotal: 20800, shippingFee: 3000,
    createdAt: new Date(+now - 60_000), expiresAt: new Date(+now + 7 * 86400_000), usedAt: null, orderId: null, ...over };
  await getStore().createOrderCode(oc);
}

/** 평면 10cm · 블럭 10개 × 6 · 23,800원, 코드만 오타 */
const order = (code: string, orderId = "O1"): BridgeOrder => ({
  orderId,
  items: [
    { productOrderId: `${orderId}-1`, productName: "키트", productOption: `형태·크기: 평면 10cm / 주문 코드: ${code}`, quantity: 1, totalProductAmount: 19900, deliveryFeeAmount: 3000 },
    { productOrderId: `${orderId}-2`, productName: "블럭 10개", quantity: 6, totalProductAmount: 900, deliveryFeeAmount: 3000 },
  ],
});

describe("코드 오타 후보", () => {
  it("편집 거리는 BR- 뒤 글자만 비교", () => {
    expect(codeDistance("BR-2D10-K7Q2", "br-2d10-k7q3")).toBe(1);
    expect(codeDistance("BR-2D10-K7Q2", "BR-2D10-K7Q2")).toBe(0);
    expect(codeDistance("", "BR-2D10-K7Q2")).toBeNull();
  });

  it("결제 내용이 같거나 한두 글자 차이인 미사용 코드만, 가까운 순서로", async () => {
    await seed("BR-2D10-K7Q3");                                  // 1글자 차이 + 결제 내용 같음
    await seed("BR-2D10-ZZZZ");                                  // 결제 내용만 같음
    await seed("BR-3D15-ABCD", { type: "solid", size: 15 });     // 무관
    await seed("BR-2D10-K7Q4", { usedAt: new Date() });          // 이미 사용
    const [v] = await processBridgeOrders([order("BR-2D10-K7Q2")]);
    expect(v.passed).toBe(false);
    const pending = await getStore().listPending(10);
    const list = (await candidatesFor(pending)).get(v.verificationId)!;
    expect(list.map((c) => c.code)).toEqual(["BR-2D10-K7Q3", "BR-2D10-ZZZZ"]);
    expect(list[0]).toMatchObject({ sameOption: true, sameQty: true, sameAmount: true, distance: 1 });
  });
});

describe("바른 코드로 재검증", () => {
  it("통과하면 원래 건이 닫히고, 연동 서버가 발주확인할 목록에 오른다", async () => {
    await seed("BR-2D10-K7Q3");
    const [bad] = await processBridgeOrders([order("BR-2D10-K7Q2")]);
    const next = await reverifyWithCode(bad.verificationId, "br-2d10-k7q3");
    expect(next.passed).toBe(true);
    expect(next.confirmStatus).toBe("pending");
    expect(next.naverProductOrderIds).toEqual(["O1-1", "O1-2"]);
    expect(await getStore().listPending(10)).toEqual([]);
    expect(await pendingConfirms()).toEqual([{ verificationId: next.id, orderId: "O1", productOrderIds: ["O1-1", "O1-2"] }]);

    // 같은 주문이 연동 서버에서 다시 와도 새 검증 결과를 따른다
    const [again] = await processBridgeOrders([order("BR-2D10-K7Q2")]);
    expect(again).toMatchObject({ verificationId: next.id, passed: true });

    await recordConfirmations([{ verificationId: next.id, ok: true }]);
    expect(await pendingConfirms()).toEqual([]);
  });

  it("맞지 않는 코드면 원래 건은 그대로 남고, 처리된 건은 다시 검증할 수 없다", async () => {
    await seed("BR-3D15-ABCD", { type: "solid", size: 15 });
    const [bad] = await processBridgeOrders([order("BR-2D10-K7Q2")]);
    const r = await reverifyWithCode(bad.verificationId, "BR-3D15-ABCD");
    expect(r.passed).toBe(false);
    expect((await getStore().listPending(10)).map((v) => v.id)).toEqual([bad.verificationId]);
    await getStore().resolveVerification(bad.verificationId, new Date());
    await expect(reverifyWithCode(bad.verificationId, "BR-3D15-ABCD")).rejects.toThrow("이미 처리된");
  });
});
