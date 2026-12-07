/**
 * 네이버 커머스 API 클라이언트 (공식 문서 apicenter.commerce.naver.com 기준, 2026-12 확인)
 * - 인증: POST /v1/oauth2/token, client_secret_sign = Base64(bcrypt(`${client_id}_${timestamp}`, client_secret)), type=SELF, 토큰 3시간
 * - 변경 상품 주문 조회: GET /v1/pay-order/seller/product-orders/last-changed-statuses (최대 300건, more로 이어 받기, 범위 최대 24시간)
 * - 상품 주문 상세 조회: POST /v1/pay-order/seller/product-orders/query { productOrderIds } (최대 300건)
 * - 발주 확인 처리: POST /v1/pay-order/seller/product-orders/confirm { productOrderIds } (최대 30건)
 * - 취소 요청 승인: POST /v1/pay-order/seller/product-orders/{productOrderId}/claim/cancel/approve (1건씩)
 * - 반품 거부(철회): POST /v1/pay-order/seller/product-orders/{productOrderId}/claim/return/reject { rejectReturnReason } (1건씩)
 * 커머스API센터에 등록한 IP(국내 고정 IP)에서만 호출된다.
 */
import bcrypt from "bcryptjs";

export const BASE_URL = "https://api.commerce.naver.com/external";

/** 전자서명 (공식 문서의 예시 값으로 테스트함) */
export function sign(clientId, clientSecret, timestamp) {
  const hashed = bcrypt.hashSync(`${clientId}_${timestamp}`, clientSecret);
  return Buffer.from(hashed, "utf8").toString("base64");
}

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class NaverClient {
  constructor({ clientId, clientSecret, fetchImpl = fetch, baseUrl = BASE_URL, log = () => {} }) {
    if (!clientId || !clientSecret) throw new Error("NAVER_CLIENT_ID, NAVER_CLIENT_SECRET이 필요합니다");
    Object.assign(this, { clientId, clientSecret, fetch: fetchImpl, baseUrl, log });
    this.token = null;
    this.tokenUntil = 0;
  }

  async getToken(force = false) {
    if (!force && this.token && Date.now() < this.tokenUntil) return this.token;
    const timestamp = Date.now() - 3000; // 서버 시계 오차 여유 (서명은 5분간 유효)
    const body = new URLSearchParams({
      client_id: this.clientId, timestamp: String(timestamp), grant_type: "client_credentials", type: "SELF",
      client_secret_sign: sign(this.clientId, this.clientSecret, timestamp),
    });
    const res = await this.fetch(`${this.baseUrl}/v1/oauth2/token`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Error(`토큰 발급 실패 (${res.status}): ${data.code ?? ""} ${data.message ?? ""}`.trim());
    this.token = data.access_token;
    // 3시간 유효. 남은 시간이 30분 아래면 새 토큰이 나오므로 그 전에 갱신
    this.tokenUntil = Date.now() + Math.max(60, (data.expires_in ?? 10800) - 1800) * 1000;
    return this.token;
  }

  async request(method, path, { query, body } = {}, attempt = 0) {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    const res = await this.fetch(url, {
      method,
      headers: { authorization: `Bearer ${await this.getToken(attempt > 0)}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if ((res.status === 401 || res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(res.status === 429 ? 1500 * (attempt + 1) : 500 * (attempt + 1));
      return this.request(method, path, { query, body }, attempt + 1);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${path} 실패 (${res.status}): ${data.code ?? ""} ${data.message ?? ""}`.trim());
    return data;
  }

  /** from~to 사이에 바뀐 상품주문 전부 (결제 완료, 클레임 요청·완료 등). to - from은 24시간 이하 */
  async changedSince(from, to) {
    const out = [];
    let lastChangedFrom = from.toISOString(), moreSequence;
    for (let guard = 0; guard < 100; guard++) {
      const r = await this.request("GET", "/v1/pay-order/seller/product-orders/last-changed-statuses", {
        query: { lastChangedFrom, lastChangedTo: to.toISOString(), moreSequence, limitCount: 300 },
      });
      for (const s of r.data?.lastChangeStatuses ?? []) out.push({ orderId: s.orderId, productOrderId: s.productOrderId, lastChangedType: s.lastChangedType });
      if (!r.data?.more) break;
      lastChangedFrom = r.data.more.moreFrom;
      moreSequence = r.data.more.moreSequence;
    }
    return out;
  }

  /** 상품주문 상세 (300건씩) */
  async productOrders(productOrderIds) {
    const out = [];
    for (const ids of chunk(productOrderIds, 300)) {
      const r = await this.request("POST", "/v1/pay-order/seller/product-orders/query", { body: { productOrderIds: ids } });
      out.push(...(r.data ?? []));
    }
    return out;
  }

  /** 발주 확인 (30건씩). { success: [productOrderId], fail: [{ productOrderId, code, message }] } */
  async confirm(productOrderIds) {
    const success = [], fail = [];
    for (const ids of chunk(productOrderIds, 30)) {
      const r = await this.request("POST", "/v1/pay-order/seller/product-orders/confirm", { body: { productOrderIds: ids } });
      for (const s of r.data?.successProductOrderInfos ?? []) success.push(s.productOrderId);
      for (const f of r.data?.failProductOrderInfos ?? []) fail.push({ productOrderId: f.productOrderId, code: f.code, message: f.message });
    }
    return { success, fail };
  }

  /** 클레임 처리 공통 응답: { data: { successProductOrderIds, failProductOrderInfos } } */
  static claimResult(r) {
    const fail = r.data?.failProductOrderInfos ?? [];
    return fail.length ? { ok: false, error: fail.map((f) => `${f.code ?? ""} ${f.message ?? ""}`.trim()).join("; ") } : { ok: true, error: null };
  }

  /** 취소 요청 승인 → 네이버가 환불 */
  async approveCancel(productOrderId) {
    return NaverClient.claimResult(await this.request("POST", `/v1/pay-order/seller/product-orders/${encodeURIComponent(productOrderId)}/claim/cancel/approve`));
  }

  /** 반품 요청 거부(철회) */
  async rejectReturn(productOrderId, reason) {
    return NaverClient.claimResult(await this.request("POST", `/v1/pay-order/seller/product-orders/${encodeURIComponent(productOrderId)}/claim/return/reject`, { body: { rejectReturnReason: reason } }));
  }
}
