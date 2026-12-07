import { notFound } from "next/navigation";
import { BrickCanvas } from "@/components/BrickCanvas";
import { PrintButton } from "@/components/admin/PrintButton";
import { config } from "@/server/config";
import { getStore, paymentTotal } from "@/server/db";
import { cancelWarning } from "@/server/claims";
import { summarizeShipment } from "@/server/shipments";
import { colorCounts, sizeMm } from "@/shared/model";
import { normalizeCode } from "@/shared/orderCode";
import { optionLabel } from "@/shared/options";
import { paletteColor, PALETTE } from "@/shared/palette";

const PALETTE_SIZE = PALETTE.length;
import { won } from "@/shared/pricing";

/** 여분: 색상별 5% (최소 2개) — prototype/cube.py와 같은 규칙 */
const spare = (n: number) => Math.max(2, Math.ceil(n * 0.05));

/** 작업지시서: 색상별 개수(여분 포함)·무게 환산 */
export default async function WorkOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const store = getStore();
  const oc = await store.getOrderCode(normalizeCode(decodeURIComponent(raw)));
  if (!oc) notFound();
  const draft = await store.getDraft(oc.draftId);
  if (!draft) notFound();

  // 이 코드로 검증된 네이버 주문에 취소 요청·취소가 있으면 작업하지 않도록 경고
  const verification = oc.orderId ? await store.getVerification(oc.orderId) : null;
  const cancelNote = verification?.naverOrderNo ? cancelWarning(await store.listClaimsForOrder(verification.naverOrderNo)) : null;
  const ship = verification?.naverOrderNo ? summarizeShipment(await store.listShipmentsForOrders([verification.naverOrderNo])) : null;
  const kst = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
  const counts = colorCounts(draft.model).map((c) => ({ ...c, spare: spare(c.count) }));
  const totalPick = counts.reduce((s, c) => s + c.count + c.spare, 0);
  const w = config.blockWeightG;

  return (
    <>
      <section className="panel">
        <div className="row" style={{ alignItems: "center" }}>
          <h2>작업지시서 <span className="mono" style={{ fontSize: 18 }}>{oc.code}</span></h2>
          <div style={{ flex: "none" }} className="no-print"><PrintButton /></div>
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <div><div className="label">옵션</div>{optionLabel(oc.type, oc.size)}</div>
          <div><div className="label">크기</div>{sizeMm(draft.model, draft.type === "flat")}</div>
          <div><div className="label">블럭 수</div>{oc.blockCount.toLocaleString()}개 ({counts.length}색)</div>
          <div><div className="label">피킹 합계 (여분 포함)</div>{totalPick.toLocaleString()}개{w ? ` · 약 ${Math.round(totalPick * w).toLocaleString()}g` : ""}</div>
          <div><div className="label">결제 금액</div>{won(paymentTotal(oc))} <span className="small">(배송비 {won(oc.shippingFee)} 포함)</span></div>
          <div><div className="label">상태</div>{cancelNote ? (cancelNote.startsWith("취소·환불") ? "취소됨" : "취소 요청") : ship ? ship.label : oc.usedAt ? "주문 확인됨 (발송 전)" : "결제 대기 (검증 전)"}</div>
        </div>
        {ship && <div className="notice ok">{ship.label}{ship.at ? ` · ${kst(ship.at)}` : ""} · {ship.carrier} {ship.tracking ?? ""}</div>}
        {cancelNote && <div className="notice warn" style={{ fontSize: 16, fontWeight: 700 }}>{cancelNote}</div>}
        {!oc.usedAt && <div className="notice warn">아직 주문 검증을 통과하지 않은 코드예요. 검증 후 작업해 주세요.</div>}
        {draft.isMock && <div className="notice demo">시연용 간이 입체로 만든 시안이에요 (실제 3D 생성 아님).</div>}
      </section>
      <div className="grid2">
        <section className="panel">
          <h2>완성 이미지</h2>
          <div className="view"><BrickCanvas model={draft.model} flat={draft.type === "flat"} rot={3} /></div>
        </section>
        <section className="panel">
          <h2>색상별 개수</h2>
          <div className="table-wrap">
            <table className="list">
              <thead><tr><th>번호</th><th>색상</th><th className="num">필요</th><th className="num">여분</th><th className="num">담을 개수</th>{w && <th className="num">무게(g)</th>}</tr></thead>
              <tbody>
                {counts.map(({ color, count, spare: sp }) => (
                  <tr key={color}>
                    <td className="mono">{paletteColor(color).no}</td>
                    <td><span className="sw" style={{ display: "inline-flex", padding: 0, background: "none" }}><i style={{ background: `rgb(${paletteColor(color).rgb.join(",")})` }} />{paletteColor(color).name}</span></td>
                    <td className="num">{count}</td>
                    <td className="num">{sp}</td>
                    <td className="num"><b>{count + sp}</b></td>
                    {w && <td className="num">{Math.round((count + sp) * w)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small" style={{ margin: 0 }}><b>함께 담기:</b> 조립용 망치 1개, QR 조립 설명서 안내지 1장</p>
          {counts.some((c) => c.color >= PALETTE_SIZE) && <div className="notice warn">이전 팔레트(39색)로 만든 시안이라 일부 색을 알 수 없어요. 고객에게 시안을 다시 만들어 달라고 안내해 주세요.</div>}
          {!w && <p className="small" style={{ margin: 0 }}>무게 환산은 BLOCK_WEIGHT_G(블럭 1개 무게) 환경변수를 설정하면 표시돼요.</p>}
        </section>
      </div>
    </>
  );
}
