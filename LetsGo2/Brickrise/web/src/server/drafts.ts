import "server-only";
import { itemLabel, nearestSize, type ShapeType, type SizeCm } from "@/shared/options";
import { TIER_INFO, tierLabel, type Tier } from "@/shared/tiers";
import { CELL_MM, colorCounts, countBlocks, type BrickModel } from "@/shared/model";
import { calcPrice, calcTierPrice, type Price } from "@/shared/pricing";

const QUALITY_COLS = 12;
import { config } from "./config";
import { getStore, type Draft } from "./db";
import { newId, sha256, todayKst } from "./ids";
import { getQuota, useQuota } from "./quota";
import { savePhoto } from "./storage";
import { analyzeGrid, sharpness } from "./generation/analyze";
import { decodePhoto } from "./generation/image";
import { checkQuality, QUALITY_MESSAGES, type QualityIssue } from "./generation/quality";
import { getSolidGenerator } from "./generation/solid";

export type DraftView = {
  id: string;
  type: ShapeType;
  size: SizeCm;
  /** 입체 단계 (새 시안). 예전 시안은 null */
  tier: Tier | null;
  /** 상품 이름 (예: 입체 중형) */
  label: string;
  model: BrickModel;
  blockCount: number;
  colorCount: number;
  isMock: boolean;
  price: Price;
};

export type CreateDraftResult =
  | { ok: true; draft: DraftView; reused: boolean; remaining: number }
  | { ok: false; error: "no_consent" | "bad_image" | "quota" | "too_many_blocks"; message: string; remaining?: number }
  | { ok: false; error: "quality"; issue: QualityIssue; message: string };

export function toDraftView(d: Draft): DraftView {
  return {
    id: d.id, type: d.type, size: d.size, tier: d.tier, label: itemLabel(d), model: d.model, blockCount: d.blockCount,
    colorCount: d.colorCount, isMock: d.isMock,
    price: d.tier ? calcTierPrice(d.tier, d.blockCount) : calcPrice(d.type, d.size, d.blockCount),
  };
}

/**
 * 시안 만들기: 동의 확인 → 품질 검사(불합격은 차감 없음) → 같은 사진·옵션이면 이전 결과 재사용(차감 없음)
 * → 무료 횟수 확인 → 생성 → 저장 → 횟수 차감
 */
export async function createDraft(input: {
  deviceId: string; ipHash: string; tier: Tier; photo: Buffer; mimeType: string;
}): Promise<CreateDraftResult> {
  const store = getStore();
  const day = todayKst();

  if (!(await store.getLatestConsent(input.deviceId)))
    return { ok: false, error: "no_consent", message: "사진을 올리기 전에 동의가 필요해요." };

  let decoded;
  try { decoded = await decodePhoto(input.photo); }
  catch { return { ok: false, error: "bad_image", message: "사진을 읽지 못했어요. 다른 사진을 골라 주세요." }; }

  // 품질 검사는 가로 12칸 기준으로 (단계와 관계없이 같은 기준)
  const analysis = analyzeGrid(decoded.small, QUALITY_COLS);
  const issue = checkQuality(
    { width: decoded.width, sharpness: sharpness(decoded.gray.data, decoded.gray.width, decoded.gray.height), analysis },
    config.quality,
  );
  if (issue) return { ok: false, error: "quality", issue, message: `${QUALITY_MESSAGES[issue]} (무료 횟수는 차감되지 않았어요)` };

  const photoHash = sha256(input.photo);
  const prev = await store.findReusableDraft(input.deviceId, photoHash, "solid", 10, input.tier);
  if (prev) {
    const q = await getQuota(store, input.deviceId, input.ipHash, day);
    return { ok: true, draft: toDraftView(prev), reused: true, remaining: q.remaining };
  }

  const q = await getQuota(store, input.deviceId, input.ipHash, day);
  if (q.blocked) return { ok: false, error: "quota", message: "오늘 무료 시안을 모두 사용했어요. 내일 다시 이용해 주세요.", remaining: 0 };

  // 입체만 판매 (2026-12-24). 생성기가 단계의 블럭 수 상한 안에서 가장 크게 만든다
  const cap = TIER_INFO[input.tier].maxBlocks;
  const g = getSolidGenerator();
  const model = await g.generate({ photo: input.photo, mimeType: input.mimeType, maxBlocks: cap, analyzeAt: (cols) => analyzeGrid(decoded.small, cols) });
  const blockCount = countBlocks(model);
  if (blockCount > cap)
    return { ok: false, error: "too_many_blocks", message: `이 사진은 ${tierLabel(input.tier)} 최대 ${cap.toLocaleString()}개 안에 담기 어려워요. 더 큰 단계로 만들어 주세요. (무료 횟수는 차감되지 않았어요)` };

  const id = newId();
  const photoKey = await savePhoto(id, input.photo, input.mimeType);
  const widthCm = model.X * CELL_MM / 10;
  const draft: Draft = {
    id, deviceId: input.deviceId, type: "solid", size: nearestSize(widthCm), tier: input.tier, photoHash, photoKey,
    generator: g.name, isMock: g.isMock, model, blockCount, colorCount: colorCounts(model).length,
    productTotal: calcTierPrice(input.tier, blockCount).productTotal, createdAt: new Date(),
  };
  await store.createDraft(draft);
  await useQuota(store, input.deviceId, input.ipHash, day);
  return { ok: true, draft: toDraftView(draft), reused: false, remaining: Math.max(0, q.remaining - 1) };
}
