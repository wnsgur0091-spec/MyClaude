/**
 * 조회 한 번: 네이버에서 바뀐 주문을 가져와 브릭라이즈로 넘긴다.
 *  - 결제 완료 → 브릭라이즈 검증 → 통과하면 발주확인
 *  - 취소·반품·교환 요청 → 브릭라이즈 환불 규칙 → 발송 전 취소는 승인, 발송 후 단순 변심 반품은 거부, 나머지는 관리자 판단
 *  - 발송 처리(판매자센터 송장 입력)·구매확정 → 브릭라이즈에 택배사·송장번호 기록 (관리자 화면 "발송 완료")
 *  - 발주확인 대기 (관리자가 처리 대기에서 바른 코드로 재검증한 주문 등) → 발주확인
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
    if (po.claimType === "CANCEL" || po.claimType === "ADMIN_CANCEL") continue; // 취소 요청 중인 상품주문은 발주확인 대상 아님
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

const CLAIM_CHANGES = new Set(["CLAIM_REQUESTED", "CLAIM_COMPLETED", "CLAIM_REJECTED", "COLLECT_DONE"]);

/** 커머스 API 상세 응답 → 브릭라이즈 /api/bridge/claims 형식 */
export function toBridgeClaims(details) {
  const out = [];
  for (const d of details) {
    const po = d.productOrder ?? {};
    if (!po.claimStatus) continue;
    const cc = d.currentClaim ?? {};
    const cancel = cc.cancel ?? d.cancel, ret = cc.return ?? d.return, exch = cc.exchange ?? d.exchange;
    const info = po.claimType === "RETURN" ? ret : po.claimType === "EXCHANGE" ? exch : cancel;
    out.push({
      orderId: d.order?.orderId ?? po.orderId,
      productOrderId: po.productOrderId,
      claimType: po.claimType,
      claimStatus: po.claimStatus,
      productOrderStatus: po.productOrderStatus,
      reason: info?.cancelReason ?? info?.returnReason ?? info?.exchangeReason ?? null,
      detail: info?.cancelDetailedReason ?? info?.returnDetailedReason ?? info?.exchangeDetailedReason ?? null,
    });
  }
  return out;
}

const SHIP_CHANGES = new Set(["DISPATCHED", "DELIVERING", "DELIVERED", "PURCHASE_DECIDED"]);

/** 커머스 API 상세 응답 → 브릭라이즈 /api/bridge/shipments 형식 (송장이 있는 것만) */
export function toBridgeShipments(details) {
  const out = [];
  for (const d of details) {
    const po = d.productOrder ?? {}, dl = d.delivery ?? {};
    if (!po.productOrderId || !dl.trackingNumber) continue;
    out.push({
      orderId: d.order?.orderId ?? po.orderId,
      productOrderId: po.productOrderId,
      deliveryCompany: dl.deliveryCompany ?? null,
      trackingNumber: dl.trackingNumber,
      sendDate: dl.sendDate ?? null,
      deliveredDate: dl.deliveredDate ?? null,
    });
  }
  return out;
}

/**
 * 브릭라이즈가 발주확인을 기다리는 주문(관리자 재검증 등)을 받아 발주확인한다.
 * 이미 발주확인됐거나(판매자센터에서 직접) 결제 완료가 아니면(취소 등) 네이버를 부르지 않는다.
 * @returns {{ confirmed: number, failed: number }}
 */
export async function confirmPending({ naver, brickrise, dryRun = false, skip = new Set(), log = () => {} }) {
  const { items } = await brickrise.post("/api/bridge/pending-confirms", {});
  const todo = (items ?? []).filter((i) => !skip.has(i.verificationId) && (i.productOrderIds ?? []).length);
  if (!todo.length) return { confirmed: 0, failed: 0 };
  if (dryRun) { for (const i of todo) log(`[자동 처리 꺼짐] 발주확인 대기 생략 ${i.orderId}`); return { confirmed: 0, failed: 0 }; }
  const details = new Map((await naver.productOrders(todo.flatMap((i) => i.productOrderIds))).map((d) => [d.productOrder?.productOrderId, d.productOrder ?? {}]));
  const reports = [];
  let confirmed = 0, failed = 0;
  for (const i of todo) {
    const pos = i.productOrderIds.map((id) => details.get(id) ?? { productOrderId: id });
    const notPaid = pos.filter((po) => po.productOrderStatus && po.productOrderStatus !== "PAYED");
    if (notPaid.length) {
      failed++;
      reports.push({ verificationId: i.verificationId, ok: false, error: `결제 완료 상태가 아니에요 (${notPaid.map((po) => po.productOrderStatus).join(", ")}). 판매자센터에서 확인해 주세요.` });
      log(`발주확인 대기 건 상태 이상 ${i.orderId}`);
      continue;
    }
    const ids = pos.filter((po) => po.placeOrderStatus !== "OK").map((po) => po.productOrderId);
    const res = ids.length ? await naver.confirm(ids) : { success: [], fail: [] };
    const ok = res.fail.length === 0;
    if (ok) confirmed++; else failed++;
    reports.push({ verificationId: i.verificationId, ok, error: ok ? null : res.fail.map((f) => `${f.productOrderId} ${f.code ?? ""} ${f.message ?? ""}`.trim()).join("; ") });
    log(ok ? `발주확인 완료(재검증) ${i.orderId}` : `발주확인 실패(재검증) ${i.orderId}: ${reports.at(-1).error}`);
  }
  await brickrise.post("/api/bridge/confirmations", { results: reports });
  return { confirmed, failed };
}

/**
 * @param {{ naver, brickrise, state: { cursor?: string }, now?: Date, dryRun?: boolean, startFrom?: string, log?: Function }} ctx
 * @returns {{ cursor: string, ordersSeen: number, confirmed: number, failed: number, claimsSeen: number, shipmentsSeen: number }}
 */
export async function syncOnce({ naver, brickrise, state, now = new Date(), dryRun = false, startFrom, log = () => {} }) {
  const begin = state.cursor ? new Date(Date.parse(state.cursor) - OVERLAP) : startFrom ? new Date(startFrom) : new Date(+now - DAY);

  // 1) 바뀐 상품주문 찾기 (24시간씩 나눠 조회)
  const paidIds = new Set(), claimIds = new Set(), shipIds = new Set();
  for (let from = begin; from < now; from = new Date(Math.min(+now, +from + DAY))) {
    const to = new Date(Math.min(+now, +from + DAY));
    for (const s of await naver.changedSince(from, to)) {
      if (s.lastChangedType === "PAYED") paidIds.add(s.productOrderId);
      else if (CLAIM_CHANGES.has(s.lastChangedType)) claimIds.add(s.productOrderId);
      else if (SHIP_CHANGES.has(s.lastChangedType)) shipIds.add(s.productOrderId);
    }
  }
  if (paidIds.size === 0 && claimIds.size === 0 && shipIds.size === 0) {
    const p = await confirmPending({ naver, brickrise, dryRun, log });
    return { cursor: now.toISOString(), ordersSeen: 0, confirmed: p.confirmed, failed: p.failed, claimsSeen: 0, shipmentsSeen: 0 };
  }

  // 2) 상세 조회 (결제·클레임·발송 한 번에)
  const details = await naver.productOrders([...new Set([...paidIds, ...claimIds, ...shipIds])]);
  const orders = toBridgeOrders(details.filter((d) => paidIds.has(d.productOrder?.productOrderId)));
  const claims = toBridgeClaims(details.filter((d) => claimIds.has(d.productOrder?.productOrderId)));
  const shipments = toBridgeShipments(details.filter((d) => shipIds.has(d.productOrder?.productOrderId)));

  // 3) 결제 완료 → 브릭라이즈 검증 → 통과한 주문 발주확인
  let confirmed = 0, failed = 0;
  const handled = new Set();
  if (orders.length) {
    const alreadyOk = new Set(orders.flatMap((o) => o.items.filter((i) => i.placeOrderStatus === "OK").map((i) => i.productOrderId)));
    log(`결제 완료 주문 ${orders.length}건`);
    const { results } = await brickrise.post("/api/bridge/orders", { orders });
    const reports = [];
    for (const r of results ?? []) {
      if (r.verificationId) handled.add(r.verificationId);
      if (!r.passed) { log(`검증 불일치 ${r.orderId}: ${r.reason}`); continue; }
      if ((r.confirmProductOrderIds ?? []).length === 0) continue; // 이미 처리된 주문
      const ids = r.confirmProductOrderIds.filter((id) => !alreadyOk.has(id));
      if (dryRun) { log(`[자동 처리 꺼짐] 발주확인 생략 ${r.orderId}: ${ids.join(",")}`); continue; }
      const res = ids.length ? await naver.confirm(ids) : { success: [], fail: [] };
      const ok = res.fail.length === 0;
      if (ok) confirmed++; else failed++;
      reports.push({ verificationId: r.verificationId, ok, error: ok ? null : res.fail.map((f) => `${f.productOrderId} ${f.code ?? ""} ${f.message ?? ""}`.trim()).join("; ") });
      log(ok ? `발주확인 완료 ${r.orderId}` : `발주확인 실패 ${r.orderId}: ${reports.at(-1).error}`);
    }
    if (reports.length) await brickrise.post("/api/bridge/confirmations", { results: reports });
  }

  // 4) 취소·반품·교환 요청 → 브릭라이즈 환불 규칙 → 자동 처리
  if (claims.length) {
    log(`취소·반품·교환 변경 ${claims.length}건`);
    const { instructions } = await brickrise.post("/api/bridge/claims", { claims });
    const results = [];
    for (const i of instructions ?? []) {
      if (dryRun) {
        // 자동 처리가 꺼져 있으면 네이버에 보내지 않고, 관리자 화면 '취소·반품·교환 요청' 목록에 올라가게 실패로 보고
        log(`[자동 처리 꺼짐] ${i.action} 생략 ${i.productOrderId}`);
        results.push({ claimId: i.claimId, ok: false, error: "자동 처리가 꺼져 있어 처리하지 않았어요. 판매자센터에서 직접 처리해 주세요." });
        continue;
      }
      try {
        const r = i.action === "approve_cancel" ? await naver.approveCancel(i.productOrderId) : await naver.rejectReturn(i.productOrderId, i.rejectReason);
        results.push({ claimId: i.claimId, ok: r.ok, error: r.error });
        log(`${i.action === "approve_cancel" ? "취소 승인" : "반품 거부"} ${r.ok ? "완료" : "실패"} ${i.productOrderId}${r.ok ? "" : `: ${r.error}`}`);
      } catch (e) {
        results.push({ claimId: i.claimId, ok: false, error: e.message });
        log(`${i.action} 실패 ${i.productOrderId}: ${e.message}`);
      }
    }
    if (results.length) await brickrise.post("/api/bridge/claim-results", { results });
  }

  // 5) 발송 처리 → 브릭라이즈에 송장 기록 (네이버에는 아무것도 보내지 않으므로 DRY_RUN과 무관)
  if (shipments.length) {
    log(`발송·배송 변경 ${shipments.length}건`);
    await brickrise.post("/api/bridge/shipments", { shipments });
  }

  // 6) 발주확인 대기 (관리자 재검증 등). 이번 조회에서 이미 다룬 주문은 건너뜀
  const p = await confirmPending({ naver, brickrise, dryRun, skip: handled, log });
  confirmed += p.confirmed; failed += p.failed;

  return { cursor: now.toISOString(), ordersSeen: orders.length, confirmed, failed, claimsSeen: claims.length, shipmentsSeen: shipments.length };
}
