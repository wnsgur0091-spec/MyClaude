import { NextResponse, type NextRequest } from "next/server";
import { recordHeartbeat, type BridgeHeartbeat } from "@/server/bridge";
import { bridgeGuard } from "@/server/bridgeAuth";

/** naver-bridge → 조회 한 번 끝날 때마다 상태 보고 (관리자 화면 '마지막 동기화') */
export async function POST(req: NextRequest) {
  const denied = bridgeGuard(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => null)) as BridgeHeartbeat | null;
  if (!b || typeof b.ok !== "boolean") return NextResponse.json({ error: "ok 값이 필요합니다." }, { status: 400 });
  await recordHeartbeat({ ok: b.ok, ordersSeen: Number(b.ordersSeen) || 0, polledTo: b.polledTo, error: b.error ? String(b.error).slice(0, 500) : null, version: b.version,
    dryRun: typeof b.dryRun === "boolean" ? b.dryRun : undefined, lock: typeof b.lock === "boolean" ? b.lock : undefined });
  return NextResponse.json({ ok: true });
}
