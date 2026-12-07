"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * 주문 연동 서버가 뒤에서 주문·취소·발송을 기록하므로 관리자 목록을 주기적으로 새로 그린다.
 * 탭이 보일 때만, 그리고 탭으로 돌아왔을 때 바로. 입력 중인 폼 값은 유지된다.
 */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") router.refresh(); };
    const id = window.setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [router, seconds]);
  return null;
}
