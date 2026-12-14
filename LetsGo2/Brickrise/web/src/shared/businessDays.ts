/**
 * 영업일 계산 (한국 시간 기준, 주말·공휴일 제외). 네이버 발송기한('결제 완료 후 영업일 5일 이내')과 같은 기준.
 * 공휴일은 해마다 추가해야 한다 (대체공휴일·선거일 포함). 목록에 없는 해는 주말만 빼고 계산한다.
 */
const HOLIDAYS = new Set([
  // 2026 (제헌절 부활·노동절 신설 반영)
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-02", "2026-05-01", "2026-05-05", "2026-05-25",
  "2026-06-03", "2026-07-17", "2026-08-17", "2026-09-24", "2026-09-25", "2026-10-05", "2026-10-09", "2026-12-25",
  // 2027
  "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-03", "2027-05-05", "2027-05-13", "2027-07-19",
  "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-04", "2027-10-11", "2027-12-27",
]);

const KST = 9 * 3600_000;
const DAY = 86400_000;

/** KST 날짜 문자열 YYYY-MM-DD */
export const kstDay = (d: Date) => new Date(+d + KST).toISOString().slice(0, 10);

/** KST 그날 0시(UTC 시각) */
const kstMidnight = (d: Date) => new Date(Math.floor((+d + KST) / DAY) * DAY - KST);

export function isBusinessDay(d: Date) {
  const wd = new Date(+d + KST).getUTCDay();
  return wd !== 0 && wd !== 6 && !HOLIDAYS.has(kstDay(d));
}

/** from 다음 날부터 영업일 n개째 되는 날의 KST 0시 */
export function addBusinessDays(from: Date, n: number) {
  let d = kstMidnight(from), left = n;
  while (left > 0) {
    d = new Date(+d + DAY);
    if (isBusinessDay(d)) left--;
  }
  return d;
}

/** start(KST 0시) 이후 end까지 지난 영업일 수 (end가 그 사이 영업일의 0시를 넘을 때마다 1) */
export function businessDaysBetween(start: Date, end: Date) {
  let n = 0;
  for (let d = new Date(+kstMidnight(start) + DAY); +d <= +end; d = new Date(+d + DAY)) if (isBusinessDay(d)) n++;
  return n;
}
