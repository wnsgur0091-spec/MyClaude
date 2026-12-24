import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, sessionSecret, verifyAdminToken } from "@/server/auth";

/**
 * 예전 주소(brickrise)로 들어온 화면 요청은 새 주소(brickrize)로 넘긴다 (2026-12-24).
 * API(/api/…)는 넘기지 않는다: 주문 연동 서버가 예전 주소로 부르고 있어도 끊기지 않게
 * (다른 주소로 넘기면 fetch가 인증 헤더를 빼고 따라가서 401이 된다).
 */
const OLD_HOST = "brickrise.vercel.app";
const NEW_ORIGIN = "https://brickrize.vercel.app";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (req.headers.get("host") === OLD_HOST && !pathname.startsWith("/api/"))
    return NextResponse.redirect(`${NEW_ORIGIN}${pathname}${search}`, 308);

  if (!pathname.startsWith("/admin") && !pathname.startsWith("/api/admin")) return NextResponse.next();
  return adminGuard(req);
}

/** 관리자 화면·관리자 API는 로그인한 운영자만 */
async function adminGuard(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/admin/login" || pathname === "/api/admin/login") return NextResponse.next();
  const ok = await verifyAdminToken(sessionSecret(), req.cookies.get(ADMIN_COOKIE)?.value);
  if (ok) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/admin/login";
  url.search = "";
  return NextResponse.redirect(url);
}

// 정적 파일(_next/static 등)은 제외하고 모든 경로
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
