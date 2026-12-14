import type { Metadata } from "next";
import { MakeWizard } from "@/components/customer/MakeWizard";

export const metadata: Metadata = { title: "내 브릭 만들기 · 브릭라이즈" };

// 스토어 주소를 빌드 때가 아니라 요청 때 읽는다. 환경변수를 바꾼 뒤 다시 빌드하지 않아도 반영되도록.
export const dynamic = "force-dynamic";

/** process.env.NEXT_PUBLIC_*는 빌드 때 값으로 박히므로, 이름을 변수로 넘겨 실행 중 값을 읽는다 */
function storeUrl() {
  const key = "NEXT_PUBLIC_NAVER_STORE_URL";
  const v = (process.env[key] || "").trim();
  return /^https:\/\/(smartstore|m\.smartstore)\.naver\.com\//.test(v) ? v : "";
}

export default function MakePage() {
  return <MakeWizard naverStoreUrl={storeUrl()} />;
}
