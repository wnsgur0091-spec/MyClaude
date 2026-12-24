import type { Metadata } from "next";
import { MakeWizard } from "@/components/customer/MakeWizard";

export const metadata: Metadata = { title: "내 브릭 만들기 · 브릭라이즈" };

// 단계별 스토어 주소는 주문 코드 발급 때 서버가 실행 중 환경변수에서 읽어 준다 (src/server/storeUrls.ts)
export const dynamic = "force-dynamic";

export default function MakePage() {
  return <MakeWizard />;
}
