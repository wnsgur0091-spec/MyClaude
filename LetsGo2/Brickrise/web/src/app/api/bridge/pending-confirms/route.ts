import { NextResponse, type NextRequest } from "next/server";
import { bridgeGuard } from "@/server/bridgeAuth";
import { pendingConfirms } from "@/server/bridge";

/** naver-bridge → 발주확인을 기다리는 주문 (관리자가 처리 대기에서 재검증한 주문 등) */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  return NextResponse.json({ items: await pendingConfirms() });
}
