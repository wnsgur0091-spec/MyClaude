import "server-only";
import { getStore, type OrderShipment } from "./db";

import { addBusinessDays, businessDaysBetween } from "@/shared/businessDays";

/** 발송 기한: 결제(검증) 후 영업일 5일 (스마트스토어 발송기한 설정과 같음, 주말·공휴일 제외) */
export const DISPATCH_DUE_BUSINESS_DAYS = 5;
/** 기한 하루 전 영업일부터 처리 대기에 경고 */
export const DISPATCH_WARN_BUSINESS_DAYS = DISPATCH_DUE_BUSINESS_DAYS - 1;

/**
 * 발송 기한 상태. 마감일(영업일 5일째) 하루 전 영업일부터 경고한다.
 * @returns null이면 아직 경고할 때가 아님
 */
export function dispatchDeadline(paidAt: Date, now = new Date()) {
  const dueDay = addBusinessDays(paidAt, DISPATCH_DUE_BUSINESS_DAYS); // 마감일 0시 (KST), 그날 끝까지 발송
  const warnFrom = addBusinessDays(paidAt, DISPATCH_WARN_BUSINESS_DAYS);
  if (+now < +warnFrom) return null;
  const dueEnd = new Date(+dueDay + 86400_000);
  if (+now < +dueDay) return { label: "D-1", dueDay, late: false };
  if (+now < +dueEnd) return { label: "오늘 마감", dueDay, late: false };
  const over = businessDaysBetween(dueDay, now);
  return { label: `영업일 ${Math.max(1, over)}일 초과`, dueDay, late: true };
}

/** 경고할 주문만: 넓게 가져와서(달력 4일 전 이전 검증) 영업일 기준으로 거른다 */
export async function listDispatchWarnings(now = new Date()) {
  const rows = await getStore().listOverdueDispatch(new Date(+now - DISPATCH_WARN_BUSINESS_DAYS * 86400_000), 200);
  return rows.flatMap((v) => {
    const d = dispatchDeadline(v.createdAt, now);
    return d ? [{ v, d }] : [];
  }).slice(0, 50);
}

/** 자주 쓰는 택배사 (네이버 택배사 코드). 목록에 없으면 코드를 그대로 표시 */
const CARRIERS: Record<string, string> = {
  CJGLS: "CJ대한통운", HYUNDAI: "롯데택배", HANJIN: "한진택배", KGB: "로젠택배", EPOST: "우체국택배",
  CUPARCEL: "CU편의점택배", CVSNET: "GS Postbox 택배", KDEXP: "경동택배", DAESIN: "대신택배", ILYANG: "일양로지스",
};
export const carrierName = (code: string | null) => (code ? CARRIERS[code] ?? code : "택배사 미상");

export type BridgeShipment = {
  orderId: string;
  productOrderId: string;
  deliveryCompany?: string | null;
  trackingNumber?: string | null;
  sendDate?: string | null;
  deliveredDate?: string | null;
};

const toDate = (v?: string | null) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);

/** 주문 연동 서버 → 발송(송장 등록)·배송 완료 정보 기록 */
export async function processBridgeShipments(list: BridgeShipment[]) {
  const store = getStore();
  for (const s of list) {
    await store.upsertShipment({
      productOrderId: s.productOrderId, naverOrderNo: s.orderId, deliveryCompany: s.deliveryCompany ?? null,
      trackingNumber: s.trackingNumber ?? null, sentAt: toDate(s.sendDate), deliveredAt: toDate(s.deliveredDate), updatedAt: new Date(),
    });
  }
}

/** 한 주문의 발송 요약 (여러 상품주문 중 송장이 있는 것) */
export function summarizeShipment(list: OrderShipment[]): { label: string; delivered: boolean; at: Date | null; carrier: string; tracking: string | null } | null {
  const s = list.find((x) => x.trackingNumber) ?? list[0];
  if (!s) return null;
  const delivered = list.some((x) => x.deliveredAt);
  return { label: delivered ? "배송 완료" : "발송 완료", delivered, at: s.deliveredAt ?? s.sentAt, carrier: carrierName(s.deliveryCompany), tracking: s.trackingNumber };
}
