/** 브릭라이즈 웹 DB 스키마 (Postgres). 서버가 처음 연결할 때 자동으로 만든다 (IF NOT EXISTS). */
export const SCHEMA = `
-- 브릭라이즈 웹 DB 스키마 (Postgres). 서버가 처음 연결할 때 자동으로 만든다.

-- 동의 기록: 약관 버전·시각 포함, 삭제 금지
CREATE TABLE IF NOT EXISTS consents (
  id            uuid PRIMARY KEY,
  device_id     text NOT NULL,
  terms_version text NOT NULL,
  answers       jsonb NOT NULL,
  ip_hash       text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consents_device_idx ON consents (device_id, created_at DESC);

-- 시안
CREATE TABLE IF NOT EXISTS drafts (
  id           uuid PRIMARY KEY,
  device_id    text NOT NULL,
  shape        text NOT NULL CHECK (shape IN ('flat','solid')),
  size_cm      smallint NOT NULL CHECK (size_cm IN (5,10,15)),
  photo_hash   text NOT NULL,
  photo_key    text,
  generator    text NOT NULL,
  is_mock      boolean NOT NULL DEFAULT false,
  model        jsonb NOT NULL,
  block_count  integer NOT NULL,
  color_count  integer NOT NULL,
  total        integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drafts_reuse_idx ON drafts (device_id, photo_hash, shape, size_cm);

-- 주문 코드: 7일 유효, 1회용
CREATE TABLE IF NOT EXISTS order_codes (
  code         text PRIMARY KEY,
  draft_id     uuid NOT NULL REFERENCES drafts(id),
  shape        text NOT NULL,
  size_cm      smallint NOT NULL,
  block_count  integer NOT NULL,
  block_qty    integer NOT NULL,
  total        integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  order_id     uuid
);
CREATE INDEX IF NOT EXISTS order_codes_draft_idx ON order_codes (draft_id);
-- 배송비 (2026-11 추가). total은 상품 금액(배송비 제외), 결제 금액 = total + shipping_fee.
-- DEFAULT 3000은 이 컬럼 추가 전에 발급된 코드에만 적용되고, 새 코드는 발급 시점의 배송비를 저장한다.
ALTER TABLE order_codes ADD COLUMN IF NOT EXISTS shipping_fee integer NOT NULL DEFAULT 3000;

-- 결제 후 주문 검증 기록 (불일치 포함 모두 남김)
CREATE TABLE IF NOT EXISTS order_verifications (
  id              uuid PRIMARY KEY,
  code            text NOT NULL,
  naver_order_no  text NOT NULL,
  paid_shape      text NOT NULL,
  paid_size_cm    smallint NOT NULL,
  paid_qty        integer NOT NULL,
  paid_amount     integer NOT NULL,
  passed          boolean NOT NULL,
  checks          jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- 자동 연동(2026-12 추가): 출처, 네이버 상품주문번호, 발주확인 상태, 처리 대기 해결 시각
ALTER TABLE order_verifications ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';
ALTER TABLE order_verifications ADD COLUMN IF NOT EXISTS naver_product_order_ids jsonb NOT NULL DEFAULT '[]';
ALTER TABLE order_verifications ADD COLUMN IF NOT EXISTS confirm_status text NOT NULL DEFAULT 'manual';
ALTER TABLE order_verifications ADD COLUMN IF NOT EXISTS confirm_error text;
ALTER TABLE order_verifications ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
CREATE INDEX IF NOT EXISTS order_verifications_bridge_idx ON order_verifications (source, naver_order_no);
CREATE INDEX IF NOT EXISTS order_verifications_created_idx ON order_verifications (created_at DESC);

-- 작은 상태 값 (주문 연동 서버 마지막 동기화 등)
CREATE TABLE IF NOT EXISTS app_state (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 네이버 클레임(취소·반품·교환 요청). 같은 상품주문의 같은 클레임 상태는 한 번만 (2026-12 추가)
CREATE TABLE IF NOT EXISTS order_claims (
  id                uuid PRIMARY KEY,
  naver_order_no    text NOT NULL,
  product_order_id  text NOT NULL,
  claim_type        text NOT NULL,
  claim_status      text NOT NULL,
  reason            text,
  detail            text,
  action            text NOT NULL,
  action_status     text NOT NULL,
  action_error      text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  resolved_at       timestamptz,
  UNIQUE (product_order_id, claim_status)
);
CREATE INDEX IF NOT EXISTS order_claims_order_idx ON order_claims (naver_order_no);

-- 발송 정보 (판매자센터 송장 등록, 2026-12 추가)
CREATE TABLE IF NOT EXISTS order_shipments (
  product_order_id  text PRIMARY KEY,
  naver_order_no    text NOT NULL,
  delivery_company  text,
  tracking_number   text,
  sent_at           timestamptz,
  delivered_at      timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_shipments_order_idx ON order_shipments (naver_order_no);

-- 입체 단계 (2026-12-24 추가). 예전 시안·코드·검증은 NULL
ALTER TABLE drafts ADD COLUMN IF NOT EXISTS tier text;
ALTER TABLE order_codes ADD COLUMN IF NOT EXISTS tier text;
ALTER TABLE order_verifications ADD COLUMN IF NOT EXISTS paid_tier text;

-- 하루 무료 횟수 카운터 (하루 지나면 지워도 되는 값)
CREATE TABLE IF NOT EXISTS quota_counters (
  day    date NOT NULL,
  key    text NOT NULL,
  count  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
);
`;
