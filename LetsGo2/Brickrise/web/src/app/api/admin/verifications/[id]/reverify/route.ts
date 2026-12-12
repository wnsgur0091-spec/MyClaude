import { NextResponse, type NextRequest } from "next/server";
import { reverifyWithCode, ReverifyError } from "@/server/candidates";

/** 처리 대기(코드 문제) 건을 바른 코드로 다시 검증. 결제 내용은 그대로, 코드만 바꾼다 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string" || !body.code.trim()) return NextResponse.json({ error: "주문 코드를 입력해 주세요." }, { status: 400 });
  try {
    const v = await reverifyWithCode(id, body.code);
    return NextResponse.json({ passed: v.passed, code: v.code, source: v.source, checks: v.checks });
  } catch (e) {
    if (e instanceof ReverifyError) return NextResponse.json({ error: e.message }, { status: 409 });
    throw e;
  }
}
