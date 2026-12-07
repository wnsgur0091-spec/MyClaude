import { NextResponse, type NextRequest } from "next/server";
import { getStore } from "@/server/db";

/** 처리 대기의 취소·반품·교환 건을 '처리 완료'로 닫기 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ok = await getStore().resolveClaim((await params).id, new Date());
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "이미 처리됐거나 없는 항목이에요." }, { status: 404 });
}
