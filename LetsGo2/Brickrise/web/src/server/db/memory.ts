import "server-only";
import type { ConsentRecord, Draft, OrderClaim, OrderCode, OrderShipment, OrderVerification, Store } from "./types";

/** 개발용 메모리 저장소. 서버를 재시작하면 사라진다. */
export class MemoryStore implements Store {
  consents: ConsentRecord[] = [];
  drafts = new Map<string, Draft>();
  codes = new Map<string, OrderCode>();
  verifications: OrderVerification[] = [];
  quota = new Map<string, number>();
  state = new Map<string, { value: unknown; updatedAt: Date }>();
  claims: OrderClaim[] = [];
  shipments = new Map<string, OrderShipment>();

  async saveConsent(c: ConsentRecord) { this.consents.push(c); }
  async getLatestConsent(deviceId: string) {
    for (let i = this.consents.length - 1; i >= 0; i--) if (this.consents[i].deviceId === deviceId) return this.consents[i];
    return null;
  }
  async createDraft(d: Draft) { this.drafts.set(d.id, d); }
  async getDraft(id: string) { return this.drafts.get(id) ?? null; }
  async findReusableDraft(deviceId: string, photoHash: string, type: Draft["type"], size: Draft["size"], tier: Draft["tier"]) {
    let found: Draft | null = null;
    for (const d of this.drafts.values()) {
      const same = tier ? d.tier === tier : !d.tier && d.type === type && d.size === size;
      if (d.deviceId === deviceId && d.photoHash === photoHash && same) if (!found || d.createdAt > found.createdAt) found = d;
    }
    return found;
  }
  async createOrderCode(oc: OrderCode) {
    if (this.codes.has(oc.code)) return false;
    this.codes.set(oc.code, oc);
    return true;
  }
  async getOrderCode(code: string) { return this.codes.get(code) ?? null; }
  async findActiveCodeForDraft(draftId: string, now: Date) {
    for (const c of this.codes.values()) if (c.draftId === draftId && !c.usedAt && c.expiresAt > now) return c;
    return null;
  }
  async markCodeUsed(code: string, orderId: string, at: Date) {
    const c = this.codes.get(code);
    if (!c || c.usedAt) return false;
    c.usedAt = at; c.orderId = orderId;
    return true;
  }
  async listOrderCodes(limit: number) {
    return [...this.codes.values()].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, limit);
  }
  async saveVerification(v: OrderVerification) { this.verifications.push(v); }
  async listVerifications(limit: number) {
    return [...this.verifications].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, limit);
  }
  async getVerification(id: string) { return this.verifications.find((v) => v.id === id) ?? null; }
  async findBridgeVerification(naverOrderNo: string) {
    return this.verifications.findLast((v) => v.source === "bridge" && v.naverOrderNo === naverOrderNo) ?? null;
  }
  async updateConfirm(id: string, status: OrderVerification["confirmStatus"], error: string | null) {
    const v = this.verifications.find((x) => x.id === id);
    if (v) { v.confirmStatus = status; v.confirmError = error; }
  }
  async resolveVerification(id: string, at: Date) {
    const v = this.verifications.find((x) => x.id === id);
    if (!v || v.resolvedAt) return false;
    v.resolvedAt = at;
    return true;
  }
  async listPendingConfirms(since: Date, limit: number) {
    return this.verifications
      .filter((v) => v.source === "bridge" && v.passed && v.confirmStatus === "pending" && v.createdAt >= since)
      .sort((a, b) => +a.createdAt - +b.createdAt).slice(0, limit);
  }
  async listUnusedCodes(from: Date, to: Date, limit: number) {
    return [...this.codes.values()].filter((c) => !c.usedAt && c.createdAt >= from && c.createdAt <= to)
      .sort((a, b) => +b.createdAt - +a.createdAt).slice(0, limit);
  }
  async listPending(limit: number) {
    return this.verifications
      .filter((v) => !v.resolvedAt && (!v.passed || v.confirmStatus === "failed"))
      .sort((a, b) => +b.createdAt - +a.createdAt).slice(0, limit);
  }
  async countVerificationsSince(since: Date) { return this.verifications.filter((v) => v.createdAt >= since).length; }
  async upsertClaim(c: OrderClaim) {
    const found = this.claims.find((x) => x.productOrderId === c.productOrderId && x.claimStatus === c.claimStatus);
    if (found) return { claim: found, created: false };
    this.claims.push(c);
    return { claim: c, created: true };
  }
  async updateClaimAction(id: string, status: OrderClaim["actionStatus"], error: string | null) {
    const c = this.claims.find((x) => x.id === id);
    if (c) { c.actionStatus = status; c.actionError = error; c.updatedAt = new Date(); }
  }
  async listOpenClaims(limit: number) {
    return this.claims.filter((c) => !c.resolvedAt && (c.actionStatus === "manual" || c.actionStatus === "failed"))
      .sort((a, b) => +b.createdAt - +a.createdAt).slice(0, limit);
  }
  async resolveClaim(id: string, at: Date) {
    const c = this.claims.find((x) => x.id === id);
    if (!c || c.resolvedAt) return false;
    c.resolvedAt = at;
    return true;
  }
  async listClaimsForOrder(naverOrderNo: string) {
    return this.claims.filter((c) => c.naverOrderNo === naverOrderNo).sort((a, b) => +a.createdAt - +b.createdAt);
  }
  async upsertShipment(s: OrderShipment) { this.shipments.set(s.productOrderId, { ...this.shipments.get(s.productOrderId), ...s }); }
  async listShipmentsForOrders(naverOrderNos: string[]) {
    const set = new Set(naverOrderNos);
    return [...this.shipments.values()].filter((s) => set.has(s.naverOrderNo));
  }
  async listOverdueDispatch(cutoff: Date, limit: number) {
    const shipped = new Set([...this.shipments.values()].map((s) => s.naverOrderNo));
    const canceled = new Set(this.claims.filter((c) => (c.claimType === "CANCEL" || c.claimType === "ADMIN_CANCEL") && (c.claimStatus === "CANCEL_DONE" || c.actionStatus === "done")).map((c) => c.naverOrderNo));
    return this.verifications
      .filter((v) => v.passed && v.naverOrderNo && !v.resolvedAt && v.createdAt < cutoff && !shipped.has(v.naverOrderNo) && !canceled.has(v.naverOrderNo))
      .sort((a, b) => +a.createdAt - +b.createdAt).slice(0, limit);
  }
  async getState<T>(key: string) {
    const s = this.state.get(key);
    return s ? { value: s.value as T, updatedAt: s.updatedAt } : null;
  }
  async setState(key: string, value: unknown) { this.state.set(key, { value, updatedAt: new Date() }); }
  async getQuotaCounts(keys: string[], day: string) {
    return Object.fromEntries(keys.map((k) => [k, this.quota.get(`${day}|${k}`) ?? 0]));
  }
  async incrementQuota(keys: string[], day: string) {
    for (const k of keys) this.quota.set(`${day}|${k}`, (this.quota.get(`${day}|${k}`) ?? 0) + 1);
  }
}
