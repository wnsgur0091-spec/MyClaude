import { NextResponse, type NextRequest } from "next/server";
import { bridgeGuard } from "@/server/bridgeAuth";
import { processBridgeShipments, type BridgeShipment } from "@/server/shipments";

/** naver-bridge → 발송 처리(송장 등록)·구매 확정 시 택배 정보 전달 */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { shipments?: unknown } | null;
  const list = Array.isArray(body?.shipments) ? (body!.shipments as BridgeShipment[]) : null;
  if (!list || list.length > 300 || list.some((s) => typeof s?.orderId !== "string" || typeof s.productOrderId !== "string"))
    return NextResponse.json({ error: "shipments 형식이 올바르지 않습니다." }, { status: 400 });
  await processBridgeShipments(list);
  return NextResponse.json({ ok: true });
}
