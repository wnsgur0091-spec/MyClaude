/**
 * 입체 키트 단계 (2026-12-24 결정). 단계 = 블럭 수 상한. 스마트스토어에 단계마다 상품 1개(옵션 없음, 주문 코드 입력칸만).
 * 가격은 임시(블럭을 상한까지 써도 실수익률 약 30% 이상), 배송비 3,000원 별도.
 */
export type Tier = "XS" | "SM" | "MD" | "LG" | "XL";
export const TIERS: readonly Tier[] = ["XS", "SM", "MD", "LG", "XL"];

export const TIER_INFO: Record<Tier, { label: string; maxBlocks: number; price: number }> = {
  XS: { label: "초소형", maxBlocks: 100, price: 17900 },
  SM: { label: "소형", maxBlocks: 500, price: 22900 },
  MD: { label: "중형", maxBlocks: 800, price: 27900 },
  LG: { label: "대형", maxBlocks: 1500, price: 36900 },
  XL: { label: "초대형", maxBlocks: 2500, price: 49900 },
};

export const tierLabel = (t: Tier) => TIER_INFO[t].label;

export function parseTier(v: unknown): Tier | null {
  return typeof v === "string" && (TIERS as readonly string[]).includes(v) ? (v as Tier) : null;
}

/**
 * 스마트스토어 상품 이름에서 단계 찾기. '[중형]'처럼 대괄호 표기를 우선하고,
 * 없으면 '초소형'·'초대형'을 '소형'·'대형'보다 먼저 찾는다.
 */
export function tierFromText(text: string): Tier | null {
  const bracket = /\[(초소형|소형|중형|대형|초대형)\]/.exec(text);
  const label = bracket?.[1] ?? ["초소형", "초대형", "소형", "중형", "대형"].find((l) => text.includes(l));
  return label ? TIERS.find((t) => TIER_INFO[t].label === label) ?? null : null;
}
