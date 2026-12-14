import { beforeEach, describe, expect, it } from "vitest";
import { parseBridgeOrder, processBridgeOrders, recordConfirmations, recordHeartbeat, BRIDGE_STATE_KEY, type BridgeOrder } from "./bridge";
import { getStore } from "./db";
import { MemoryStore } from "./db/memory";
import { verifyOrder } from "./orderCodes";
import type { OrderCode } from "./db/types";

const g = globalThis as unknown as { __brickriseStore?: unknown };

/** 평면 10cm, 블럭 59개 → 19,900 + 6 × 150 + 3,000 = 23,800원 */
function order(over: Partial<BridgeOrder> = {}, code = "br-2d10-k7q2", qty = 6): BridgeOrder {
  return {
    orderId: "2026120300001",
    items: [
      { productOrderId: "P1", productName: "사진으로 만드는 맞춤 블럭 키트", productOption: `형태·크기: 평면 10cm / 주문 코드: ${code}`,
        quantity: 1, totalProductAmount: 19900, totalPaymentAmount: 19900, deliveryFeeAmount: 3000 },
      { productOrderId: "P2", productName: "블럭 10개", productClass: "추가상품", quantity: qty, totalProductAmount: qty * 150, deliveryFeeAmount: 3000 },
    ],
    ...over,
  };
}

async function seedCode(code = "BR-2D10-K7Q2") {
  const now = new Date();
  const oc: OrderCode = { code, draftId: "d", type: "flat", size: 10, blockCount: 59, blockQty: 6, productTotal: 20800, shippingFee: 3000,
    createdAt: now, expiresAt: new Date(+now + 7 * 86400_000), usedAt: null, orderId: null };
  await getStore().createOrderCode(oc);
}

beforeEach(() => { g.__brickriseStore = new MemoryStore(); });

describe("네이버 주문 해석", () => {
  it("옵션 문구에서 형태·크기·주문 코드, 추가상품에서 수량, 배송비는 한 번만", () => {
    const r = parseBridgeOrder(order());
    expect(r.reason).toBeNull();
    expect(r.paid).toEqual({ code: "BR-2D10-K7Q2", naverOrderNo: "2026120300001", type: "flat", size: 10, qty: 6, amount: 23800 });
    expect(r.productOrderIds).toEqual(["P1", "P2"]);
  });
  it("주문 코드가 배송 메모에 있어도 찾는다", () => {
    const o = order(); o.items[0].productOption = "형태·크기: 입체 15cm"; o.items[0].shippingMemo = "주문코드 BR-3D15-ABCD 입니다";
    expect(parseBridgeOrder(o).paid).toMatchObject({ code: "BR-3D15-ABCD", type: "solid", size: 15 });
  });
  it("옵션을 못 읽으면 사유를 돌려준다", () => {
    const o = order(); o.items[0].productOption = "기본";
    expect(parseBridgeOrder(o).paid).toBeNull();
    expect(parseBridgeOrder(o).reason).toContain("옵션을 읽지 못함");
  });
});

describe("자동 검증·발주확인", () => {
  it("통과 → 발주확인 대상, 다시 보내도 같은 결과, 확인 후에는 대상 없음", async () => {
    await seedCode();
    const [a] = await processBridgeOrders([order()]);
    expect(a.passed).toBe(true);
    expect(a.confirmProductOrderIds).toEqual(["P1", "P2"]);
    const [again] = await processBridgeOrders([order()]);
    expect(again.verificationId).toBe(a.verificationId);
    expect(again.confirmProductOrderIds).toEqual(["P1", "P2"]);
    await recordConfirmations([{ verificationId: a.verificationId, ok: true }]);
    const [after] = await processBridgeOrders([order()]);
    expect(after.confirmProductOrderIds).toEqual([]);
    expect((await getStore().getVerification(a.verificationId))?.confirmStatus).toBe("confirmed");
  });
  it("금액 불일치 → 발주확인 안 함, 처리 대기 → 수동 검증 통과 시 자동으로 닫힘", async () => {
    await seedCode();
    const [a] = await processBridgeOrders([order({}, "BR-2D10-K7Q2", 5)]); // 결제 금액이 150원 적음
    expect(a.passed).toBe(false);
    expect(a.reason).toBe("금액 불일치");
    expect(a.confirmProductOrderIds).toEqual([]);
    expect((await getStore().listPending(10)).map((v) => v.id)).toEqual([a.verificationId]);
    await verifyOrder({ code: "BR-2D10-K7Q2", naverOrderNo: "2026120300001", type: "flat", size: 10, qty: 6, amount: 23800 });
    expect(await getStore().listPending(10)).toEqual([]);
  });
  it("발주확인 실패는 처리 대기에 남는다", async () => {
    await seedCode();
    const [a] = await processBridgeOrders([order()]);
    await recordConfirmations([{ verificationId: a.verificationId, ok: false, error: "이미 취소된 주문" }]);
    const p = await getStore().listPending(10);
    expect(p[0]).toMatchObject({ id: a.verificationId, confirmStatus: "failed", confirmError: "이미 취소된 주문" });
    // 실패한 건은 다음 조회 때 다시 발주확인 시도
    expect((await processBridgeOrders([order()]))[0].confirmProductOrderIds).toEqual(["P1", "P2"]);
  });
  it("코드 없는 주문·해석 실패 주문도 처리 대기로", async () => {
    const [noCode] = await processBridgeOrders([order({ orderId: "X1" }, "없음")]);
    expect(noCode.passed).toBe(false);
    const o = order({ orderId: "X2" }); o.items[0].productOption = "기본";
    const [bad] = await processBridgeOrders([o]);
    expect(bad.reason).toContain("옵션을 읽지 못함");
    expect((await getStore().listPending(10)).length).toBe(2);
  });
  it("동기화 신호 기록", async () => {
    await recordHeartbeat({ ok: true, ordersSeen: 2 });
    await recordHeartbeat({ ok: false, error: "GW.IP_NOT_ALLOWED" });
    const s = await getStore().getState<{ lastError: string; lastOkAt: string }>(BRIDGE_STATE_KEY);
    expect(s?.value.lastError).toBe("GW.IP_NOT_ALLOWED");
    expect(s?.value.lastOkAt).toBeTruthy();
  });
});
