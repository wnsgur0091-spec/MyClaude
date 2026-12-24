import { beforeEach, describe, expect, it } from "vitest";
import { getStore } from "./db";
import { MemoryStore } from "./db/memory";
import { dispatchDeadline, processBridgeShipments, summarizeShipment } from "./shipments";
import { processBridgeOrders, type BridgeOrder } from "./bridge";
import type { OrderCode } from "./db/types";

const g = globalThis as unknown as { __brickrizeStore?: unknown };
beforeEach(() => { g.__brickrizeStore = new MemoryStore(); });

const order: BridgeOrder = {
  orderId: "O1",
  items: [
    { productOrderId: "P1", productName: "키트", productOption: "형태·크기: 평면 10cm / 주문 코드: BR-2D10-K7Q2", quantity: 1, totalProductAmount: 19900, deliveryFeeAmount: 3000 },
    { productOrderId: "P2", productName: "블럭 10개", quantity: 6, totalProductAmount: 900, deliveryFeeAmount: 3000 },
  ],
};

async function passedOrder() {
  const now = new Date();
  const oc: OrderCode = { code: "BR-2D10-K7Q2", draftId: "d", type: "flat", size: 10, blockCount: 59, blockQty: 6, productTotal: 20800, shippingFee: 3000,
    createdAt: now, expiresAt: new Date(+now + 7 * 86400_000), usedAt: null, orderId: null, tier: null };
  await getStore().createOrderCode(oc);
  const [r] = await processBridgeOrders([order]);
  expect(r.passed).toBe(true);
}

describe("발송 기한 (영업일 5일)", () => {
  const paid = new Date("2026-12-14T17:16:41+09:00"); // 마감 12/21(월)
  it("마감 하루 전 영업일부터 경고, 당일, 초과", () => {
    expect(dispatchDeadline(paid, new Date("2026-12-17T23:00:00+09:00"))).toBeNull();
    expect(dispatchDeadline(paid, new Date("2026-12-18T09:00:00+09:00"))?.label).toBe("D-1");
    expect(dispatchDeadline(paid, new Date("2026-12-20T09:00:00+09:00"))?.label).toBe("D-1"); // 주말은 그대로 D-1
    expect(dispatchDeadline(paid, new Date("2026-12-21T15:00:00+09:00"))?.label).toBe("오늘 마감");
    expect(dispatchDeadline(paid, new Date("2026-12-22T10:00:00+09:00"))).toMatchObject({ label: "영업일 1일 초과", late: true });
  });
});

describe("발송 처리", () => {
  it("송장 등록 → 발송 완료, 배송 완료 시각이 오면 배송 완료", async () => {
    await processBridgeShipments([{ orderId: "O1", productOrderId: "P1", deliveryCompany: "CJGLS", trackingNumber: "123", sendDate: "2026-12-11T05:00:00Z" }]);
    let s = summarizeShipment(await getStore().listShipmentsForOrders(["O1"]));
    expect(s).toMatchObject({ label: "발송 완료", carrier: "CJ대한통운", tracking: "123", delivered: false });
    await processBridgeShipments([{ orderId: "O1", productOrderId: "P1", deliveryCompany: "CJGLS", trackingNumber: "123", sendDate: "2026-12-11T05:00:00Z", deliveredDate: "2026-12-12T05:00:00Z" }]);
    s = summarizeShipment(await getStore().listShipmentsForOrders(["O1"]));
    expect(s?.label).toBe("배송 완료");
    expect(summarizeShipment([])).toBeNull();
  });

  it("검증 후 기한이 다가오도록 송장이 없으면 경고, 송장이 등록되면 빠진다", async () => {
    await passedOrder();
    const future = new Date(Date.now() + 86400_000);
    expect((await getStore().listOverdueDispatch(future, 10)).map((v) => v.naverOrderNo)).toEqual(["O1"]);
    expect(await getStore().listOverdueDispatch(new Date(Date.now() - 86400_000), 10)).toEqual([]);
    await processBridgeShipments([{ orderId: "O1", productOrderId: "P1", deliveryCompany: "HANJIN", trackingNumber: "9" }]);
    expect(await getStore().listOverdueDispatch(future, 10)).toEqual([]);
  });
});
