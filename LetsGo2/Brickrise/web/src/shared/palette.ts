/**
 * 컬러스토리 S06 정품디폼블럭 8mm 16색 세트 팔레트 (2026-12 결정, 이전 MYTOYS 39색에서 교체).
 * 번호·이름은 판매처 색상표 그대로. RGB는 판매처 상품 사진에서 측정한 임시 값이며
 * 흰색·회색·검정색은 사진의 색 틀어짐을 빼고 무채색으로 맞췄다. 실물 측정 후 교체할 것.
 * prototype/pal16.py와 같은 값·순서. 배열 순서가 모델 데이터에 저장되는 색상 인덱스이므로 순서를 바꾸지 말 것.
 */
export type PaletteColor = { no: string; name: string; rgb: readonly [number, number, number] };

export const PALETTE_ID = "colorstory-s06-16";

export const PALETTE: readonly PaletteColor[] = [
  { no: "01", name: "흰색", rgb: [234, 234, 228] },
  { no: "02", name: "빨강색", rgb: [193, 40, 24] },
  { no: "03", name: "주황색", rgb: [231, 104, 23] },
  { no: "04", name: "노랑색", rgb: [230, 209, 11] },
  { no: "05", name: "연두색", rgb: [117, 194, 7] },
  { no: "06", name: "검정색", rgb: [28, 28, 28] },
  { no: "07", name: "녹색", rgb: [1, 116, 39] },
  { no: "08", name: "하늘색", rgb: [18, 175, 204] },
  { no: "09", name: "연파랑색", rgb: [24, 78, 166] },
  { no: "10", name: "연보라색", rgb: [116, 76, 167] },
  { no: "11", name: "연핑크색", rgb: [233, 186, 193] },
  { no: "12", name: "갈색", rgb: [153, 85, 47] },
  { no: "13", name: "밤색", rgb: [60, 34, 27] },
  { no: "14", name: "회색", rgb: [122, 124, 122] },
  { no: "15", name: "연녹색", rgb: [34, 205, 67] },
  { no: "16", name: "살구색", rgb: [212, 173, 150] },
];

/** 자동 배색에 쓰는 색의 PALETTE 인덱스 (16색 세트는 전부 사용) */
export const AUTO_INDICES: readonly number[] = PALETTE.map((_, i) => i);

/** 무채색(흰·회·검정): 회색조 픽셀은 이 색들 중에서만 고른다 */
export const NEUTRAL_INDICES: ReadonlySet<number> = new Set(
  PALETTE.map((c, i) => (["흰색", "회색", "검정색"].includes(c.name) ? i : -1)).filter((i) => i >= 0),
);

/** 팔레트에 없는 인덱스(이전 39색 팔레트로 만든 시안 등)는 회색으로 표시 */
const UNKNOWN: PaletteColor = { no: "??", name: "알 수 없음", rgb: [150, 150, 150] };
export const paletteColor = (i: number): PaletteColor => PALETTE[i] ?? UNKNOWN;

export const rgbCss = (i: number, shade = 1) => {
  const [r, g, b] = paletteColor(i).rgb;
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * shade)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
};
