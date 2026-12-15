import { test } from "node:test";
import assert from "node:assert/strict";
import { NaverClient, sign } from "../src/naver.js";
import { syncOnce, toBridgeClaims, toBridgeOrders, toBridgeShipments } from "../src/sync.js";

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
    changedSince: async () => [{ orderId: "O1", productOrderId: "P1", lastChangedType: "PAYED" }, { orderId: "O1", productOrderId: "P2", lastChangedType: "PAYED" }],
    productOrders: async (ids) => ids.map((id) => detail("O1", id, { placeOrderStatus: placeOk.includes(id) ? "OK" : "NOT_YET" })),
    confirm: async (ids) => { calls.confirm.push(ids); return { success: ids, fail: [] }; },
  };
  const brickrise = {
    post: async (path, body) => {
      if (path === "/api/bridge/pending-confirms") return { items: [] }; 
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
  const naver = { changedSince: async (from, to) => { ranges.push([from.toISOString(), to.toISOString()]); return []; } };
  await syncOnce({ naver, brickrise: { post: async () => ({ items: [] }) }, state: { cursor: "2026-12-08T00:10:00.000Z" }, now: new Date("2026-12-10T00:00:00Z") });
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
      assert.equal(u.searchParams.get("lastChangedType"), null); // 결제·클레임 변경을 한 번에 조회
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
  const paid = await c.changedSince(new Date("2026-12-09T00:00:00Z"), new Date("2026-12-10T00:00:00Z"));
  assert.deepEqual(paid.map((p) => p.productOrderId), ["P1", "P2"]);
  const r = await c.confirm(Array.from({ length: 45 }, (_, i) => `P${i}`));
  assert.equal(r.success.length, 45);
  assert.equal(seen.filter((s) => s.endsWith("/confirm")).length, 2);
  assert.equal(seen.filter((s) => s.endsWith("/oauth2/token")).length, 1);
});

test("클레임 상세를 브릭라이즈 형식으로 (currentClaim 우선)", () => {
  const claims = toBridgeClaims([
    { order: { orderId: "O1" }, productOrder: { productOrderId: "P1", productOrderStatus: "PAYED", claimType: "CANCEL", claimStatus: "CANCEL_REQUEST" },
      currentClaim: { cancel: { cancelReason: "SIMPLE_INTENT_CHANGED", cancelDetailedReason: "마음이 바뀜" } } },
    { order: { orderId: "O2" }, productOrder: { productOrderId: "P2", productOrderStatus: "DELIVERED", claimType: "RETURN", claimStatus: "RETURN_REQUEST" },
      return: { returnReason: "BROKEN" } },
    { order: { orderId: "O3" }, productOrder: { productOrderId: "P3", productOrderStatus: "PAYED" } },
  ]);
  assert.deepEqual(claims, [
    { orderId: "O1", productOrderId: "P1", claimType: "CANCEL", claimStatus: "CANCEL_REQUEST", productOrderStatus: "PAYED", reason: "SIMPLE_INTENT_CHANGED", detail: "마음이 바뀜" },
    { orderId: "O2", productOrderId: "P2", claimType: "RETURN", claimStatus: "RETURN_REQUEST", productOrderStatus: "DELIVERED", reason: "BROKEN", detail: null },
  ]);
});

test("취소 요청은 승인, 단순 변심 반품은 거부를 실행하고 결과 보고 (자동 처리 꺼짐이면 판매자센터 처리로 보고)", async () => {
  const calls = { approve: [], reject: [], posts: [] };
  const naver = {
    changedSince: async () => [{ orderId: "O1", productOrderId: "P1", lastChangedType: "CLAIM_REQUESTED" }, { orderId: "O2", productOrderId: "P2", lastChangedType: "CLAIM_REQUESTED" }],
    productOrders: async () => [
      { order: { orderId: "O1" }, productOrder: { productOrderId: "P1", productOrderStatus: "PAYED", claimType: "CANCEL", claimStatus: "CANCEL_REQUEST" } },
      { order: { orderId: "O2" }, productOrder: { productOrderId: "P2", productOrderStatus: "DELIVERED", claimType: "RETURN", claimStatus: "RETURN_REQUEST" } },
    ],
    approveCancel: async (id) => { calls.approve.push(id); return { ok: true, error: null }; },
    rejectReturn: async (id, reason) => { calls.reject.push([id, reason]); return { ok: false, error: "104417 이미 처리됨" }; },
  };
  const brickrise = { post: async (path, body) => {
    if (path === "/api/bridge/pending-confirms") return { items: [] }; 
    calls.posts.push([path, body]);
    return path === "/api/bridge/claims"
      ? { instructions: [{ claimId: "C1", productOrderId: "P1", action: "approve_cancel" }, { claimId: "C2", productOrderId: "P2", action: "reject_return", rejectReason: "맞춤 제작" }] }
      : { ok: true };
  } };
  const r = await syncOnce({ naver, brickrise, state: {} });
  assert.equal(r.claimsSeen, 2);
  assert.deepEqual(calls.approve, ["P1"]);
  assert.deepEqual(calls.reject, [["P2", "맞춤 제작"]]);
  assert.deepEqual(calls.posts.at(-1), ["/api/bridge/claim-results", { results: [{ claimId: "C1", ok: true, error: null }, { claimId: "C2", ok: false, error: "104417 이미 처리됨" }] }]);

  calls.approve.length = 0; calls.reject.length = 0; calls.posts.length = 0;
  await syncOnce({ naver, brickrise, state: {}, dryRun: true });
  assert.deepEqual([calls.approve, calls.reject], [[], []]);
  // 자동 처리 꺼짐: 네이버에는 안 보내고, 관리자 화면 목록에 올라가게 실패로 보고
  assert.deepEqual(calls.posts.map(([p]) => p), ["/api/bridge/claims", "/api/bridge/claim-results"]);
  assert.deepEqual(calls.posts[1][1].results.map((r) => [r.claimId, r.ok]), [["C1", false], ["C2", false]]);
});

test("취소 요청 중인 상품주문은 발주확인 대상에서 빠진다", () => {
  const orders = toBridgeOrders([
    { order: { orderId: "O1" }, productOrder: { productOrderId: "P1", productOrderStatus: "PAYED", claimType: "CANCEL", claimStatus: "CANCEL_REQUEST" } },
  ]);
  assert.deepEqual(orders, []);
});

test("NaverClient: 취소 승인·반품 거부 경로와 결과 해석", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    const json = (data) => ({ ok: true, status: 200, json: async () => data });
    if (u.pathname.endsWith("/oauth2/token")) return json({ access_token: "T", expires_in: 10800 });
    seen.push([u.pathname, init.body ? JSON.parse(init.body) : null]);
    if (u.pathname.endsWith("/claim/cancel/approve")) return json({ data: { successProductOrderIds: ["P1"], failProductOrderInfos: [] } });
    return json({ data: { successProductOrderIds: [], failProductOrderInfos: [{ productOrderId: "P2", code: "104417", message: "처리 불가" }] } });
  };
  const c = new NaverClient({ clientId: "a", clientSecret: "$2a$04$abcdefghijklmnopqrstuv", fetchImpl });
  assert.deepEqual(await c.approveCancel("P1"), { ok: true, error: null });
  assert.deepEqual(await c.rejectReturn("P2", "맞춤 제작"), { ok: false, error: "104417 처리 불가" });
  assert.deepEqual(seen, [
    ["/external/v1/pay-order/seller/product-orders/P1/claim/cancel/approve", null],
    ["/external/v1/pay-order/seller/product-orders/P2/claim/return/reject", { rejectReturnReason: "맞춤 제작" }],
  ]);
});

test("발송 처리(송장 등록)는 DRY_RUN이어도 브릭라이즈에 택배 정보를 보낸다", async () => {
  const posts = [];
  const naver = {
    changedSince: async () => [{ orderId: "O1", productOrderId: "P1", lastChangedType: "DISPATCHED" }, { orderId: "O1", productOrderId: "P2", lastChangedType: "DISPATCHED" }],
    productOrders: async () => [
      { order: { orderId: "O1" }, productOrder: { productOrderId: "P1", productOrderStatus: "DELIVERING" }, delivery: { deliveryCompany: "CJGLS", trackingNumber: "123456789012", sendDate: "2026-12-11T14:00:00.000+09:00" } },
      { order: { orderId: "O1" }, productOrder: { productOrderId: "P2", productOrderStatus: "DELIVERING" }, delivery: {} },
    ],
  };
  const brickrise = { post: async (path, body) => { if (path === "/api/bridge/pending-confirms") return { items: [] }; posts.push([path, body]); return { ok: true }; } };
  const r = await syncOnce({ naver, brickrise, state: {}, dryRun: true });
  assert.equal(r.shipmentsSeen, 1);
  assert.deepEqual(posts, [["/api/bridge/shipments", { shipments: [
    { orderId: "O1", productOrderId: "P1", deliveryCompany: "CJGLS", trackingNumber: "123456789012", sendDate: "2026-12-11T14:00:00.000+09:00", deliveredDate: null },
  ] }]]);
  assert.deepEqual(toBridgeShipments([{ productOrder: { productOrderId: "X" }, delivery: {} }]), []);
});

test("발주확인 대기(관리자 재검증) 주문을 발주확인하고, 이미 확인됐거나 취소된 건은 네이버에 요청하지 않는다", async () => {
  const calls = { confirm: [], posts: [] };
  const naver = {
    changedSince: async () => [],
    productOrders: async (ids) => ids.map((id) => ({ productOrder: {
      productOrderId: id,
      productOrderStatus: id.startsWith("C") ? "CANCELED" : "PAYED",
      placeOrderStatus: id === "A2" ? "OK" : "NOT_YET",
    } })),
    confirm: async (ids) => { calls.confirm.push(ids); return { success: ids, fail: [] }; },
  };
  const brickrise = { post: async (path, body) => {
    calls.posts.push([path, body]);
    return path === "/api/bridge/pending-confirms"
      ? { items: [{ verificationId: "V1", orderId: "O1", productOrderIds: ["A1", "A2"] }, { verificationId: "V2", orderId: "O2", productOrderIds: ["C1"] }] }
      : { ok: true };
  } };
  const r = await syncOnce({ naver, brickrise, state: {} });
  assert.deepEqual(calls.confirm, [["A1"]]);
  assert.equal(r.confirmed, 1);
  assert.equal(r.failed, 1);
  const [, report] = calls.posts.at(-1);
  assert.deepEqual(report.results.map((x) => [x.verificationId, x.ok]), [["V1", true], ["V2", false]]);

  calls.confirm.length = 0; calls.posts.length = 0;
  await syncOnce({ naver, brickrise, state: {}, dryRun: true });
  assert.deepEqual(calls.confirm, []);
  assert.deepEqual(calls.posts.map(([p]) => p), ["/api/bridge/pending-confirms"]);
});
