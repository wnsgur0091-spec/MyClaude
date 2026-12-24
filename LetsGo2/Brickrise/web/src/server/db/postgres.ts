import "server-only";
import postgres from "postgres";
import { SCHEMA } from "./schema";
import type { ConsentRecord, Draft, OrderClaim, OrderCode, OrderShipment, OrderVerification, Store } from "./types";

type Row = Record<string, any>;

export class PostgresStore implements Store {
  private sql: postgres.Sql;
  private ready: Promise<void> | null = null;

  constructor(url: string) {
    this.sql = postgres(url, { max: 5, idle_timeout: 20, prepare: false, onnotice: () => {} });
  }

  private init() {
    this.ready ??= this.sql.unsafe(SCHEMA).then(() => undefined).catch((e) => { this.ready = null; throw e; });
    return this.ready;
  }
  private async q() { await this.init(); return this.sql; }

  async saveConsent(c: ConsentRecord) {
    const sql = await this.q();
    await sql`INSERT INTO consents (id, device_id, terms_version, answers, ip_hash, created_at)
      VALUES (${c.id}, ${c.deviceId}, ${c.termsVersion}, ${sql.json(c.answers)}, ${c.ipHash}, ${c.createdAt})`;
  }
  async getLatestConsent(deviceId: string) {
    const sql = await this.q();
    const [r] = await sql`SELECT * FROM consents WHERE device_id = ${deviceId} ORDER BY created_at DESC LIMIT 1`;
    return r ? toConsent(r) : null;
  }

  async createDraft(d: Draft) {
    const sql = await this.q();
    await sql`INSERT INTO drafts (id, device_id, shape, size_cm, photo_hash, photo_key, generator, is_mock, model, block_count, color_count, total, created_at, tier)
      VALUES (${d.id}, ${d.deviceId}, ${d.type}, ${d.size}, ${d.photoHash}, ${d.photoKey}, ${d.generator}, ${d.isMock},
              ${sql.json(d.model)}, ${d.blockCount}, ${d.colorCount}, ${d.productTotal}, ${d.createdAt}, ${d.tier})`;
  }
  async getDraft(id: string) {
    if (!isUuid(id)) return null;
    const sql = await this.q();
    const [r] = await sql`SELECT * FROM drafts WHERE id = ${id}`;
    return r ? toDraft(r) : null;
  }
  async findReusableDraft(deviceId: string, photoHash: string, type: Draft["type"], size: Draft["size"], tier: Draft["tier"]) {
    const sql = await this.q();
    const [r] = tier
      ? await sql`SELECT * FROM drafts WHERE device_id = ${deviceId} AND photo_hash = ${photoHash} AND tier = ${tier}
          ORDER BY created_at DESC LIMIT 1`
      : await sql`SELECT * FROM drafts WHERE device_id = ${deviceId} AND photo_hash = ${photoHash}
          AND tier IS NULL AND shape = ${type} AND size_cm = ${size} ORDER BY created_at DESC LIMIT 1`;
    return r ? toDraft(r) : null;
  }

  async createOrderCode(oc: OrderCode) {
    const sql = await this.q();
    const rows = await sql`INSERT INTO order_codes (code, draft_id, shape, size_cm, block_count, block_qty, total, shipping_fee, created_at, expires_at, tier)
      VALUES (${oc.code}, ${oc.draftId}, ${oc.type}, ${oc.size}, ${oc.blockCount}, ${oc.blockQty}, ${oc.productTotal}, ${oc.shippingFee}, ${oc.createdAt}, ${oc.expiresAt}, ${oc.tier})
      ON CONFLICT (code) DO NOTHING RETURNING code`;
    return rows.length === 1;
  }
  async getOrderCode(code: string) {
    const sql = await this.q();
    const [r] = await sql`SELECT * FROM order_codes WHERE code = ${code}`;
    return r ? toCode(r) : null;
  }
  async findActiveCodeForDraft(draftId: string, now: Date) {
    const sql = await this.q();
    const [r] = await sql`SELECT * FROM order_codes WHERE draft_id = ${draftId} AND used_at IS NULL AND expires_at > ${now}
      ORDER BY created_at DESC LIMIT 1`;
    return r ? toCode(r) : null;
  }
  async markCodeUsed(code: string, orderId: string, at: Date) {
    const sql = await this.q();
    const rows = await sql`UPDATE order_codes SET used_at = ${at}, order_id = ${orderId} WHERE code = ${code} AND used_at IS NULL RETURNING code`;
    return rows.length === 1;
  }
  async listOrderCodes(limit: number) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_codes ORDER BY created_at DESC LIMIT ${limit}`).map(toCode);
  }

  async saveVerification(v: OrderVerification) {
    const sql = await this.q();
    await sql`INSERT INTO order_verifications (id, code, naver_order_no, paid_shape, paid_size_cm, paid_qty, paid_amount, passed, checks, created_at,
        source, naver_product_order_ids, confirm_status, confirm_error, resolved_at, paid_tier)
      VALUES (${v.id}, ${v.code}, ${v.naverOrderNo}, ${v.paidType}, ${v.paidSize}, ${v.paidQty}, ${v.paidAmount}, ${v.passed}, ${sql.json(v.checks)}, ${v.createdAt},
        ${v.source}, ${sql.json(v.naverProductOrderIds)}, ${v.confirmStatus}, ${v.confirmError}, ${v.resolvedAt}, ${v.paidTier})`;
  }
  async listVerifications(limit: number) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_verifications ORDER BY created_at DESC LIMIT ${limit}`).map(toVerification);
  }

  async getVerification(id: string) {
    if (!isUuid(id)) return null;
    const sql = await this.q();
    const [r] = await sql`SELECT * FROM order_verifications WHERE id = ${id}`;
    return r ? toVerification(r) : null;
  }

  async findBridgeVerification(naverOrderNo: string) {
    const sql = await this.q();
    const [r] = await sql`SELECT * FROM order_verifications WHERE source = 'bridge' AND naver_order_no = ${naverOrderNo}
      ORDER BY created_at DESC LIMIT 1`;
    return r ? toVerification(r) : null;
  }
  async updateConfirm(id: string, status: OrderVerification["confirmStatus"], error: string | null) {
    if (!isUuid(id)) return;
    const sql = await this.q();
    await sql`UPDATE order_verifications SET confirm_status = ${status}, confirm_error = ${error} WHERE id = ${id}`;
  }
  async resolveVerification(id: string, at: Date) {
    if (!isUuid(id)) return false;
    const sql = await this.q();
    const rows = await sql`UPDATE order_verifications SET resolved_at = ${at} WHERE id = ${id} AND resolved_at IS NULL RETURNING id`;
    return rows.length === 1;
  }
  async listPendingConfirms(since: Date, limit: number) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_verifications WHERE source = 'bridge' AND passed AND confirm_status = 'pending' AND created_at >= ${since}
      ORDER BY created_at LIMIT ${limit}`).map(toVerification);
  }
  async listUnusedCodes(from: Date, to: Date, limit: number) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_codes WHERE used_at IS NULL AND created_at >= ${from} AND created_at <= ${to}
      ORDER BY created_at DESC LIMIT ${limit}`).map(toCode);
  }
  async listPending(limit: number) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_verifications WHERE resolved_at IS NULL AND (passed = false OR confirm_status = 'failed')
      ORDER BY created_at DESC LIMIT ${limit}`).map(toVerification);
  }
  async countVerificationsSince(since: Date) {
    const sql = await this.q();
    const [r] = await sql`SELECT count(*)::int AS n FROM order_verifications WHERE created_at >= ${since}`;
    return r.n as number;
  }
  async upsertClaim(c: OrderClaim) {
    const sql = await this.q();
    const rows = await sql`INSERT INTO order_claims (id, naver_order_no, product_order_id, claim_type, claim_status, reason, detail, action, action_status, action_error, created_at, updated_at)
      VALUES (${c.id}, ${c.naverOrderNo}, ${c.productOrderId}, ${c.claimType}, ${c.claimStatus}, ${c.reason}, ${c.detail}, ${c.action}, ${c.actionStatus}, ${c.actionError}, ${c.createdAt}, ${c.updatedAt})
      ON CONFLICT (product_order_id, claim_status) DO NOTHING RETURNING *`;
    if (rows.length) return { claim: toClaim(rows[0]), created: true };
    const [r] = await sql`SELECT * FROM order_claims WHERE product_order_id = ${c.productOrderId} AND claim_status = ${c.claimStatus}`;
    return { claim: toClaim(r), created: false };
  }
  async updateClaimAction(id: string, status: OrderClaim["actionStatus"], error: string | null) {
    if (!isUuid(id)) return;
    const sql = await this.q();
    await sql`UPDATE order_claims SET action_status = ${status}, action_error = ${error}, updated_at = now() WHERE id = ${id}`;
  }
  async listOpenClaims(limit: number) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_claims WHERE resolved_at IS NULL AND action_status IN ('manual', 'failed')
      ORDER BY created_at DESC LIMIT ${limit}`).map(toClaim);
  }
  async resolveClaim(id: string, at: Date) {
    if (!isUuid(id)) return false;
    const sql = await this.q();
    return (await sql`UPDATE order_claims SET resolved_at = ${at} WHERE id = ${id} AND resolved_at IS NULL RETURNING id`).length === 1;
  }
  async listClaimsForOrder(naverOrderNo: string) {
    const sql = await this.q();
    return (await sql`SELECT * FROM order_claims WHERE naver_order_no = ${naverOrderNo} ORDER BY created_at`).map(toClaim);
  }
  async upsertShipment(s: OrderShipment) {
    const sql = await this.q();
    await sql`INSERT INTO order_shipments (product_order_id, naver_order_no, delivery_company, tracking_number, sent_at, delivered_at, updated_at)
      VALUES (${s.productOrderId}, ${s.naverOrderNo}, ${s.deliveryCompany}, ${s.trackingNumber}, ${s.sentAt}, ${s.deliveredAt}, ${s.updatedAt})
      ON CONFLICT (product_order_id) DO UPDATE SET delivery_company = EXCLUDED.delivery_company, tracking_number = EXCLUDED.tracking_number,
        sent_at = COALESCE(EXCLUDED.sent_at, order_shipments.sent_at), delivered_at = COALESCE(EXCLUDED.delivered_at, order_shipments.delivered_at),
        updated_at = EXCLUDED.updated_at`;
  }
  async listShipmentsForOrders(naverOrderNos: string[]) {
    if (!naverOrderNos.length) return [];
    const sql = await this.q();
    return (await sql`SELECT * FROM order_shipments WHERE naver_order_no IN ${sql(naverOrderNos)}`).map((r: Row) => ({
      productOrderId: r.product_order_id, naverOrderNo: r.naver_order_no, deliveryCompany: r.delivery_company, trackingNumber: r.tracking_number,
      sentAt: r.sent_at ? new Date(r.sent_at) : null, deliveredAt: r.delivered_at ? new Date(r.delivered_at) : null, updatedAt: new Date(r.updated_at),
    }));
  }
  async listOverdueDispatch(cutoff: Date, limit: number) {
    const sql = await this.q();
    return (await sql`SELECT v.* FROM order_verifications v
      WHERE v.passed AND v.naver_order_no <> '' AND v.resolved_at IS NULL AND v.created_at < ${cutoff}
        AND NOT EXISTS (SELECT 1 FROM order_shipments s WHERE s.naver_order_no = v.naver_order_no)
        AND NOT EXISTS (SELECT 1 FROM order_claims c WHERE c.naver_order_no = v.naver_order_no AND c.claim_type IN ('CANCEL', 'ADMIN_CANCEL')
          AND (c.claim_status = 'CANCEL_DONE' OR c.action_status = 'done'))
      ORDER BY v.created_at LIMIT ${limit}`).map(toVerification);
  }
  async getState<T>(key: string) {
    const sql = await this.q();
    const [r] = await sql`SELECT value, updated_at FROM app_state WHERE key = ${key}`;
    return r ? { value: r.value as T, updatedAt: new Date(r.updated_at) } : null;
  }
  async setState(key: string, value: unknown) {
    const sql = await this.q();
    await sql`INSERT INTO app_state (key, value, updated_at) VALUES (${key}, ${sql.json(value as any)}, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  }

  async getQuotaCounts(keys: string[], day: string) {
    const sql = await this.q();
    const rows = await sql`SELECT key, count FROM quota_counters WHERE day = ${day} AND key IN ${sql(keys)}`;
    const out: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const r of rows) out[r.key] = r.count;
    return out;
  }
  async incrementQuota(keys: string[], day: string) {
    const sql = await this.q();
    for (const k of keys)
      await sql`INSERT INTO quota_counters (day, key, count) VALUES (${day}, ${k}, 1)
        ON CONFLICT (day, key) DO UPDATE SET count = quota_counters.count + 1`;
    // 이틀 지난 카운터 정리
    await sql`DELETE FROM quota_counters WHERE day < (${day}::date - 2)`;
  }
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

const toConsent = (r: Row): ConsentRecord => ({
  id: r.id, deviceId: r.device_id, termsVersion: r.terms_version, answers: r.answers, ipHash: r.ip_hash, createdAt: new Date(r.created_at),
});
const toDraft = (r: Row): Draft => ({
  id: r.id, deviceId: r.device_id, type: r.shape, size: r.size_cm, photoHash: r.photo_hash, photoKey: r.photo_key,
  generator: r.generator, isMock: r.is_mock, model: r.model, blockCount: r.block_count, colorCount: r.color_count,
  productTotal: r.total, createdAt: new Date(r.created_at), tier: r.tier ?? null,
});
const toCode = (r: Row): OrderCode => ({
  code: r.code, draftId: r.draft_id, type: r.shape, size: r.size_cm, blockCount: r.block_count, blockQty: r.block_qty,
  productTotal: r.total, shippingFee: r.shipping_fee, createdAt: new Date(r.created_at), expiresAt: new Date(r.expires_at),
  usedAt: r.used_at ? new Date(r.used_at) : null, orderId: r.order_id, tier: r.tier ?? null,
});
const toClaim = (r: Row): OrderClaim => ({
  id: r.id, naverOrderNo: r.naver_order_no, productOrderId: r.product_order_id, claimType: r.claim_type, claimStatus: r.claim_status,
  reason: r.reason, detail: r.detail, action: r.action, actionStatus: r.action_status, actionError: r.action_error,
  createdAt: new Date(r.created_at), updatedAt: new Date(r.updated_at), resolvedAt: r.resolved_at ? new Date(r.resolved_at) : null,
});
const toVerification = (r: Row): OrderVerification => ({
  id: r.id, code: r.code, naverOrderNo: r.naver_order_no, paidType: r.paid_shape, paidSize: r.paid_size_cm,
  paidQty: r.paid_qty, paidAmount: r.paid_amount, passed: r.passed, checks: r.checks, createdAt: new Date(r.created_at),
  source: r.source ?? "manual", naverProductOrderIds: r.naver_product_order_ids ?? [], confirmStatus: r.confirm_status ?? "manual",
  confirmError: r.confirm_error ?? null, resolvedAt: r.resolved_at ? new Date(r.resolved_at) : null, paidTier: r.paid_tier ?? null,
});
