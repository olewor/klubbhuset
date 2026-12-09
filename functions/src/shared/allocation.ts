// Fordeling av faste treningstider ut fra lagenes ønsker (1., 2., 3. prioritet).
// Rene funksjoner, brukt av webappen og av funksjonen som spør Claude (for å kontrollere svaret).
import type { BookingLock, PartCount, PlanSlot, TrainingRound, TrainingWish, WishShare, WishSlot } from './model';
import { addDays, weekdayOf } from './time';

export interface FieldInfo {
  id: string;
  name: string;
  parts: PartCount;
}

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Hvor mange banedeler et ønske trenger på en bane med `fieldParts` deler. */
export function partsNeeded(fieldParts: number, share: WishShare): number {
  return Math.max(1, Math.floor(fieldParts / share));
}

/** Mulige sammenhengende banedeler for et ønske, i fast rekkefølge (A først). */
export function partBlocks(fieldParts: number, share: WishShare): number[][] {
  const n = partsNeeded(fieldParts, share);
  const out: number[][] = [];
  for (let s = 0; s + n <= fieldParts; s += n) out.push(Array.from({ length: n }, (_, i) => s + i));
  return out;
}

/** Overlapper to økter (samme ukedag, bane, banedel og tid)? */
export function slotsOverlap(a: PlanSlot, b: PlanSlot): boolean {
  return a.weekday === b.weekday && a.fieldId === b.fieldId
    && a.parts.some((p) => b.parts.includes(p))
    && toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

/** Feil i et ønske, som tekst til lagleder. Tom liste = ok. */
export function wishErrors(w: Pick<TrainingWish, 'sessions' | 'options'>, round: Pick<TrainingRound, 'fieldIds' | 'maxSessions' | 'priorities'>): string[] {
  const errs: string[] = [];
  if (!(w.sessions >= 1 && w.sessions <= round.maxSessions)) errs.push(`Velg mellom 1 og ${round.maxSessions} økter i uka.`);
  if (!w.options.length) errs.push('Fyll inn minst 1. prioritet.');
  if (w.options.length > round.priorities) errs.push(`Maks ${round.priorities} prioriteringer.`);
  w.options.forEach((o, i) => {
    const label = `${i + 1}. prioritet`;
    if (o.slots.length !== w.sessions) errs.push(`${label}: fyll inn ${w.sessions} økt${w.sessions > 1 ? 'er' : ''}.`);
    o.slots.forEach((s, j) => {
      const where = `${label}, økt ${j + 1}`;
      if (!round.fieldIds.includes(s.fieldId)) errs.push(`${where}: velg bane.`);
      if (!/^\d{2}:\d{2}$/.test(s.start) || !/^\d{2}:\d{2}$/.test(s.end) || toMinutes(s.end) <= toMinutes(s.start)) errs.push(`${where}: sluttid må være etter starttid.`);
      else if (toMinutes(s.end) - toMinutes(s.start) > 240) errs.push(`${where}: maks 4 timer.`);
      if (!(s.weekday >= 0 && s.weekday <= 6)) errs.push(`${where}: velg dag.`);
    });
    const days = o.slots.map((s) => s.weekday);
    if (new Set(days).size !== days.length) errs.push(`${label}: to økter samme dag.`);
  });
  return errs;
}

/** Legg én økt på første ledige banedel. Null hvis den ikke får plass. */
export function placeSlot(slot: WishSlot, taken: PlanSlot[], fields: Map<string, FieldInfo>, priority?: number): PlanSlot | null {
  const f = fields.get(slot.fieldId);
  if (!f) return null;
  for (const parts of partBlocks(f.parts, slot.share)) {
    const cand: PlanSlot = { weekday: slot.weekday, start: slot.start, end: slot.end, fieldId: slot.fieldId, parts, ...(priority ? { priority } : {}) };
    if (!taken.some((t) => slotsOverlap(t, cand))) return cand;
  }
  return null;
}

export interface Suggestion {
  plan: Record<string, PlanSlot[]>;
  /** Lag som ikke fikk alle øktene de ba om */
  short: string[];
  note: string;
}

/**
 * Enkelt, forutsigbart forslag: først prøver alle lag å få hele 1. prioritet (i lagrekkefølgen),
 * så får de som ikke fikk plass, prøve 2. prioritet, og så videre. Til slutt får lag som
 * fortsatt mangler, så mange økter som får plass fra prioriteringene sine.
 */
export function suggestPlan(teamOrder: string[], wishes: Map<string, TrainingWish>, fields: Map<string, FieldInfo>, priorities: number, teamName: (id: string) => string = (id) => id): Suggestion {
  const taken: PlanSlot[] = [];
  const plan: Record<string, PlanSlot[]> = {};
  let waiting = teamOrder.filter((t) => wishes.get(t)?.options.length);
  const got: string[] = [];
  for (let p = 0; p < priorities; p++) {
    const still: string[] = [];
    for (const teamId of waiting) {
      const opt = wishes.get(teamId)!.options[p];
      if (!opt?.slots.length) { still.push(teamId); continue; }
      const placed: PlanSlot[] = [];
      for (const s of opt.slots) {
        const ps = placeSlot(s, [...taken, ...placed], fields, p + 1);
        if (!ps) break;
        placed.push(ps);
      }
      if (placed.length === opt.slots.length) {
        plan[teamId] = placed;
        taken.push(...placed);
        got.push(`${teamName(teamId)}: ${p + 1}. pri`);
      } else still.push(teamId);
    }
    waiting = still;
  }
  // Delvis: ta det som får plass, økt for økt, fra alle prioriteringene.
  const short: string[] = [];
  for (const teamId of waiting) {
    const w = wishes.get(teamId)!;
    const placed: PlanSlot[] = [];
    const usedDays = new Set<number>();
    for (let p = 0; p < w.options.length && placed.length < w.sessions; p++) {
      for (const s of w.options[p].slots) {
        if (placed.length >= w.sessions || usedDays.has(s.weekday)) continue;
        const ps = placeSlot(s, [...taken, ...placed], fields, p + 1);
        if (ps) { placed.push(ps); usedDays.add(s.weekday); }
      }
    }
    plan[teamId] = placed;
    taken.push(...placed);
    short.push(teamId);
  }
  const note = [
    `${got.length} lag fikk en hel prioritering.`,
    short.length ? `${short.length} lag fikk ikke alt: ${short.map((t) => `${teamName(t)} (${plan[t].length} av ${wishes.get(t)!.sessions})`).join(', ')}.` : 'Alle lag fikk det de ba om.',
  ].join(' ');
  return { plan, short, note };
}

export interface PlanConflict {
  a: string;
  b: string;
  slot: PlanSlot;
}

/** Alle par av økter i fordelingen som overlapper. */
export function planConflicts(plan: Record<string, PlanSlot[]>): PlanConflict[] {
  const all = Object.entries(plan).flatMap(([teamId, slots]) => slots.map((slot) => ({ teamId, slot })));
  const out: PlanConflict[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (slotsOverlap(all[i].slot, all[j].slot)) out.push({ a: all[i].teamId, b: all[j].teamId, slot: all[i].slot });
    }
  }
  return out;
}

/** Første dag med riktig ukedag fra og med `from`, og antall uker til og med `to`. */
export function seriesFor(weekday: number, from: string, to: string): { first: string; weeks: number } | null {
  let first = from;
  for (let i = 0; i < 7 && weekdayOf(first) !== weekday; i++) first = addDays(first, 1);
  if (first > to) return null;
  let weeks = 1;
  while (addDays(first, 7 * weeks) <= to) weeks++;
  return { first, weeks };
}

/** Er dagen (YYYY-MM-DD) sperret for booking fra lagledere? */
export function isLockedDay(lock: BookingLock | null | undefined, day: string): boolean {
  if (!lock?.from) return false;
  return day >= lock.from && (!lock.to || day <= lock.to);
}

/** Melding til lagleder når en dag er sperret. */
export function lockMessage(lock: BookingLock): string {
  const base = 'Klubben fordeler treningstider i denne perioden, så booking er stengt for lagledere. Send ønsker via treningsønskene i stedet.';
  return lock.note?.trim() ? `${base} ${lock.note.trim()}` : base;
}
