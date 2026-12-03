/** 브릭라이즈 서버(Vercel)의 연동 API 호출: Authorization: Bearer <BRIDGE_SECRET> */
export class BrickriseClient {
  constructor({ baseUrl, secret, fetchImpl = fetch }) {
    if (!baseUrl) throw new Error("BRICKRISE_URL이 필요합니다");
    if (!secret || secret.length < 24) throw new Error("BRIDGE_SECRET(24자 이상)이 필요합니다");
    Object.assign(this, { baseUrl: baseUrl.replace(/\/$/, ""), secret, fetch: fetchImpl });
  }
  async post(path, body) {
    const res = await this.fetch(this.baseUrl + path, {
      method: "POST",
      headers: { authorization: `Bearer ${this.secret}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`브릭라이즈 ${path} 실패 (${res.status}): ${data.error ?? ""}`.trim());
    return data;
  }
}
