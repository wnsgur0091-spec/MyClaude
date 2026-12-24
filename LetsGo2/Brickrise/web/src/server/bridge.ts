import "server-only";
import { parseSize, parseShape, type ShapeType, type SizeCm } from "@/shared/options";
import { CODE_SEARCH_RE, EXAMPLE_CODE, normalizeCode, parseCode } from "@/shared/orderCode";
import { tierFromText } from "@/shared/tiers";
import { getStore, type OrderVerification } from "./db";
import { verifyOrder, type PaidInfo } from "./orderCodes";
import { newId } from "./ids";

/**
 * 주문 연동 서버(naver-bridge)와 주고받는 형식.
 * naver-bridge는 커머스 API 응답을 거의 그대로 넘기고, 브릭라이즈 규칙(옵션 이름, 추가상품, 주문 코드)은 여기서 해석한다.
 */
export type BridgeItem = {
  productOrderId: string;
  productName?: string;
  /** 상품 옵션 문구. 직접입력형 옵션 '주문 코드'가 들어 있음 (예: "주문 코드 (XX-XXXX-XXXX): MD-1224-K7Q2"). 예전 상품은 형태·크기 옵션도 함께 */
  productOption?: string;
  /** 일반/추가 상품 구분 */
  productClass?: string;
  quantity?: number;
  /** 할인 적용 전 주문 금액 */
  totalProductAmount?: number;
  /** 할인 적용 후 결제 금액 */
  totalPaymentAmount?: number;
  deliveryFeeAmount?: number;
  shippingMemo?: string;
  placeOrderStatus?: string;
};
export type BridgeOrder = { orderId: string; paidAt?: string; items: BridgeItem[] };

export type BridgeDecision = {
  orderId: string;
  verificationId: string;
  passed: boolean;
  /** 발주확인할 상품주문번호 (통과했고 아직 발주확인 전일 때만) */
  confirmProductOrderIds: string[];
  /** 불일치·오류 사유 (관리자 화면 처리 대기에 표시) */
  reason: string | null;
};

const ADDON_NAME = "블럭 10개";
const OPTION_RE = /(평면|입체)\s*(5|10|15)\s*cm/;

const isAddon = (it: BridgeItem) => (it.productName ?? "").includes(ADDON_NAME) || /추가/.test(it.productClass ?? "");

/**
 * 주문 정보 글에서 주문 코드 찾기. 입력칸 이름에 형식 예시(예: 'MD-1224-K7Q2')를 넣어도 되도록,
 * 칸 이름의 예시(EXAMPLE_CODE)는 빼고, 옵션 글·배송 메모에서 찾은 코드 중 마지막 것(고객이 입력한 값)을 쓴다.
 */
export function findCode(texts: string[]): string {
  const found = texts.flatMap((t) => [...t.matchAll(CODE_SEARCH_RE)].map((m) => normalizeCode(m[0])));
  return found.filter((c) => c !== EXAMPLE_CODE && parseCode(c)).at(-1) ?? "";
}

/** 네이버 주문 1건(같은 orderId의 상품주문들) → 주문 검증 입력값 */
export function parseBridgeOrder(o: BridgeOrder): { paid: PaidInfo | null; reason: string | null; productOrderIds: string[] } {
  const productOrderIds = o.items.map((i) => i.productOrderId);
  const main = o.items.find((i) => !isAddon(i));
  const code = findCode(o.items.flatMap((i) => [i.productOption ?? "", i.shippingMemo ?? ""]));
  if (!main) return { paid: null, reason: "본 상품이 없는 주문", productOrderIds };

  // 결제 금액: 할인 전 금액 기준 (네이버 쿠폰 등 할인은 판매가 검증과 무관). 배송비는 묶음당 한 번
  const qty = o.items.filter(isAddon).reduce((n, i) => n + (i.quantity ?? 0), 0);
  const goods = o.items.reduce((n, i) => n + (i.totalProductAmount ?? i.totalPaymentAmount ?? 0), 0);
  const delivery = Math.max(0, ...o.items.map((i) => i.deliveryFeeAmount ?? 0));
  const amount = goods + delivery;

  // 새 상품 (2026-12-24): 상품 이름의 단계 '[중형]'
  const tier = tierFromText(main.productName ?? "");
  if (tier) return { paid: { code, naverOrderNo: o.orderId, tier, type: "solid", size: 10, qty, amount }, reason: null, productOrderIds };

  // 예전 상품: 형태·크기 옵션
  const opt = OPTION_RE.exec(main.productOption ?? "");
  const type: ShapeType | null = opt ? parseShape(opt[1] === "평면" ? "flat" : "solid") : null;
  const size: SizeCm | null = opt ? parseSize(opt[2]) : null;
  if (!type || !size)
    return { paid: null, reason: `상품 이름에서 단계를, 옵션에서 형태·크기를 찾지 못함: "${main.productName ?? ""}" / "${main.productOption ?? ""}"`, productOrderIds };
  return { paid: { code, naverOrderNo: o.orderId, tier: null, type, size, qty, amount }, reason: null, productOrderIds };
}

/** 옵션을 읽지 못한 주문: 검증 없이 처리 대기로 남긴다 */
async function saveUnreadable(o: BridgeOrder, productOrderIds: string[], reason: string): Promise<OrderVerification> {
  const v: OrderVerification = {
    id: newId(), code: findCode(o.items.flatMap((i) => [i.productOption ?? "", i.shippingMemo ?? ""])),
    naverOrderNo: o.orderId, paidType: "flat", paidSize: 10, paidTier: null, paidQty: 0, paidAmount: 0, passed: false,
    checks: [{ key: "opt", ok: false, title: "주문 내용 해석 실패", message: `${reason}. 판매자센터에서 주문을 확인해 수동으로 검증해 주세요.` }],
    createdAt: new Date(), source: "bridge", naverProductOrderIds: productOrderIds, confirmStatus: "not_needed", confirmError: null, resolvedAt: null,
  };
  await getStore().saveVerification(v);
  return v;
}

const reasonOf = (v: OrderVerification) => (v.passed ? null : v.checks.find((c) => !c.ok)?.title ?? "불일치");

/** 주문 연동 서버가 보낸 주문들을 검증하고, 발주확인할 상품주문번호를 돌려준다. 같은 주문을 다시 보내도 안전 */
export async function processBridgeOrders(orders: BridgeOrder[]): Promise<BridgeDecision[]> {
  const store = getStore();
  const out: BridgeDecision[] = [];
  for (const o of orders) {
    const prev = await store.findBridgeVerification(o.orderId);
    if (prev) {
      out.push({
        orderId: o.orderId, verificationId: prev.id, passed: prev.passed,
        confirmProductOrderIds: prev.passed && (prev.confirmStatus === "pending" || prev.confirmStatus === "failed") ? prev.naverProductOrderIds : [],
        reason: reasonOf(prev),
      });
      continue;
    }
    const { paid, reason, productOrderIds } = parseBridgeOrder(o);
    const v = paid
      ? await verifyOrder(paid, { source: "bridge", naverProductOrderIds: productOrderIds })
      : await saveUnreadable(o, productOrderIds, reason ?? "주문 내용을 읽지 못함");
    out.push({
      orderId: o.orderId, verificationId: v.id, passed: v.passed,
      confirmProductOrderIds: v.passed && v.confirmStatus === "pending" ? v.naverProductOrderIds : [],
      reason: reason ?? reasonOf(v),
    });
  }
  return out;
}

export type ConfirmReport = { verificationId: string; ok: boolean; error?: string | null };

/** 주문 연동 서버의 발주확인 결과 기록 */
export async function recordConfirmations(reports: ConfirmReport[]) {
  const store = getStore();
  for (const r of reports) await store.updateConfirm(r.verificationId, r.ok ? "confirmed" : "failed", r.ok ? null : (r.error ?? "발주확인 실패"));
}

/**
 * 연동 서버가 발주확인해야 할 주문: 자동·통과·발주확인 대기 (최근 7일).
 * 관리자가 처리 대기에서 바른 코드로 재검증한 주문이 여기로 와서 자동 발주확인된다.
 */
export async function pendingConfirms() {
  const since = new Date(Date.now() - 7 * 86400_000);
  return (await getStore().listPendingConfirms(since, 50)).map((v) => ({
    verificationId: v.id, orderId: v.naverOrderNo, productOrderIds: v.naverProductOrderIds,
  }));
}

export type BridgeHeartbeat = {
  ok: boolean; ordersSeen?: number; polledTo?: string; error?: string | null; version?: string;
  /** 이번 조회에 실제 적용한 상태: true면 네이버에 쓰는 동작(발주확인·취소 승인·반품 거부)을 하지 않았음 */
  dryRun?: boolean;
  /** 연동 서버 .env DRY_RUN=1 (서버 잠금: 관리자 스위치와 관계없이 항상 꺼짐) */
  lock?: boolean;
};

/** 관리자 화면 '자동 처리' 스위치 (켜짐이어야 연동 서버가 네이버에 쓰는 동작을 한다). 기본값 꺼짐 */
export const BRIDGE_CONTROL_KEY = "bridge-control";
export type BridgeControl = { autoProcess: boolean; changedAt: string | null };

export async function getBridgeControl(): Promise<BridgeControl> {
  const s = await getStore().getState<BridgeControl>(BRIDGE_CONTROL_KEY);
  return { autoProcess: s?.value.autoProcess === true, changedAt: s?.value.changedAt ?? null };
}

export async function setBridgeControl(autoProcess: boolean) {
  await getStore().setState(BRIDGE_CONTROL_KEY, { autoProcess, changedAt: new Date().toISOString() } satisfies BridgeControl);
}
export const BRIDGE_STATE_KEY = "naver-bridge";

/** 주문 연동 서버가 조회를 마칠 때마다 보내는 신호 (관리자 화면 '마지막 동기화') */
export async function recordHeartbeat(h: BridgeHeartbeat) {
  const store = getStore();
  const prev = await store.getState<{ lastOkAt?: string }>(BRIDGE_STATE_KEY);
  const now = new Date().toISOString();
  await store.setState(BRIDGE_STATE_KEY, {
    lastSeenAt: now,
    lastOkAt: h.ok ? now : prev?.value.lastOkAt ?? null,
    lastError: h.ok ? null : (h.error ?? "알 수 없는 오류"),
    ordersSeen: h.ordersSeen ?? 0,
    polledTo: h.polledTo ?? null,
    version: h.version ?? null,
    dryRun: h.dryRun ?? null,
    lock: h.lock ?? null,
  });
}
