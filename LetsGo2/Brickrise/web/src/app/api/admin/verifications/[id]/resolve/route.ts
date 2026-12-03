import { NextResponse, type NextRequest } from "next/server";
import { getStore } from "@/server/db";

/** 처리 대기 건을 '처리 완료'로 닫기 (톡톡 안내·수동 발주확인을 마친 뒤) */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ok = await getStore().resolveVerification(id, new Date());
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "이미 처리됐거나 없는 항목이에요." }, { status: 404 });
}
