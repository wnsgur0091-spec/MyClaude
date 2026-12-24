import type { ShapeType, SizeCm } from "./options";
import { TIER_INFO, type Tier } from "./tiers";

/**
 * 2026-12-24부터 판매는 입체 5단계(`tiers.ts`, calcTierPrice). 아래 형태·크기 가격은 예전 시안·코드 표시용.
 * 판매가: 크기별 정찰제 (2026-12-14 결정). 블럭값은 기본 제작비에 포함되고, 시안의 블럭 수가 상한을 넘으면 시안을 만들지 않는다.
 * 스마트스토어는 추가상품을 필수로 만들 수 없어(고객이 빼고 결제하면 매번 검증 실패) 블럭 수량 결제를 없앴다.
 * 네이버 결제 구조: 옵션(형태·크기) = 기본 제작비, 배송비 3,000원. 결제 금액 = 기본 제작비 + 배송비.
 * 입체는 생성형 AI(3D) 비용으로 평면보다 1,000원 비싸다.
 */
export const BASE_PRICE: Record<ShapeType, Record<SizeCm, number>> = {
  flat: { 5: 16900, 10: 19900, 15: 23900 },
  solid: { 5: 17900, 10: 20900, 15: 24900 },
};

/**
 * 크기별 블럭 수 상한 (임시, 2026-12-14). 원가 기준으로 상한에서도 실수익률 약 25~39%가 남도록 잡았다.
 * 평면: 가로 칸 수 × 세로 1.5배까지. 입체: TRELLIS.2 샘플(게임 컨트롤러) 블럭화 67 / 298 / 829개를 넉넉히 담는 값.
 * 입체 상한은 AI 담당 팀원과 확정 후 교체.
 */
export const MAX_BLOCKS: Record<ShapeType, Record<SizeCm, number>> = {
  flat: { 5: 60, 10: 220, 15: 500 },
  solid: { 5: 150, 10: 500, 15: 900 },
};

/** 배송비 (고객 부담). 네이버 상품의 배송비 설정과 같게 맞출 것 */
export const SHIPPING_FEE = 3000;

export type Price = {
  base: number;
  blockCount: number;
  /** 상품 금액 = 기본 제작비 (블럭 포함) */
  productTotal: number;
  shipping: number;
  /** 결제 금액 = 상품 금액 + 배송비 */
  total: number;
};

export function calcPrice(type: ShapeType, size: SizeCm, blockCount: number, shipping = SHIPPING_FEE): Price {
  const base = BASE_PRICE[type][size];
  return { base, blockCount, productTotal: base, shipping, total: base + shipping };
}

/** 입체 단계 가격 (2026-12-24부터 판매 상품). 블럭값 포함 + 배송비 */
export function calcTierPrice(tier: Tier, blockCount: number, shipping = SHIPPING_FEE): Price {
  const base = TIER_INFO[tier].price;
  return { base, blockCount, productTotal: base, shipping, total: base + shipping };
}

export const won = (n: number) => n.toLocaleString("ko-KR") + "원";
