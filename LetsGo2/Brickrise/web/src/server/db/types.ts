import type { BrickModel } from "@/shared/model";
import type { ShapeType, SizeCm } from "@/shared/options";
import type { Tier } from "@/shared/tiers";
import type { ConsentAnswers } from "@/shared/consent";

export type ConsentRecord = {
  id: string;
  deviceId: string;
  termsVersion: string;
  answers: ConsentAnswers;
  ipHash: string;
  createdAt: Date;
};

/** 결제 금액 = 상품 금액 + 배송비 */
export const paymentTotal = (oc: Pick<OrderCode, "productTotal" | "shippingFee">) => oc.productTotal + oc.shippingFee;

export type Draft = {
  id: string;
  deviceId: string;
  type: ShapeType;
  /** 단계 시안은 대략 크기를 5·10·15에 맞춘 값 (DB 호환용) */
  size: SizeCm;
  /** 입체 단계 (2026-12-24부터). 예전 시안은 null */
  tier: Tier | null;
  photoHash: string;
  photoKey: string | null;
  generator: string;
  isMock: boolean;
  model: BrickModel;
  blockCount: number;
  colorCount: number;
  /** 상품 금액 (배송비 제외) */
  productTotal: number;
  createdAt: Date;
};

export type OrderCode = {
  code: string;
  draftId: string;
  type: ShapeType;
  size: SizeCm;
  /** 입체 단계 (새 코드). 예전 코드는 null */
  tier: Tier | null;
  blockCount: number;
  blockQty: number;
  /** 상품 금액 (배송비 제외) */
  productTotal: number;
  shippingFee: number;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  orderId: string | null;
};

export type CheckResult = { key: "code" | "opt" | "qty" | "amt"; ok: boolean; title: string; message: string };

export type OrderVerification = {
  id: string;
  code: string;
  naverOrderNo: string;
  paidType: ShapeType;
  paidSize: SizeCm;
  /** 결제한 상품의 단계 (스마트스토어 상품 이름에서). 예전 옵션 상품이면 null */
  paidTier: Tier | null;
  paidQty: number;
  paidAmount: number;
  passed: boolean;
  checks: CheckResult[];
  createdAt: Date;
  /** manual: 관리자가 화면에서 입력 / bridge: 주문 연동 서버(naver-bridge)가 전달 */
  source: VerificationSource;
  /** 네이버 상품주문번호 (발주확인 대상). 수동 검증은 빈 배열 */
  naverProductOrderIds: string[];
  confirmStatus: ConfirmStatus;
  confirmError: string | null;
  /** 처리 대기에서 관리자가 '처리 완료'로 닫은 시각 */
  resolvedAt: Date | null;
};

export type VerificationSource = "manual" | "bridge";
/**
 * 발주확인 상태
 * - manual: 수동 검증 → 관리자가 판매자센터에서 직접 발주확인
 * - pending: 자동 검증 통과, 주문 연동 서버의 발주확인 대기
 * - confirmed: 발주확인 완료 (고객 화면 '상품준비중')
 * - failed: 발주확인 실패 → 처리 대기
 * - not_needed: 검증 불일치라 발주확인 안 함 → 처리 대기
 */
export type ConfirmStatus = "manual" | "pending" | "confirmed" | "failed" | "not_needed";

/**
 * 네이버 클레임(취소·반품·교환 요청) 기록. 주문 연동 서버가 전달하고, 브릭라이즈 환불 규칙으로 처리 방식을 정한다.
 * action: approve_cancel(발송 전 취소 자동 승인) / reject_return(발송 후 단순 변심 반품 자동 거부) / manual(관리자 판단) / none(기록만)
 */
export type ClaimAction = "approve_cancel" | "reject_return" | "manual" | "none";
export type ClaimActionStatus = "pending" | "done" | "failed" | "manual" | "info";
export type OrderClaim = {
  id: string;
  naverOrderNo: string;
  productOrderId: string;
  claimType: string;
  claimStatus: string;
  reason: string | null;
  detail: string | null;
  action: ClaimAction;
  actionStatus: ClaimActionStatus;
  actionError: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
};

/** 발송 정보 (판매자센터 송장 등록 → 주문 연동 서버가 전달) */
export type OrderShipment = {
  productOrderId: string;
  naverOrderNo: string;
  /** 네이버 택배사 코드 (CJGLS 등) */
  deliveryCompany: string | null;
  trackingNumber: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  updatedAt: Date;
};

export interface Store {
  saveConsent(c: ConsentRecord): Promise<void>;
  getLatestConsent(deviceId: string): Promise<ConsentRecord | null>;

  createDraft(d: Draft): Promise<void>;
  getDraft(id: string): Promise<Draft | null>;
  findReusableDraft(deviceId: string, photoHash: string, type: ShapeType, size: SizeCm, tier: Tier | null): Promise<Draft | null>;

  /** 코드가 이미 있으면 false */
  createOrderCode(oc: OrderCode): Promise<boolean>;
  getOrderCode(code: string): Promise<OrderCode | null>;
  findActiveCodeForDraft(draftId: string, now: Date): Promise<OrderCode | null>;
  /** 아직 안 쓴 코드만 사용 처리. 이미 쓰였으면 false */
  markCodeUsed(code: string, orderId: string, at: Date): Promise<boolean>;
  listOrderCodes(limit: number): Promise<OrderCode[]>;
  /** from~to 사이에 발급되고 아직 쓰이지 않은 코드 (코드 오타 후보 찾기) */
  listUnusedCodes(from: Date, to: Date, limit: number): Promise<OrderCode[]>;

  saveVerification(v: OrderVerification): Promise<void>;
  listVerifications(limit: number): Promise<OrderVerification[]>;
  getVerification(id: string): Promise<OrderVerification | null>;
  /** 주문 연동 서버가 이미 보낸 네이버 주문인지 (중복 처리 방지) */
  findBridgeVerification(naverOrderNo: string): Promise<OrderVerification | null>;
  updateConfirm(id: string, status: ConfirmStatus, error: string | null): Promise<void>;
  resolveVerification(id: string, at: Date): Promise<boolean>;
  /** 처리 대기: 불일치·코드 없음(미해결) + 발주확인 실패 */
  listPending(limit: number): Promise<OrderVerification[]>;
  /** 연동 서버가 발주확인해야 할 검증 (자동·통과·발주확인 대기, 처리 대기 재검증 포함) */
  listPendingConfirms(since: Date, limit: number): Promise<OrderVerification[]>;
  countVerificationsSince(since: Date): Promise<number>;

  /** 같은 상품주문·같은 클레임 상태는 한 번만 저장. 이미 있으면 기존 것을 돌려준다 */
  upsertClaim(c: OrderClaim): Promise<{ claim: OrderClaim; created: boolean }>;
  updateClaimAction(id: string, status: ClaimActionStatus, error: string | null): Promise<void>;
  /** 처리 대기: 관리자 판단이 필요하거나 자동 처리가 실패한 클레임 */
  listOpenClaims(limit: number): Promise<OrderClaim[]>;
  resolveClaim(id: string, at: Date): Promise<boolean>;
  listClaimsForOrder(naverOrderNo: string): Promise<OrderClaim[]>;

  upsertShipment(s: OrderShipment): Promise<void>;
  listShipmentsForOrders(naverOrderNos: string[]): Promise<OrderShipment[]>;
  /** 검증을 통과했는데 cutoff 전에 검증된 뒤로 아직 발송되지 않은 주문 (취소된 주문 제외) */
  listOverdueDispatch(cutoff: Date, limit: number): Promise<OrderVerification[]>;

  /** 작은 상태 값 저장 (주문 연동 서버 마지막 동기화 등) */
  getState<T = unknown>(key: string): Promise<{ value: T; updatedAt: Date } | null>;
  setState(key: string, value: unknown): Promise<void>;

  getQuotaCounts(keys: string[], day: string): Promise<Record<string, number>>;
  incrementQuota(keys: string[], day: string): Promise<void>;
}
