import "server-only";
import { getStore, type OrderShipment } from "./db";

/** 상세페이지·FAQ에 약속한 발송 기한: 결제 확인 후 2~5일 */
export const DISPATCH_DUE_DAYS = 5;
/** 기한 하루 전부터 처리 대기에 경고 */
export const DISPATCH_WARN_DAYS = DISPATCH_DUE_DAYS - 1;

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
