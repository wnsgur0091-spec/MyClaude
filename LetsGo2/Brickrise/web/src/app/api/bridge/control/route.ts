import { NextResponse, type NextRequest } from "next/server";
import { getBridgeControl } from "@/server/bridge";
import { bridgeGuard } from "@/server/bridgeAuth";

/** naver-bridge → 조회할 때마다 관리자 '자동 처리' 스위치 상태를 읽어 간다 */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  return NextResponse.json(await getBridgeControl());
}
