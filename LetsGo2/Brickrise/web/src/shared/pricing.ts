import type { ShapeType, SizeCm } from "./options";

/**
 * 판매가 (2026-12 결정: 컬러스토리 16색 세트 블럭 개당 약 7.47원 + 망치 1,500원 포함 원가 기준).
 * 평면도 생성형 AI(배경 제거·3D화·블럭화)를 거치므로 평면과 입체의 기본 제작비가 같다.
 * 네이버 결제 구조와 맞춘다: 옵션(형태·크기) = 기본 제작비, 추가상품 '블럭 10개' 수량 = ceil(블럭 수 / 10).
 */
export const BASE_PRICE: Record<ShapeType, Record<SizeCm, number>> = {
  flat: { 5: 16900, 10: 19900, 15: 23900 },
  solid: { 5: 17900, 10: 20900, 15: 24900 }, // 입체는 생성형 AI(3D) 비용으로 +1,000원 (2026-12)
};
/** 추가상품 '블럭 10개' 1개 가격 */
export const PRICE_PER_10_BLOCKS = 150;
/** 배송비 (고객 부담). 네이버 상품의 배송비 설정과 같게 맞출 것 */
export const SHIPPING_FEE = 3000;

export type Price = {
  base: number;
  blockCount: number;
  /** 추가상품 '블럭 10개' 수량 */
  blockQty: number;
  blocks: number;
  /** 상품 금액 = 기본 제작비 + 블럭 */
  productTotal: number;
  shipping: number;
  /** 결제 금액 = 상품 금액 + 배송비 */
  total: number;
};

export function calcPrice(type: ShapeType, size: SizeCm, blockCount: number, shipping = SHIPPING_FEE): Price {
  const base = BASE_PRICE[type][size];
  const blockQty = Math.ceil(blockCount / 10);
  const blocks = blockQty * PRICE_PER_10_BLOCKS;
  const productTotal = base + blocks;
  return { base, blockCount, blockQty, blocks, productTotal, shipping, total: productTotal + shipping };
}

export const won = (n: number) => n.toLocaleString("ko-KR") + "원";
