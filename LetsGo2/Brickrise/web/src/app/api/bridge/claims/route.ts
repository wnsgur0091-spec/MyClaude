import { NextResponse, type NextRequest } from "next/server";
import { bridgeGuard } from "@/server/bridgeAuth";
import { processBridgeClaims, type BridgeClaim } from "@/server/claims";

/** naver-bridge → 취소·반품·교환 요청 전달 → 자동 처리할 것(취소 승인·반품 거부) 응답 */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { claims?: unknown } | null;
  const claims = Array.isArray(body?.claims) ? (body!.claims as BridgeClaim[]) : null;
  if (!claims || claims.length > 300 || claims.some((c) => typeof c?.productOrderId !== "string" || typeof c.claimStatus !== "string" || typeof c.orderId !== "string"))
    return NextResponse.json({ error: "claims 형식이 올바르지 않습니다." }, { status: 400 });
  return NextResponse.json({ instructions: await processBridgeClaims(claims) });
}
