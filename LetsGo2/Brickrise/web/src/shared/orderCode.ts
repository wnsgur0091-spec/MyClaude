import type { ShapeType, SizeCm } from "./options";
import { parseSize } from "./options";
import { TIERS, type Tier } from "./tiers";

/** 헷갈리는 문자(I, O, 0, 1) 제외 */
export const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_VALID_DAYS = 7;
/**
 * 스마트스토어 '주문 코드' 입력칸 이름에 넣는 형식 예시: "주문 코드 (예: MD-1224-K7Q2)".
 * 주문 정보에 칸 이름과 입력값이 함께 오므로, 이 예시는 코드로 읽지 않고 발급도 하지 않는다.
 */
export const EXAMPLE_CODE = "MD-1224-K7Q2";

/**
 * 형식 (2026-12-24부터): MD-1224-K7Q2 = 단계(XS·SM·MD·LG·XL) - 발급일(월일, 한국 시간) - 무작위 4자리
 * 예전 형식 BR-3D10-K7Q2(형태·크기)도 계속 읽는다.
 */
const TIER_RE = new RegExp(`^(${TIERS.join("|")})-(\\d{4})-([${CODE_CHARS}]{4})$`);
const LEGACY_RE = new RegExp(`^BR-(2D|3D)(05|10|15)-([${CODE_CHARS}]{4})$`);
/** 주문 정보 같은 긴 글에서 코드 찾기 (새 형식·예전 형식) */
export const CODE_SEARCH_RE = new RegExp(`(?:\\b(?:${TIERS.join("|")})-?\\d{4}-?[${CODE_CHARS}]{4}\\b|BR-(?:2D|3D)(?:05|10|15)-[${CODE_CHARS}]{4})`, "gi");

const kstMMDD = (d: Date) => new Date(+d + 9 * 3600_000).toISOString().slice(5, 10).replace("-", "");

export function formatTierCode(tier: Tier, issuedAt: Date, random4: string) {
  return `${tier}-${kstMMDD(issuedAt)}-${random4}`;
}

/** 예전 형식 (테스트 데이터 호환용) */
export function formatCode(type: ShapeType, size: SizeCm, random4: string) {
  return `BR-${type === "solid" ? "3D" : "2D"}${String(size).padStart(2, "0")}-${random4}`;
}

export type ParsedCode = { code: string; tier: Tier | null; type: ShapeType | null; size: SizeCm | null };

export function parseCode(raw: string): ParsedCode | null {
  const code = normalizeCode(raw);
  const t = TIER_RE.exec(code);
  if (t) return { code, tier: t[1] as Tier, type: "solid", size: null };
  const m = LEGACY_RE.exec(code);
  if (!m) return null;
  const size = parseSize(m[2]);
  if (!size) return null;
  return { code, tier: null, type: m[1] === "3D" ? "solid" : "flat", size };
}

/** 대문자로, 공백 제거, 하이픈을 빼고 입력한 새 형식(MD1224K7Q2)은 하이픈을 넣어 준다 */
export function normalizeCode(raw: string) {
  const s = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const m = new RegExp(`^(${TIERS.join("|")})-?(\\d{4})-?([A-Z0-9]{4})$`).exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s;
}
