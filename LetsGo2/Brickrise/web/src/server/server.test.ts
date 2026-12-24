import { describe, expect, it } from "vitest";
import { analyzeGrid, sharpness } from "./generation/analyze";
import { checkQuality } from "./generation/quality";
import { flatModel } from "./generation/flat";
import { mockSolidGenerator } from "./generation/solid";
import { runChecks } from "./orderCodes";
import { formatTierCode, parseCode } from "@/shared/orderCode";
import { tierFromText } from "@/shared/tiers";
import { MemoryStore } from "./db/memory";
import { createAdminToken, verifyAdminToken } from "./auth";
import { countBlocks } from "@/shared/model";
import { PALETTE } from "@/shared/palette";
import type { OrderCode } from "./db/types";

/** 흰 배경 가운데에 빨간 사각형이 있는 사진 */
function redSquare(W = 120, H = 120, inset = 30) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, inside = x >= inset && x < W - inset && y >= inset && y < H - inset;
      data.set(inside ? [232, 38, 43, 255] : [250, 250, 250, 255], i);
    }
  return { width: W, height: H, data };
}

describe("평면 배색", () => {
  it("테두리 색을 배경으로 빼고 피사체만 칸으로", () => {
    const a = analyzeGrid(redSquare(), 12);
    expect(a.cols).toBe(12);
    expect(a.rows).toBe(12);
    const filled = a.idx.filter((c) => c >= 0);
    expect(filled.length).toBe(36); // 가운데 6×6칸
    // 단색 피사체는 밝기 보정(상위 5% 밝기를 225로)으로 한 톤 밝아진다 (docs/demo.html과 같은 동작)
    expect(new Set(filled.map((c) => PALETTE[c].name)).size).toBe(1);
    expect(a.subjectRatio).toBeCloseTo(0.25, 2);
    const m = flatModel(a);
    expect([m.X, m.Y, m.Z]).toEqual([12, 1, 12]);
    expect(countBlocks(m)).toBe(36);
  });
  it("밝은 부분이 있는 피사체는 원래 색을 유지", () => {
    const img = redSquare();
    // 피사체 아래쪽 1/3을 흰색 줄무늬로 (밝은 영역이 있으면 밝기 보정이 거의 없음)
    for (let y = 70; y < 90; y++) for (let x = 30; x < 90; x++) img.data.set([240, 240, 236, 255], (y * 120 + x) * 4);
    const a = analyzeGrid(img, 12);
    const names = a.idx.filter((c) => c >= 0).map((c) => PALETTE[c].name);
    expect(names).toContain("빨강색");
    expect(names).toContain("흰색");
  });
  it("투명 배경 PNG는 알파로 배경 판단", () => {
    const img = redSquare();
    for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4] === 250) img.data[i * 4 + 3] = 0;
    // 6칸 격자에서 피사체는 가운데 4×4칸 걸침, 모서리 4칸은 40% 미만이라 빔
    expect(analyzeGrid(img, 6).idx.filter((c) => c >= 0).length).toBe(12);
  });
  it("입체 임시 생성기는 블럭 수 상한 안에서 가장 크게 만든다", async () => {
    const img = redSquare();
    const gen = (maxBlocks: number) => mockSolidGenerator.generate({ photo: Buffer.alloc(0), mimeType: "image/png", maxBlocks, analyzeAt: (c) => analyzeGrid(img, c) });
    const counts: number[] = [];
    for (const cap of [100, 500, 800, 1500, 2500]) {
      const m = await gen(cap);
      expect(countBlocks(m)).toBeLessThanOrEqual(cap);
      counts.push(countBlocks(m));
    }
    // 단계가 클수록 블럭이 많고(크고 자세함), 상한의 절반 이상은 채운다
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
    expect(counts[2]).toBeGreaterThan(400);
  });
});

describe("품질 검사", () => {
  const limits = { minWidth: 200, minMeanLum: 40, minSubjectRatio: 0.06, minSharpness: 6 };
  const ok = { subjectRatio: 0.3, meanLum: 120, cols: 1, rows: 1, idx: [] };
  it("해상도 → 밝기 → 흐림 → 피사체 크기 순서", () => {
    expect(checkQuality({ width: 100, sharpness: 100, analysis: ok }, limits)).toBe("resolution");
    expect(checkQuality({ width: 800, sharpness: 100, analysis: { ...ok, meanLum: 20 } }, limits)).toBe("dark");
    expect(checkQuality({ width: 800, sharpness: 1, analysis: ok }, limits)).toBe("blurry");
    expect(checkQuality({ width: 800, sharpness: 100, analysis: { ...ok, subjectRatio: 0.01 } }, limits)).toBe("small_subject");
    expect(checkQuality({ width: 800, sharpness: 100, analysis: ok }, limits)).toBeNull();
  });
  it("선명도: 평평한 이미지는 0, 경계가 있으면 큼", () => {
    expect(sharpness(new Uint8Array(100).fill(128), 10, 10)).toBe(0);
    const g = new Uint8Array(100);
    for (let i = 0; i < 100; i++) g[i] = (i % 10) < 5 ? 0 : 255;
    expect(sharpness(g, 10, 10)).toBeGreaterThan(1000);
  });
});

describe("주문 검증 3단계", () => {
  const now = new Date("2026-11-23T00:00:00Z");
  const oc: OrderCode = {
    code: "BR-3D10-K7Q2", draftId: "d", type: "solid", size: 10, blockCount: 298, blockQty: 30, productTotal: 19900, shippingFee: 3000,
    createdAt: now, expiresAt: new Date(now.getTime() + 7 * 86400_000), usedAt: null, orderId: null, tier: null,
  };
  const paid = { code: "br-3d10-k7q2", naverOrderNo: "1", type: "solid" as const, size: 10 as const, qty: 30, amount: 22900 };
  const keys = (r: ReturnType<typeof runChecks>) => r.map((c) => `${c.key}:${c.ok ? "ok" : c.title}`);

  it("모두 맞으면 3단계 통과 (블럭 수량은 보지 않음)", () => {
    expect(keys(runChecks(oc, paid, now))).toEqual(["code:ok", "opt:ok", "amt:ok"]);
    expect(keys(runChecks(oc, { ...paid, qty: 0 }, now))).toEqual(["code:ok", "opt:ok", "amt:ok"]);
  });
  it("없는·사용된·만료된 코드", () => {
    expect(keys(runChecks(null, paid, now))).toEqual(["code:등록되지 않은 코드"]);
    expect(keys(runChecks({ ...oc, usedAt: now }, paid, now))).toEqual(["code:이미 사용된 코드"]);
    expect(keys(runChecks(oc, paid, new Date(now.getTime() + 8 * 86400_000)))).toEqual(["code:만료된 코드"]);
  });
  it("상품 불일치 / 금액 불일치", () => {
    expect(keys(runChecks(oc, { ...paid, type: "flat" }, now)).at(-1)).toBe("opt:상품 불일치");
    expect(keys(runChecks(oc, { ...paid, amount: 19900 }, now)).at(-1)).toBe("amt:금액 불일치"); // 배송비 빠진 금액
  });
});

describe("입체 단계 주문 (2026-12-24)", () => {
  const now = new Date("2026-12-24T03:00:00Z");
  const oc: OrderCode = {
    code: "MD-1224-K7Q2", draftId: "d", type: "solid", size: 15, tier: "MD", blockCount: 640, blockQty: 0, productTotal: 27900, shippingFee: 3000,
    createdAt: now, expiresAt: new Date(now.getTime() + 7 * 86400_000), usedAt: null, orderId: null,
  };
  const paid = { code: "md-1224-k7q2", naverOrderNo: "1", tier: "MD" as const, type: "solid" as const, size: 10 as const, qty: 0, amount: 30900 };
  const keys = (r: ReturnType<typeof runChecks>) => r.map((c) => `${c.key}:${c.ok ? "ok" : c.title}`);

  it("단계·금액이 맞으면 통과 (크기 칸은 보지 않음)", () => {
    expect(keys(runChecks(oc, paid, now))).toEqual(["code:ok", "opt:ok", "amt:ok"]);
  });
  it("다른 단계 상품으로 결제하면 상품 불일치", () => {
    expect(keys(runChecks(oc, { ...paid, tier: "SM", amount: 25900 }, now)).at(-1)).toBe("opt:상품 불일치");
    expect(keys(runChecks(oc, { ...paid, tier: null }, now)).at(-1)).toBe("opt:상품 불일치"); // 예전 옵션 상품
  });
  it("코드 형식: 단계-발급일(한국 시간)-무작위, 하이픈 없이 입력해도 읽음", () => {
    expect(formatTierCode("XL", new Date("2026-12-24T16:30:00Z"), "AB23")).toBe("XL-1225-AB23"); // 한국 12/25 01:30
    expect(parseCode("md1224k7q2")).toMatchObject({ code: "MD-1224-K7Q2", tier: "MD" });
    expect(parseCode("MD-1224-K7Q0")).toBeNull(); // 헷갈리는 문자 0
    expect(parseCode("BR-3D10-K7Q2")).toMatchObject({ tier: null, type: "solid", size: 10 }); // 예전 형식
  });
  it("상품 이름에서 단계 찾기 ('소형'이 '초소형' 안에 있어도)", () => {
    expect(tierFromText("[초소형] 사진으로 만드는 입체 블럭 키트")).toBe("XS");
    expect(tierFromText("[소형] 사진으로 만드는 입체 블럭 키트")).toBe("SM");
    expect(tierFromText("입체 블럭 키트 초대형")).toBe("XL");
    expect(tierFromText("사진으로 만드는 맞춤 블럭 키트")).toBeNull();
  });
});

describe("메모리 저장소", () => {
  it("코드는 한 번만 사용 처리", async () => {
    const s = new MemoryStore();
    const now = new Date();
    const oc: OrderCode = { code: "BR-2D05-AAAA", draftId: "d", type: "flat", size: 5, blockCount: 1, blockQty: 1, productTotal: 1, shippingFee: 0, createdAt: now, expiresAt: now, usedAt: null, orderId: null, tier: null };
    expect(await s.createOrderCode(oc)).toBe(true);
    expect(await s.createOrderCode({ ...oc })).toBe(false);
    expect(await s.markCodeUsed(oc.code, "o1", now)).toBe(true);
    expect(await s.markCodeUsed(oc.code, "o2", now)).toBe(false);
  });
  it("무료 횟수 카운터는 날짜별", async () => {
    const s = new MemoryStore();
    await s.incrementQuota(["d:x", "i:y"], "2026-11-23");
    await s.incrementQuota(["d:x", "i:y"], "2026-11-23");
    expect(await s.getQuotaCounts(["d:x", "i:y"], "2026-11-23")).toEqual({ "d:x": 2, "i:y": 2 });
    expect(await s.getQuotaCounts(["d:x"], "2026-11-24")).toEqual({ "d:x": 0 });
  });
});

describe("관리자 토큰", () => {
  it("서명·만료 확인", async () => {
    const t = await createAdminToken("s", 1000);
    expect(await verifyAdminToken("s", t, 2000)).toBe(true);
    expect(await verifyAdminToken("other", t, 2000)).toBe(false);
    expect(await verifyAdminToken("s", t, 1000 + 13 * 3600_000)).toBe(false);
    expect(await verifyAdminToken("s", t.replace(/.$/, "0"), 2000)).toBe(t.endsWith("0"));
    expect(await verifyAdminToken("", t, 2000)).toBe(false);
  });
});
