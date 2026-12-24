import Link from "next/link";
import { SampleView } from "@/components/customer/SampleView";
import { SHIPPING_FEE, won } from "@/shared/pricing";
import { TIER_INFO, TIERS } from "@/shared/tiers";

/** 네이버 스토어 상세페이지의 '내 브릭 만들기' 링크가 도착하는 첫 화면 */
export default function HomePage() {
  return (
    <main className="screen">
      <div className="view"><span className="ai">완성 예시</span><SampleView /></div>
      <h2>사진 한 장으로 만드는<br />나만의 블럭 키트</h2>
      <p className="lead">우리 집 강아지, 아끼는 물건을 사진으로 찍어 올리면 그 모양 그대로 조립할 수 있는 블럭 키트를 보내드립니다.</p>
      <div className="card">
        <div className="label">가격 (입체, 블럭값 포함)</div>
        <p style={{ margin: "4px 0 0" }}>
          {TIERS.map((t) => `${TIER_INFO[t].label} ${won(TIER_INFO[t].price)}`).join(" · ")}
          <br />+ 배송비 {won(SHIPPING_FEE)}. 블럭이 많을수록 크고 자세해요.
        </p>
      </div>
      <ul className="plain small">
        <li>구성품: 컬러스토리 정품 디폼블럭 8mm (8×8×5mm, 16색), 조립용 망치 1개, QR 조립 설명서 안내지. 브릭라이즈는 컬러스토리와 제휴 관계가 없습니다.</li>
        <li>맞춤 제작 상품이라 단순 변심 반품이 어렵습니다. 문의는 네이버 톡톡으로 받습니다.</li>
      </ul>
      <div className="spacer" />
      <Link className="btn" href="/make">내 브릭 만들기 →</Link>
    </main>
  );
}
