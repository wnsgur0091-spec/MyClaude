import { NextResponse, type NextRequest } from "next/server";
import { verifyOrder } from "@/server/orderCodes";
import { parseShape, parseSize } from "@/shared/options";
import { parseTier } from "@/shared/tiers";

/** 결제 후 주문 검증 (운영자가 판매자센터의 주문 정보를 입력) */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // 새 상품: tier(XS~XL). 예전 옵션 상품: type·size
  const tier = parseTier(b?.tier);
  const type = tier ? "solid" : parseShape(b?.type), size = tier ? 10 : parseSize(b?.size);
  const amount = Number(b?.amount);
  if (!b || !type || !size || !Number.isInteger(amount) || amount < 0)
    return NextResponse.json({ error: "상품과 금액을 확인해 주세요." }, { status: 400 });
  const qty = 0; // 정찰제: 블럭 수량 결제 없음
  const v = await verifyOrder({
    code: String(b.code ?? ""), naverOrderNo: String(b.naverOrderNo ?? ""), tier, type, size, qty, amount,
  });
  return NextResponse.json(v);
}
