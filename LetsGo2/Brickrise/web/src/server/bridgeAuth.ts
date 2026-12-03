import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "./auth";

/**
 * 주문 연동 서버(naver-bridge) 전용 API 인증: Authorization: Bearer <BRIDGE_SECRET>.
 * 비밀값이 설정되지 않았으면 연동 API를 열지 않는다.
 */
export function bridgeGuard(req: NextRequest): NextResponse | null {
  const secret = process.env.BRIDGE_SECRET || "";
  if (secret.length < 24) return NextResponse.json({ error: "BRIDGE_SECRET(24자 이상)이 설정되지 않았습니다." }, { status: 503 });
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!timingSafeEqual(got, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return null;
}
