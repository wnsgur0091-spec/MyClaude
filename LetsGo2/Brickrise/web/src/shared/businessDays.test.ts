import { describe, expect, it } from "vitest";
import { addBusinessDays, kstDay } from "./businessDays";

const at = (s: string) => new Date(s + "+09:00");

describe("영업일", () => {
  it("실제 테스트 주문: 12/14(월) 결제 → 발송기한 12/21(월) (판매자센터 표시와 같음)", () => {
    expect(kstDay(addBusinessDays(at("2026-12-14T17:16:41"), 5))).toBe("2026-12-21");
  });
  it("주말과 공휴일(추석·대체공휴일)을 건너뛴다", () => {
    expect(kstDay(addBusinessDays(at("2026-09-23T10:00:00"), 5))).toBe("2026-10-02"); // 9/24~25 추석, 9/26~27 주말
    expect(kstDay(addBusinessDays(at("2026-12-24T23:50:00"), 1))).toBe("2026-12-28"); // 12/25 성탄절, 주말
  });
});
