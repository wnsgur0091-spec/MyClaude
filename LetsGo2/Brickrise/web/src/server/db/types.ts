import type { BrickModel } from "@/shared/model";
import type { ShapeType, SizeCm } from "@/shared/options";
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
  size: SizeCm;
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

export interface Store {
  saveConsent(c: ConsentRecord): Promise<void>;
  getLatestConsent(deviceId: string): Promise<ConsentRecord | null>;

  createDraft(d: Draft): Promise<void>;
  getDraft(id: string): Promise<Draft | null>;
  findReusableDraft(deviceId: string, photoHash: string, type: ShapeType, size: SizeCm): Promise<Draft | null>;

  /** 코드가 이미 있으면 false */
  createOrderCode(oc: OrderCode): Promise<boolean>;
  getOrderCode(code: string): Promise<OrderCode | null>;
  findActiveCodeForDraft(draftId: string, now: Date): Promise<OrderCode | null>;
  /** 아직 안 쓴 코드만 사용 처리. 이미 쓰였으면 false */
  markCodeUsed(code: string, orderId: string, at: Date): Promise<boolean>;
  listOrderCodes(limit: number): Promise<OrderCode[]>;

  saveVerification(v: OrderVerification): Promise<void>;
  listVerifications(limit: number): Promise<OrderVerification[]>;
  getVerification(id: string): Promise<OrderVerification | null>;
  /** 주문 연동 서버가 이미 보낸 네이버 주문인지 (중복 처리 방지) */
  findBridgeVerification(naverOrderNo: string): Promise<OrderVerification | null>;
  updateConfirm(id: string, status: ConfirmStatus, error: string | null): Promise<void>;
  resolveVerification(id: string, at: Date): Promise<boolean>;
  /** 처리 대기: 불일치·코드 없음(미해결) + 발주확인 실패 */
  listPending(limit: number): Promise<OrderVerification[]>;
  countVerificationsSince(since: Date): Promise<number>;

  /** 작은 상태 값 저장 (주문 연동 서버 마지막 동기화 등) */
  getState<T = unknown>(key: string): Promise<{ value: T; updatedAt: Date } | null>;
  setState(key: string, value: unknown): Promise<void>;

  getQuotaCounts(keys: string[], day: string): Promise<Record<string, number>>;
  incrementQuota(keys: string[], day: string): Promise<void>;
}
