// Use UTC only for calendar arithmetic. Never parse or format these dates in a local time zone.
const DAY_MS = 86_400_000;
const ISO_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function utcDay(iso: string) {
  return Date.parse(`${iso}T00:00:00.000Z`) / DAY_MS;
}

export function isCalendarDate(iso: string) {
  if (!ISO_DATE.test(iso) || iso.startsWith("0000")) return false;
  const day = utcDay(iso);
  return Number.isFinite(day) && new Date(day * DAY_MS).toISOString().slice(0, 10) === iso;
}

export function dayOffset(start: string, day: string) {
  return utcDay(day) - utcDay(start);
}

export function deadlineDaysLate(deadline: string, finalWorkDate: string) {
  return Math.max(0, dayOffset(deadline, finalWorkDate));
}

export function dateAtOffset(start: string, offset: number) {
  return new Date((utcDay(start) + offset) * DAY_MS).toISOString().split("T")[0];
}

export function formatDate(iso: string) {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

// Chấp nhận nhiều kiểu gõ: 1/1/2027, 01-01-2027, 1.1.27, 2027-01-01. Năm 2 chữ số hiểu là 20xx.
export function parseDateInput(value: string) {
  const text = value.trim();
  const isoParts = /^([0-9]{4})[-/.]([0-9]{1,2})[-/.]([0-9]{1,2})$/.exec(text);
  const parts = isoParts ? [isoParts[3], isoParts[2], isoParts[1]]
    : /^([0-9]{1,2})\s*[/.\-\s]\s*([0-9]{1,2})\s*[/.\-\s]\s*([0-9]{4}|[0-9]{2})$/.exec(text)?.slice(1);
  if (!parts) return null;
  const [day, month, rawYear] = parts;
  const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isCalendarDate(iso) ? iso : null;
}

export function todayIso() {
  const local = new Date();
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
}
