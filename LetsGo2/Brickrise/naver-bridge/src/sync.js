/**
 * 조회 한 번: 네이버에서 새로 결제된 주문을 가져와 브릭라이즈로 넘기고, 통과한 주문을 발주확인한다.
 *
 *   네이버 ─(결제 완료 주문)→ naver-bridge ─(주문 내용)→ 브릭라이즈 서버: 4단계 검증
 *   네이버 ←(발주확인)─ naver-bridge ←(발주확인할 상품주문번호)─ 브릭라이즈 서버
 *
 * 같은 주문을 여러 번 보내도 브릭라이즈 서버가 중복을 걸러 주므로, 조회 범위를 앞으로 조금 겹쳐 놓친 주문이 없게 한다.
 */
const DAY = 24 * 3600_000;
const OVERLAP = 10 * 60_000;

/** 커머스 API 상세 응답 → 브릭라이즈 /api/bridge/orders 형식 (주문 번호별로 묶음) */
export function toBridgeOrders(details) {
  const byOrder = new Map();
  for (const d of details) {
    const po = d.productOrder ?? {};
    const orderId = d.order?.orderId ?? po.orderId;
    if (!orderId || !po.productOrderId) continue;
    if (po.productOrderStatus && po.productOrderStatus !== "PAYED") continue; // 취소 등은 제외
    if (!byOrder.has(orderId)) byOrder.set(orderId, { orderId, paidAt: d.order?.paymentDate, items: [] });
    byOrder.get(orderId).items.push({
      productOrderId: po.productOrderId,
      productName: po.productName,
      productOption: po.productOption,
      productClass: po.productClass,
      quantity: po.quantity,
      totalProductAmount: po.totalProductAmount,
      totalPaymentAmount: po.totalPaymentAmount,
      deliveryFeeAmount: po.deliveryFeeAmount,
      shippingMemo: po.shippingMemo,
      placeOrderStatus: po.placeOrderStatus,
    });
  }
  return [...byOrder.values()];
}

/**
 * @param {{ naver, brickrise, state: { cursor?: string }, now?: Date, dryRun?: boolean, startFrom?: string, log?: Function }} ctx
 * @returns {{ cursor: string, ordersSeen: number, confirmed: number, failed: number }}
 */
export async function syncOnce({ naver, brickrise, state, now = new Date(), dryRun = false, startFrom, log = () => {} }) {
  const begin = state.cursor ? new Date(Date.parse(state.cursor) - OVERLAP) : startFrom ? new Date(startFrom) : new Date(+now - DAY);

  // 1) 결제 완료 주문 찾기 (24시간씩 나눠 조회)
  const found = new Map();
  for (let from = begin; from < now; from = new Date(Math.min(+now, +from + DAY))) {
    const to = new Date(Math.min(+now, +from + DAY));
    for (const s of await naver.paidSince(from, to)) found.set(s.productOrderId, s);
  }
  if (found.size === 0) return { cursor: now.toISOString(), ordersSeen: 0, confirmed: 0, failed: 0 };

  // 2) 상세 조회 → 주문별로 묶기
  const details = await naver.productOrders([...found.keys()]);
  const orders = toBridgeOrders(details);
  const alreadyOk = new Set(orders.flatMap((o) => o.items.filter((i) => i.placeOrderStatus === "OK").map((i) => i.productOrderId)));
  log(`결제 완료 주문 ${orders.length}건 (상품주문 ${found.size}개)`);

  // 3) 브릭라이즈에서 검증
  const { results } = await brickrise.post("/api/bridge/orders", { orders });

  // 4) 통과한 주문 발주확인
  let confirmed = 0, failed = 0;
  const reports = [];
  for (const r of results ?? []) {
    if (!r.passed) { log(`검증 불일치 ${r.orderId}: ${r.reason}`); continue; }
    const ids = (r.confirmProductOrderIds ?? []).filter((id) => !alreadyOk.has(id));
    if ((r.confirmProductOrderIds ?? []).length === 0) continue; // 이미 처리된 주문
    if (dryRun) { log(`[DRY_RUN] 발주확인 생략 ${r.orderId}: ${ids.join(",")}`); continue; }
    const res = ids.length ? await naver.confirm(ids) : { success: [], fail: [] };
    const ok = res.fail.length === 0;
    if (ok) confirmed++; else failed++;
    reports.push({ verificationId: r.verificationId, ok, error: ok ? null : res.fail.map((f) => `${f.productOrderId} ${f.code ?? ""} ${f.message ?? ""}`.trim()).join("; ") });
    log(ok ? `발주확인 완료 ${r.orderId}` : `발주확인 실패 ${r.orderId}: ${reports.at(-1).error}`);
  }
  if (reports.length) await brickrise.post("/api/bridge/confirmations", { results: reports });

  return { cursor: now.toISOString(), ordersSeen: orders.length, confirmed, failed };
}
