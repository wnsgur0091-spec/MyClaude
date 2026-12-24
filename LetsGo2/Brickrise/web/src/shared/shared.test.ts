import { describe, expect, it } from "vitest";
import { formatCode, parseCode, CODE_CHARS } from "./orderCode";
import { calcPrice, MAX_BLOCKS } from "./pricing";
import { AUTO_INDICES, PALETTE } from "./palette";
import { nearestColor } from "./color";
import { colorCounts, countBlocks, emptyModel, rotateModel, setCell } from "./model";

describe("주문 코드", () => {
  it("형식 BR-3D10-XXXX를 만들고 다시 읽는다", () => {
    expect(formatCode("solid", 10, "K7Q2")).toBe("BR-3D10-K7Q2");
    expect(formatCode("flat", 5, "ABCD")).toBe("BR-2D05-ABCD");
    expect(parseCode(" br-2d15-abcd ")).toEqual({ code: "BR-2D15-ABCD", tier: null, type: "flat", size: 15 });
  });
  it("헷갈리는 문자(I, O, 0, 1)와 잘못된 크기는 거부", () => {
    expect(CODE_CHARS).not.toMatch(/[IO01]/);
    expect(parseCode("BR-3D10-K0Q2")).toBeNull();
    expect(parseCode("BR-3D12-K7Q2")).toBeNull();
    expect(parseCode("BR-4D10-K7Q2")).toBeNull();
  });
});

describe("가격", () => {
  it("크기별 정찰제(블럭값 포함) + 배송비", () => {
    expect(calcPrice("solid", 10, 298)).toEqual({ base: 20900, blockCount: 298, productTotal: 20900, shipping: 3000, total: 23900 });
    expect(calcPrice("flat", 10, 59).total).toBe(22900); // 19,900 + 3,000
    expect(calcPrice("flat", 10, 200).total).toBe(calcPrice("flat", 10, 59).total); // 블럭 수와 관계없음
    for (const z of [5, 10, 15] as const) expect(calcPrice("solid", z, 100).base - calcPrice("flat", z, 100).base).toBe(1000); // 입체 = 평면 + 1,000원
    // 상한: TRELLIS.2 샘플(컨트롤러) 블럭화 67 / 298 / 829개가 입체 상한 안에 들어감
    expect([67, 298, 829].every((n, i) => n <= MAX_BLOCKS.solid[([5, 10, 15] as const)[i]])).toBe(true);
  });
});

describe("팔레트", () => {
  it("컬러스토리 16색 세트, 전부 자동 배색에 사용", () => {
    expect(PALETTE).toHaveLength(16);
    expect(AUTO_INDICES).toHaveLength(16);
    expect(PALETTE.map((c) => c.no)).toEqual(Array.from({ length: 16 }, (_, i) => String(i + 1).padStart(2, "0")));
  });
  it("가장 가까운 색: 순색은 같은 이름, 회색조는 무채색만", () => {
    expect(PALETTE[nearestColor(193, 40, 24)].name).toBe("빨강색");
    expect(PALETTE[nearestColor(24, 78, 166)].name).toBe("연파랑색");
    expect(PALETTE[nearestColor(240, 240, 240)].name).toBe("흰색");
    expect(["흰색", "회색", "검정색"]).toContain(PALETTE[nearestColor(200, 205, 200)].name);
  });
});

describe("모델", () => {
  it("블럭 수·색상별 개수·회전", () => {
    const m = emptyModel(3, 1, 2);
    setCell(m, 0, 0, 0, 5); setCell(m, 1, 0, 0, 5); setCell(m, 2, 0, 1, 7);
    expect(countBlocks(m)).toBe(3);
    expect(colorCounts(m)).toEqual([{ color: 5, count: 2 }, { color: 7, count: 1 }]);
    const r = rotateModel(m, 1);
    expect([r.X, r.Y, r.Z]).toEqual([2, 1, 3]);
    expect(countBlocks(r)).toBe(3);
    expect(rotateModel(m, 4)).toEqual(m);
  });
});
