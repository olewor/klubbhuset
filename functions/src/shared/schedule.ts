// Faste treningstider for et lag, regnet ut fra ukentlige serier av bookinger.
import type { Booking } from './model';
import { osloTime, weekdayOf } from './time';

export interface WeeklySlot {
  seriesId: string;
  /** 0 = mandag … 6 = søndag */
  weekday: number;
  from: string;
  to: string;
  fieldId: string;
  parts: number[];
  /** Første og siste gjenværende dato i serien («YYYY-MM-DD») */
  firstDay: string;
  lastDay: string;
  count: number;
  pending: boolean;
}

/**
 * Gir én rad per ukentlig serie (trening med seriesId), sortert på ukedag og klokkeslett.
 * Bare bookinger som holder av banen (bekreftet eller venter) tas med.
 */
export function weeklySchedule(bookings: Booking[]): WeeklySlot[] {
  const bySeries = new Map<string, Booking[]>();
  for (const b of bookings) {
    if (!b.seriesId || b.kind !== 'training' || (b.status !== 'confirmed' && b.status !== 'pending')) continue;
    const list = bySeries.get(b.seriesId) ?? [];
    list.push(b);
    bySeries.set(b.seriesId, list);
  }
  const out: WeeklySlot[] = [];
  for (const [seriesId, list] of bySeries) {
    list.sort((a, b) => a.start - b.start);
    const first = list[0];
    out.push({
      seriesId,
      weekday: weekdayOf(first.day),
      from: osloTime(first.start),
      to: osloTime(first.end),
      fieldId: first.fieldId,
      parts: first.parts,
      firstDay: first.day,
      lastDay: list[list.length - 1].day,
      count: list.length,
      pending: list.some((b) => b.status === 'pending'),
    });
  }
  return out.sort((a, b) => a.weekday - b.weekday || a.from.localeCompare(b.from));
}
