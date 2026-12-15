import { NextResponse, type NextRequest } from "next/server";
import { setBridgeControl } from "@/server/bridge";

/** 관리자 화면 '자동 처리' 스위치 켜기·끄기 (연동 서버가 다음 조회 때, 최대 1분 안에 적용) */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { autoProcess?: unknown } | null;
  if (typeof b?.autoProcess !== "boolean") return NextResponse.json({ error: "autoProcess 값이 필요합니다." }, { status: 400 });
  await setBridgeControl(b.autoProcess);
  return NextResponse.json({ ok: true, autoProcess: b.autoProcess });
}
