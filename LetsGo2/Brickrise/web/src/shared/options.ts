export type ShapeType = "flat" | "solid";
export type SizeCm = 5 | 10 | 15;

export const SHAPES: readonly ShapeType[] = ["flat", "solid"];
export const SIZES: readonly SizeCm[] = [5, 10, 15];

/** 크기(가로 기준) → 가로 칸 수. 블럭 한 칸 = 8mm */
export const CELLS: Record<SizeCm, number> = { 5: 6, 10: 12, 15: 18 };

export const shapeLabel = (t: ShapeType) => (t === "flat" ? "평면" : "입체");
export const optionLabel = (t: ShapeType, s: SizeCm) => `${shapeLabel(t)} ${s}cm`;

export function parseShape(v: unknown): ShapeType | null {
  return v === "flat" || v === "solid" ? v : null;
}
export function parseSize(v: unknown): SizeCm | null {
  const n = Number(v);
  return n === 5 || n === 10 || n === 15 ? n : null;
}

import { tierLabel, type Tier } from "./tiers";

/** 시안·코드·결제의 상품 이름: 새 단계(입체 중형) 또는 예전 형태·크기(입체 10cm) */
export function itemLabel(x: { tier?: Tier | null; type?: ShapeType | null; size?: SizeCm | null }) {
  if (x.tier) return `입체 ${tierLabel(x.tier)}`;
  return x.type && x.size ? optionLabel(x.type, x.size) : "-";
}

/** 단계 시안의 대략 크기(cm)를 예전 크기 칸(5·10·15)에 맞춘 값. DB 호환용 */
export const nearestSize = (cm: number): SizeCm => (cm < 7.5 ? 5 : cm < 12.5 ? 10 : 15);
