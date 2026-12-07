import { NextResponse, type NextRequest } from "next/server";
import { bridgeGuard } from "@/server/bridgeAuth";
import { recordClaimResults, type ClaimResult } from "@/server/claims";

/** naver-bridge → 취소 승인·반품 거부 처리 결과 */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { results?: unknown } | null;
  const results = Array.isArray(body?.results) ? (body!.results as ClaimResult[]) : null;
  if (!results || results.some((r) => typeof r?.claimId !== "string" || typeof r.ok !== "boolean"))
    return NextResponse.json({ error: "results 형식이 올바르지 않습니다." }, { status: 400 });
  await recordClaimResults(results);
  return NextResponse.json({ ok: true });
}
