import { NextResponse, type NextRequest } from "next/server";
import { processBridgeOrders, type BridgeOrder } from "@/server/bridge";
import { bridgeGuard } from "@/server/bridgeAuth";

export const runtime = "nodejs";

/** naver-bridge → 결제 완료 주문 전달 → 검증 결과와 발주확인할 상품주문번호 응답 */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { orders?: unknown } | null;
  const orders = Array.isArray(body?.orders) ? (body!.orders as BridgeOrder[]) : null;
  if (!orders || orders.length > 300 || orders.some((o) => typeof o?.orderId !== "string" || !Array.isArray(o.items) || o.items.length === 0))
    return NextResponse.json({ error: "orders 형식이 올바르지 않습니다." }, { status: 400 });
  return NextResponse.json({ results: await processBridgeOrders(orders) });
}
