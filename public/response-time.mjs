const koreanTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3,
});

export function responseTime(value) {
  const text = String(value ?? "").trim();
  if (!text) return NaN;
  if (/^\d{4}-\d{2}-\d{2}T/iu.test(text) && /(?:Z|[+-]\d{2}:?\d{2})$/iu.test(text)) return Date.parse(text);
  const dateTime = text.match(/^(\d{1,4})[.\/-]\s*(\d{1,2})[.\/-]\s*(\d{1,4})[., T\s]+(.+)$/iu);
  if (!dateTime) return NaN;
  const [, first, middle, last, time] = dateTime;
  const parts = time.match(/^(?:(오전|오후|AM|PM)\s*)?(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(오전|오후|AM|PM)?\s*(?:GMT\s*([+-]\d{1,2})(?::?(\d{2}))?)?$/iu);
  if (!parts) return NaN;
  const [, before, hours, minutes, seconds = "0", millis = "", after, zone, zoneMinutes] = parts;
  const [year, month, day] = first.length === 4 ? [first, middle, last] : [last, first, middle];
  let hour = Number(hours);
  const period = (before ?? after ?? "").toUpperCase();
  if (period) hour = hour % 12 + (period === "오후" || period === "PM" ? 12 : 0);
  const offset = zone === undefined ? 9 * 60 : Number(zone) * 60 + (zone.startsWith("-") ? -1 : 1) * Number(zoneMinutes ?? 0);
  const date = Date.UTC(Number(year), Number(month) - 1, Number(day), hour, Number(minutes), Number(seconds), Number(millis.padEnd(3, "0")));
  return date - offset * 60_000;
}

export function formatResponseTime(value) {
  const time = responseTime(value);
  return Number.isFinite(time) ? koreanTime.format(time) : value || "응답 시각 없음";
}
