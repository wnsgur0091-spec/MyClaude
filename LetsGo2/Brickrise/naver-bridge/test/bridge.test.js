import { test } from "node:test";
import assert from "node:assert/strict";
import { NaverClient, sign } from "../src/naver.js";
import { syncOnce, toBridgeOrders } from "../src/sync.js";

test("전자서명: 커머스API 공식 문서 예시 값과 같다", () => {
  assert.equal(
    sign("aaaabbbbcccc", "$2a$10$abcdefghijklmnopqrstuv", 1643961623299),
    "JDJhJDEwJGFiY2RlZmdoaWprbG1ub3BxcnN0dXVCVldZSk42T0VPdEx1OFY0cDQxa2IuTnpVaUEzbmsy",
  );
});

const detail = (orderId, productOrderId, extra = {}) => ({
  order: { orderId, paymentDate: "2026-12-10T10:00:00.000+09:00" },
  productOrder: { productOrderId, productOrderStatus: "PAYED", placeOrderStatus: "NOT_YET", quantity: 1, ...extra },
});

test("상세 응답을 주문별로 묶고 취소 건은 뺀다", () => {
  const orders = toBridgeOrders([
    detail("O1", "P1", { productName: "키트", productOption: "형태·크기: 평면 10cm / 주문 코드: BR-2D10-K7Q2", totalProductAmount: 19900, deliveryFeeAmount: 3000 }),
    detail("O1", "P2", { productName: "블럭 10개", quantity: 6, totalProductAmount: 900 }),
    detail("O2", "P3", { productOrderStatus: "CANCELED" }),
  ]);
  assert.equal(orders.length, 1);
  assert.deepEqual(orders[0].items.map((i) => i.productOrderId), ["P1", "P2"]);
  assert.equal(orders[0].items[1].quantity, 6);
});

function fakes({ results, placeOk = [] } = {}) {
  const calls = { confirm: [], posts: [] };
  const naver = {
    paidSince: async () => [{ orderId: "O1", productOrderId: "P1" }, { orderId: "O1", productOrderId: "P2" }],
    productOrders: async (ids) => ids.map((id) => detail("O1", id, { placeOrderStatus: placeOk.includes(id) ? "OK" : "NOT_YET" })),
    confirm: async (ids) => { calls.confirm.push(ids); return { success: ids, fail: [] }; },
  };
  const brickrise = {
    post: async (path, body) => {
      calls.posts.push([path, body]);
      return path === "/api/bridge/orders" ? { results } : { ok: true };
    },
  };
  return { naver, brickrise, calls };
}

test("통과한 주문만 발주확인하고 결과를 브릭라이즈에 보고", async () => {
  const f = fakes({ results: [{ orderId: "O1", verificationId: "V1", passed: true, confirmProductOrderIds: ["P1", "P2"], reason: null }] });
  const r = await syncOnce({ naver: f.naver, brickrise: f.brickrise, state: {}, now: new Date("2026-12-10T01:00:00Z") });
  assert.deepEqual(f.calls.confirm, [["P1", "P2"]]);
  assert.deepEqual(f.calls.posts.at(-1), ["/api/bridge/confirmations", { results: [{ verificationId: "V1", ok: true, error: null }] }]);
  assert.equal(r.confirmed, 1);
  assert.equal(r.cursor, "2026-12-10T01:00:00.000Z");
});

test("DRY_RUN이면 발주확인하지 않는다", async () => {
  const f = fakes({ results: [{ orderId: "O1", verificationId: "V1", passed: true, confirmProductOrderIds: ["P1", "P2"], reason: null }] });
  await syncOnce({ naver: f.naver, brickrise: f.brickrise, state: {}, dryRun: true });
  assert.deepEqual(f.calls.confirm, []);
  assert.equal(f.calls.posts.length, 1);
});

test("불일치 주문은 발주확인하지 않는다", async () => {
  const f = fakes({ results: [{ orderId: "O1", verificationId: "V1", passed: false, confirmProductOrderIds: [], reason: "수량 부족" }] });
  await syncOnce({ naver: f.naver, brickrise: f.brickrise, state: {} });
  assert.deepEqual(f.calls.confirm, []);
});

test("이미 판매자센터에서 발주확인한 상품주문은 다시 요청하지 않는다", async () => {
  const f = fakes({ placeOk: ["P1", "P2"], results: [{ orderId: "O1", verificationId: "V1", passed: true, confirmProductOrderIds: ["P1", "P2"], reason: null }] });
  await syncOnce({ naver: f.naver, brickrise: f.brickrise, state: {} });
  assert.deepEqual(f.calls.confirm, []);
  assert.deepEqual(f.calls.posts.at(-1)[1].results, [{ verificationId: "V1", ok: true, error: null }]);
});

test("조회 범위는 이전 위치보다 10분 겹치고, 24시간씩 나눈다", async () => {
  const ranges = [];
  const naver = { paidSince: async (from, to) => { ranges.push([from.toISOString(), to.toISOString()]); return []; } };
  await syncOnce({ naver, brickrise: {}, state: { cursor: "2026-12-08T00:10:00.000Z" }, now: new Date("2026-12-10T00:00:00Z") });
  assert.deepEqual(ranges, [
    ["2026-12-08T00:00:00.000Z", "2026-12-09T00:00:00.000Z"],
    ["2026-12-09T00:00:00.000Z", "2026-12-10T00:00:00.000Z"],
  ]);
});

test("NaverClient: 토큰 발급 후 변경 주문을 more로 이어 받고, 발주확인은 30건씩", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    seen.push(`${init.method} ${u.pathname}`);
    const json = (data) => ({ ok: true, status: 200, json: async () => data });
    if (u.pathname.endsWith("/oauth2/token")) {
      const p = new URLSearchParams(init.body);
      assert.equal(p.get("type"), "SELF");
      assert.ok(p.get("client_secret_sign"));
      return json({ access_token: "T", expires_in: 10800 });
    }
    assert.equal(init.headers.authorization, "Bearer T");
    if (u.pathname.endsWith("/last-changed-statuses")) {
      assert.equal(u.searchParams.get("lastChangedType"), "PAYED");
      return u.searchParams.get("moreSequence")
        ? json({ data: { lastChangeStatuses: [{ orderId: "O2", productOrderId: "P2" }] } })
        : json({ data: { lastChangeStatuses: [{ orderId: "O1", productOrderId: "P1" }], more: { moreFrom: "2026-12-10T00:00:00.000+09:00", moreSequence: "9" } } });
    }
    if (u.pathname.endsWith("/product-orders/confirm")) {
      const ids = JSON.parse(init.body).productOrderIds;
      assert.ok(ids.length <= 30);
      return json({ data: { successProductOrderInfos: ids.map((productOrderId) => ({ productOrderId })), failProductOrderInfos: [] } });
    }
    throw new Error("unexpected " + u.pathname);
  };
  const c = new NaverClient({ clientId: "aaaabbbbcccc", clientSecret: "$2a$04$abcdefghijklmnopqrstuv", fetchImpl });
  const paid = await c.paidSince(new Date("2026-12-09T00:00:00Z"), new Date("2026-12-10T00:00:00Z"));
  assert.deepEqual(paid.map((p) => p.productOrderId), ["P1", "P2"]);
  const r = await c.confirm(Array.from({ length: 45 }, (_, i) => `P${i}`));
  assert.equal(r.success.length, 45);
  assert.equal(seen.filter((s) => s.endsWith("/confirm")).length, 2);
  assert.equal(seen.filter((s) => s.endsWith("/oauth2/token")).length, 1);
});
