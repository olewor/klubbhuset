// Tidshjelpere for Europe/Oslo uten eksterne biblioteker.
// Alt lagres i UTC-millisekunder; disse funksjonene oversetter til og fra lokal tid.

export const TZ = 'Europe/Oslo';

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  /** 0 = mandag … 6 = søndag */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export function osloParts(ms: number): LocalParts {
  const p: Record<string, string> = {};
  for (const part of partsFmt.formatToParts(new Date(ms))) p[part.type] = part.value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    weekday: WEEKDAYS[p.weekday] ?? 0,
  };
}

/** Hvor mange ms Oslo ligger foran UTC på et gitt tidspunkt. */
function offsetAt(ms: number): number {
  const p = osloParts(ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(ms / 60000) * 60000;
}

/** Lokal Oslo-tid → UTC-ms. */
export function fromOslo(year: number, month: number, day: number, hour = 0, minute = 0): number {
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  let ms = naive - offsetAt(naive);
  // Én korrigering til håndterer sommertid-overganger.
  const second = naive - offsetAt(ms);
  if (second !== ms) ms = second;
  return ms;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «YYYY-MM-DD» i Oslo-tid. */
export function osloDay(ms: number): string {
  const p = osloParts(ms);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function osloTime(ms: number): string {
  const p = osloParts(ms);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function parseDay(day: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new Error(`Ugyldig dato: ${day}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Start på dagen (00:00 Oslo) som UTC-ms. */
export function dayStart(day: string): number {
  const d = parseDay(day);
  return fromOslo(d.year, d.month, d.day, 0, 0);
}

/** «YYYY-MM-DD» + «HH:MM» → UTC-ms. */
export function atLocal(day: string, hhmm: string): number {
  const d = parseDay(day);
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new Error(`Ugyldig klokkeslett: ${hhmm}`);
  return fromOslo(d.year, d.month, d.day, Number(m[1]), Number(m[2]));
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  const utc = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

/** 0 = mandag … 6 = søndag */
export function weekdayOf(day: string): number {
  const d = parseDay(day);
  return (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
}

export const WEEKDAY_NAMES = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];
export const WEEKDAY_SHORT = ['man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];
export const MONTH_NAMES = [
  'januar', 'februar', 'mars', 'april', 'mai', 'juni',
  'juli', 'august', 'september', 'oktober', 'november', 'desember',
];

/** «torsdag 12. november» */
export function formatDayLong(day: string): string {
  const d = parseDay(day);
  return `${WEEKDAY_NAMES[weekdayOf(day)]} ${d.day}. ${MONTH_NAMES[d.month - 1]}`;
}

/** «tor 12. nov» */
export function formatDayShort(day: string): string {
  const d = parseDay(day);
  return `${WEEKDAY_SHORT[weekdayOf(day)]} ${d.day}. ${MONTH_NAMES[d.month - 1].slice(0, 3)}`;
}

export function formatRange(start: number, end: number): string {
  return `${osloTime(start)}–${osloTime(end)}`;
}

/** Mandagen i uken dagen ligger i. */
export function weekStart(day: string): string {
  return addDays(day, -weekdayOf(day));
}

/** Ukenummer etter ISO 8601 (som i norske kalendere). */
export function isoWeek(day: string): number {
  const thursday = addDays(day, 3 - weekdayOf(day));
  const { year } = parseDay(thursday);
  const jan4 = `${year}-01-04`;
  const week1 = weekStart(jan4);
  const ms = Date.UTC(...ymd(thursday)) - Date.UTC(...ymd(week1));
  return 1 + Math.floor(ms / (7 * 86400000));
}

function ymd(day: string): [number, number, number] {
  const d = parseDay(day);
  return [d.year, d.month - 1, d.day];
}

/** Første og siste dag i måneden. */
export function monthRange(day: string): { first: string; last: string } {
  const { year, month } = parseDay(day);
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  return { first, last: addDays(next, -1) };
}

/** Samme dag i forrige/neste måned (eller siste dag i måneden hvis den ikke finnes). */
export function addMonths(day: string, n: number): string {
  const { year, month, day: d } = parseDay(day);
  const m0 = year * 12 + (month - 1) + n;
  const y = Math.floor(m0 / 12);
  const m = (m0 % 12) + 1;
  const { last } = monthRange(`${y}-${String(m).padStart(2, '0')}-01`);
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, parseDay(last).day)).padStart(2, '0')}`;
}

/** «desember 2026» */
export function formatMonth(day: string): string {
  const d = parseDay(day);
  return `${MONTH_NAMES[d.month - 1]} ${d.year}`;
}
