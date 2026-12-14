/**
 * 리허설: 실제 네이버 스토어 없이 주문 연동 흐름을 브릭라이즈 사이트에 시험한다.
 * 네이버 쪽만 가짜로 만들고, 주문 연동 서버의 조회·처리 코드(syncOnce)와 브릭라이즈 서버는 실제 것을 쓴다.
 *
 *   node scripts/rehearsal.js pay <주문코드> [--qty N] [--amount 원] [--option "평면 10cm"]
 *   node scripts/rehearsal.js cancel <테스트 주문번호>
 *   node scripts/rehearsal.js ship <테스트 주문번호>
 *   node scripts/rehearsal.js deliver <테스트 주문번호>
 *   node scripts/rehearsal.js return <테스트 주문번호> [simple|broken]
 *   node scripts/rehearsal.js sync      (새 변경 없이 1회 조회: 관리자 재검증 주문 발주확인)
 *
 * 필요한 값 (.env 또는 환경변수): BRICKRISE_URL, BRIDGE_SECRET (Vercel과 같은 값)
 * 테스트 주문번호는 TEST로 시작하고, scripts/rehearsal.json에 기억해 둔다.
 * 네이버를 실제로 호출하지 않으므로 커머스 API 키·고정 IP가 없어도 된다.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { BrickriseClient } from "../src/brickrise.js";
import { config, loadEnv } from "../src/config.js";
import { syncOnce } from "../src/sync.js";

// 사이트 가격과 같아야 한다 (web/src/shared/pricing.ts)
const BASE = { 평면: { 5: 16900, 10: 19900, 15: 23900 }, 입체: { 5: 17900, 10: 20900, 15: 24900 } };
const PER_10_BLOCKS = 150;
const SHIPPING = 3000;
const MEMO = new URL("./rehearsal.json", import.meta.url);

const log = (...a) => console.log(...a);
const fail = (msg) => { console.error(msg); process.exit(1); };
const memo = () => (existsSync(MEMO) ? JSON.parse(readFileSync(MEMO, "utf8")) : {});
const remember = (orderId, v) => writeFileSync(MEMO, JSON.stringify({ ...memo(), [orderId]: v }, null, 2));
const flag = (args, name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

loadEnv();
const cfg = config();
if (!cfg.brickriseUrl || !cfg.bridgeSecret) fail(".env에 BRICKRISE_URL과 BRIDGE_SECRET을 넣어 주세요 (BRIDGE_SECRET은 Vercel 환경변수와 같은 값).");
const brickrise = new BrickriseClient({ baseUrl: cfg.brickriseUrl, secret: cfg.bridgeSecret });

/** 가짜 네이버: 정해 둔 변경 1건과 그 상세만 돌려주고, 발주확인·취소 승인·반품 거부는 성공으로 답한다 */
function fakeNaver(changeType, details) {
  return {
    changedSince: async () => details.map((d) => ({ orderId: d.order.orderId, productOrderId: d.productOrder.productOrderId, lastChangedType: changeType })),
    productOrders: async () => details,
    confirm: async (ids) => { log(`  (가짜 네이버) 발주확인: ${ids.join(", ")}`); return { success: ids, fail: [] }; },
    approveCancel: async (id) => { log(`  (가짜 네이버) 취소 승인 → 고객 전액 환불: ${id}`); return { ok: true, error: null }; },
    rejectReturn: async (id, reason) => { log(`  (가짜 네이버) 반품 거부: ${id}\n    거부 사유: ${reason}`); return { ok: true, error: null }; },
  };
}

/** 새 변경 없이 1회 조회. 발주확인 대기 주문의 상세는 기억해 둔 테스트 주문으로 답한다 */
function idleNaver() {
  const all = memo();
  return {
    ...fakeNaver("PAYED", []),
    productOrders: async (ids) => ids.map((id) => {
      const orderId = id.replace(/-\d+$/, "");
      const o = all[orderId];
      return { order: { orderId }, productOrder: { productOrderId: id, productOrderStatus: o?.canceled ? "CANCELED" : "PAYED", placeOrderStatus: "NOT_YET" } };
    }),
  };
}

function orderDetails(orderId, o, status, extra = {}) {
  const payDate = o.paidAt;
  return [
    { order: { orderId, paymentDate: payDate }, productOrder: {
      productOrderId: `${orderId}-1`, productName: "사진으로 만드는 맞춤 블럭 키트 (리허설)", productOption: `형태·크기: ${o.option} / 주문 코드: ${o.code}`,
      quantity: 1, totalProductAmount: o.baseAmount, totalPaymentAmount: o.baseAmount + SHIPPING, deliveryFeeAmount: SHIPPING,
      productOrderStatus: status, placeOrderStatus: "NOT_YET", ...extra.productOrder }, ...extra.rest },
    { order: { orderId, paymentDate: payDate }, productOrder: {
      productOrderId: `${orderId}-2`, productName: "블럭 10개", productClass: "추가상품", quantity: o.qty, totalProductAmount: o.qty * PER_10_BLOCKS,
      totalPaymentAmount: o.qty * PER_10_BLOCKS, deliveryFeeAmount: SHIPPING, productOrderStatus: status, placeOrderStatus: "NOT_YET", ...extra.productOrder }, ...extra.rest },
  ];
}

async function run(changeType, details) {
  const r = await syncOnce({ naver: fakeNaver(changeType, details), brickrise, state: {}, log: (m) => log(`  ${m}`) });
  return r;
}

const [cmd, target, ...rest] = process.argv.slice(2);
const now = new Date();

if (cmd === "sync") {
  log("새 변경 없이 1회 조회 (발주확인 대기 주문 처리)");
  const r = await syncOnce({ naver: idleNaver(), brickrise, state: {}, log: (m) => log(`  ${m}`) });
  log(`\n발주확인 ${r.confirmed}건, 실패 ${r.failed}건`);
} else if (cmd === "pay") {
  const m = /^BR-(2D|3D)(05|10|15)-[A-Z0-9]{4}$/i.exec(target ?? "");
  if (!m) fail("주문 코드를 넣어 주세요. 예: node scripts/rehearsal.js pay BR-2D10-K7Q2 --qty 6");
  const size = Number(m[2]);
  const qty = Number(flag(rest, "--qty") ?? NaN);
  if (!Number.isInteger(qty) || qty < 0) fail("--qty에 '블럭 10개' 수량을 넣어 주세요 (주문 코드 화면에 나온 숫자). 예: --qty 6");
  const option = flag(rest, "--option") ?? `${m[1].toUpperCase() === "3D" ? "입체" : "평면"} ${size}cm`;
  const optSize = Number(/(5|10|15)\s*cm/.exec(option)?.[1] ?? size);
  const baseAmount = BASE[option.includes("입체") ? "입체" : "평면"][optSize];
  const amount = flag(rest, "--amount");
  const orderId = `TEST${now.toISOString().replace(/\D/g, "").slice(2, 14)}`;
  // --amount로 결제 금액을 바꾸면 기본 제작비를 조정해 금액 불일치를 만든다
  const o = { code: target.toUpperCase(), option, qty, baseAmount: amount ? Number(amount) - qty * PER_10_BLOCKS - SHIPPING : baseAmount, paidAt: now.toISOString() };
  log(`결제 완료 주문 보내기: ${orderId}\n  옵션 ${option}, 블럭 10개 × ${qty}, 결제 금액 ${(o.baseAmount + qty * PER_10_BLOCKS + SHIPPING).toLocaleString()}원`);
  remember(orderId, o);
  const r = await run("PAYED", orderDetails(orderId, o, "PAYED"));
  log(r.confirmed ? `\n통과 → 발주확인까지 완료. 관리자 화면 최근 검증에 "자동 · 발주확인"으로 보여요.` : `\n관리자 화면을 확인하세요 (불일치면 처리 대기에 올라가요).`);
  log(`다음 단계 예: node scripts/rehearsal.js ship ${orderId}  또는  cancel ${orderId}`);
} else if (["cancel", "ship", "deliver", "return"].includes(cmd)) {
  const o = memo()[target ?? ""];
  if (!o) fail(`테스트 주문번호를 찾지 못했어요: ${target ?? "(없음)"}. pay로 만든 TEST… 번호를 넣어 주세요.`);
  if (cmd === "cancel") {
    log(`발송 전 취소 요청 보내기: ${target}`);
    const r = await run("CLAIM_REQUESTED", orderDetails(target, o, "PAYED", {
      productOrder: { claimType: "CANCEL", claimStatus: "CANCEL_REQUEST" },
      rest: { currentClaim: { cancel: { cancelReason: "INTENT_CHANGED", cancelDetailedReason: "리허설: 마음이 바뀌었어요" } } },
    }));
    remember(target, { ...o, canceled: true });
    log(`\n취소 ${r.claimsSeen}건 처리. 작업지시서에 "작업하지 마세요" 경고가 떠요.`);
  } else if (cmd === "ship" || cmd === "deliver") {
    const delivered = cmd === "deliver";
    log(`${delivered ? "배송 완료" : "송장 등록(발송 처리)"} 보내기: ${target}`);
    const sent = o.sentAt ?? now.toISOString();
    remember(target, { ...o, sentAt: sent });
    const r = await run(delivered ? "DELIVERED" : "DISPATCHED", orderDetails(target, o, delivered ? "DELIVERED" : "DELIVERING", {
      rest: { delivery: { deliveryCompany: "CJGLS", trackingNumber: "000000000000", sendDate: sent, deliveredDate: delivered ? now.toISOString() : null } },
    }));
    log(`\n${r.shipmentsSeen}건 기록. 관리자 화면 상태가 "${delivered ? "배송 완료" : "발송 완료"}"로 바뀌어요.`);
  } else {
    const broken = rest[0] === "broken";
    log(`발송 후 반품 요청 보내기 (${broken ? "파손" : "단순 변심"}): ${target}`);
    const r = await run("CLAIM_REQUESTED", orderDetails(target, o, "DELIVERED", {
      productOrder: { claimType: "RETURN", claimStatus: "RETURN_REQUEST" },
      rest: { currentClaim: { return: { returnReason: broken ? "BROKEN" : "SIMPLE_INTENT_CHANGED", returnDetailedReason: broken ? "리허설: 블럭이 깨져 왔어요" : "리허설: 생각과 달라요" } } },
    }));
    log(`\n반품 ${r.claimsSeen}건 처리. ${broken ? "관리자 화면 '취소·반품·교환 요청'에 올라가요 (자동 처리 안 함)." : "단순 변심이라 자동 거부했어요."}`);
  }
} else {
  fail(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
}
