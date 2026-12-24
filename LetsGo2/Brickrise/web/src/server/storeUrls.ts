import "server-only";
import { parseTier, type Tier } from "@/shared/tiers";

const NAVER = /^https:\/\/(m\.)?smartstore\.naver\.com\//;

/**
 * 단계별 스마트스토어 상품 주소. Vercel 환경변수를 바꾼 뒤에는 Redeploy해야 반영된다.
 * NAVER_STORE_URLS = "XS=https://smartstore.naver.com/…/products/1,SM=…,MD=…,LG=…,XL=…"
 * 단계 주소가 없으면 빈 값(화면에 '스토어에서 상품을 찾아 결제' 안내). 예전 단일 상품(옵션형)으로 보내면
 * 상품 이름에 단계가 없어 결제 후 '상품 불일치'가 되므로 대신 쓰지 않는다.
 * 예전 형식 코드(tier 없음)만 NEXT_PUBLIC_NAVER_STORE_URL(예전 상품 주소)을 쓴다.
 */
export function storeUrlFor(tier: Tier | null): string {
  const map = new Map<Tier, string>();
  for (const part of (process.env["NAVER_STORE_URLS"] ?? "").split(/[,\s]+/)) {
    const i = part.indexOf("=");
    const t = parseTier(part.slice(0, i).trim().toUpperCase());
    const url = part.slice(i + 1).trim();
    if (t && NAVER.test(url)) map.set(t, url);
  }
  const fallback = (process.env["NEXT_PUBLIC_NAVER_STORE_URL"] ?? "").trim();
  if (tier) return map.get(tier) ?? "";
  return NAVER.test(fallback) ? fallback : "";
}
