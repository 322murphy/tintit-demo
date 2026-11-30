/** Input formatting helpers shared by server pages and client forms. */

/** 825 bps → "8.25", 1500 → "15". */
export function bpsToPercentInput(bps: number | null | undefined) {
  if (bps === null || bps === undefined) return "";
  return String(Math.round(bps) / 100);
}

/** 12345 cents → "123.45". */
export function centsToInput(cents: number | null | undefined) {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

/** Date → "YYYY-MM-DDTHH:mm" in the given zone for <input type="datetime-local">. */
export function toLocalInput(date: Date | null | undefined, timeZone: string) {
  if (!date) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export const WEEKDAYS = [
  { key: "1", label: "Monday" },
  { key: "2", label: "Tuesday" },
  { key: "3", label: "Wednesday" },
  { key: "4", label: "Thursday" },
  { key: "5", label: "Friday" },
  { key: "6", label: "Saturday" },
  { key: "0", label: "Sunday" },
];

export const COMMON_TIMEZONES = [
  { value: "America/New_York", label: "Eastern — America/New_York" },
  { value: "America/Detroit", label: "Eastern — America/Detroit" },
  { value: "America/Indiana/Indianapolis", label: "Eastern — America/Indiana/Indianapolis" },
  { value: "America/Chicago", label: "Central — America/Chicago" },
  { value: "America/Denver", label: "Mountain — America/Denver" },
  { value: "America/Boise", label: "Mountain — America/Boise" },
  { value: "America/Phoenix", label: "Mountain (no DST) — America/Phoenix" },
  { value: "America/Los_Angeles", label: "Pacific — America/Los_Angeles" },
  { value: "America/Anchorage", label: "Alaska — America/Anchorage" },
  { value: "Pacific/Honolulu", label: "Hawaii — Pacific/Honolulu" },
  { value: "America/Puerto_Rico", label: "Atlantic — America/Puerto_Rico" },
  { value: "America/Toronto", label: "Canada Eastern — America/Toronto" },
  { value: "America/Vancouver", label: "Canada Pacific — America/Vancouver" },
  { value: "America/Mexico_City", label: "Mexico — America/Mexico_City" },
  { value: "Europe/London", label: "UK — Europe/London" },
  { value: "Australia/Sydney", label: "Australia — Australia/Sydney" },
  { value: "UTC", label: "UTC" },
];
