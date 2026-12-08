// Banebruk per lag: hvor mange treninger hvert lag har hatt på utvalgte baner i en periode.
// Brukes til rapporten under Admin → Banebruk, for eksempel for å fakturere eksterne lag.
import type { Booking, PartCount, UsageReportSettings } from './model';
import { addDays, dayStart } from './time';

export interface UsageCell {
  /** Antall treninger (bookinger) */
  sessions: number;
  /** Timer på banen, uansett hvor stor del av banen */
  hours: number;
  /** Timer omregnet til hel bane (halv bane i to timer = én banetime) */
  fieldHours: number;
}

export interface UsageRow {
  teamId: string;
  periods: UsageCell[];
  total: UsageCell;
}

const empty = (): UsageCell => ({ sessions: 0, hours: 0, fieldHours: 0 });

/** Første og siste tidspunkt rapporten dekker (til og med siste dag i siste periode). */
export function usageRange(s: UsageReportSettings): { start: number; end: number } | null {
  if (!s.periods.length) return null;
  const from = s.periods.map((p) => p.from).sort()[0];
  const to = s.periods.map((p) => p.to).sort().at(-1)!;
  return { start: dayStart(from), end: dayStart(addDays(to, 1)) };
}

/**
 * Teller bekreftede bookinger med lag per periode. Kamper telles ikke (de er ikke treningsøkter),
 * og heller ikke frigitte tider. Periodene er hele dager, fra og med «from» til og med «to».
 */
export function usageByTeam(bookings: Booking[], s: UsageReportSettings, partsOf: (fieldId: string) => PartCount | undefined): UsageRow[] {
  const fields = new Set(s.fieldIds);
  const rows = new Map<string, UsageRow>();
  for (const b of bookings) {
    if (b.status !== 'confirmed' || !b.teamId || b.kind === 'match' || !fields.has(b.fieldId)) continue;
    const i = s.periods.findIndex((p) => b.day >= p.from && b.day <= p.to);
    if (i < 0) continue;
    let row = rows.get(b.teamId);
    if (!row) rows.set(b.teamId, (row = { teamId: b.teamId, periods: s.periods.map(empty), total: empty() }));
    const hours = (b.end - b.start) / 3600e3;
    const total = partsOf(b.fieldId) ?? 1;
    const share = Math.min(1, b.parts.length / total);
    for (const c of [row.periods[i], row.total]) {
      c.sessions += 1;
      c.hours += hours;
      c.fieldHours += hours * share;
    }
  }
  return [...rows.values()];
}

/** Timer med én desimal, norsk skrivemåte: 1,5 */
export function formatHours(h: number): string {
  return (Math.round(h * 10) / 10).toLocaleString('nb-NO', { maximumFractionDigits: 1 });
}
