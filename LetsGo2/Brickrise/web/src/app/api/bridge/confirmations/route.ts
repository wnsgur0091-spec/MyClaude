import { NextResponse, type NextRequest } from "next/server";
import { recordConfirmations, type ConfirmReport } from "@/server/bridge";
import { bridgeGuard } from "@/server/bridgeAuth";

/** naver-bridge → 발주확인 결과 기록 */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { results?: unknown } | null;
  const results = Array.isArray(body?.results) ? (body!.results as ConfirmReport[]) : null;
  if (!results || results.some((r) => typeof r?.verificationId !== "string" || typeof r.ok !== "boolean"))
    return NextResponse.json({ error: "results 형식이 올바르지 않습니다." }, { status: 400 });
  await recordConfirmations(results);
  return NextResponse.json({ ok: true });
}
