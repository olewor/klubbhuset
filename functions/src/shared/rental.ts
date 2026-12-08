// Utleie: prispakker, prisoverslag og sjekk av forespørsler. Rene funksjoner, brukt av webappen og Cloud Functions.
import type { FieldRental, RentalOption } from './model';
import { addDays, atLocal, dayStart, formatDayShort, formatRange, osloDay, osloTime, weekdayOf } from './time';

export const WEEKDAY_NAMES = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];

/** Lengste leie som kan bestilles (f.eks. en hel helg fredag–søndag). */
export const RENTAL_MAX_DAYS = 3;

/**
 * Prisoverslag i hele kroner uten prispakker: timepris × antall timer, men aldri mer enn
 * dagsprisen for hver påbegynte dag. null når rommet ikke har pris.
 */
export function rentalPrice(r: FieldRental | undefined, start: number, end: number): number | null {
  if (!r || end <= start) return null;
  const hours = (end - start) / 3600e3;
  const perHour = r.pricePerHour && r.pricePerHour > 0 ? r.pricePerHour : null;
  const perDay = r.pricePerDay && r.pricePerDay > 0 ? r.pricePerDay : null;
  if (perHour === null && perDay === null) return null;
  const days = Math.ceil(hours / 24);
  const byHour = perHour !== null ? Math.round(perHour * hours) : Infinity;
  const byDay = perDay !== null ? perDay * days : Infinity;
  return Math.min(byHour, byDay);
}

/** Prisen for en prispakke: fast pris, eller timepris med minstepris. */
export function optionPrice(o: RentalOption, start: number, end: number): number {
  if (!o.perHour) return o.amount;
  return Math.max(o.minAmount ?? 0, Math.round(o.amount * Math.max(0, end - start) / 3600e3));
}

/** Pris med medlemsrabatt (prosent), rundet til hele kroner. */
export function withDiscount(price: number, percent: number | undefined): number {
  return percent && percent > 0 ? Math.round(price * (100 - Math.min(percent, 100)) / 100) : price;
}

export function formatKr(n: number): string {
  return `kr ${n.toLocaleString('nb-NO')}`;
}

/** Kort beskrivelse av en pakke: «fredag 16:00 – søndag 18:00», «lørdag eller søndag» … */
export function describeOption(o: RentalOption): string {
  const days = o.days ?? 1;
  const wd = o.weekdays?.length ? o.weekdays : null;
  const dayText = wd ? (wd.length === 5 && wd.every((d, i) => d === i) ? 'mandag–fredag' : wd.map((d) => WEEKDAY_NAMES[d]).join(' eller ')) : '';
  const time = o.from && o.to ? `${o.from}–${o.to === '24:00' ? '00:00' : o.to}` : '';
  if (days > 1 && wd?.length === 1 && o.from && o.to) return `${WEEKDAY_NAMES[wd[0]]} ${o.from} – ${WEEKDAY_NAMES[(wd[0] + days - 1) % 7]} ${o.to}`;
  return [dayText, days > 1 ? `${days} dager` : '', time].filter(Boolean).join(', ');
}

/** Start og slutt for en leie som starter på en dato. Pakkens faste tider går foran det leietaker valgte. */
export function rentalTimes(day: string, from: string, to: string, o?: RentalOption): { start: number; end: number } {
  const days = o?.days ?? 1;
  const f = o?.from ?? from;
  const t = o?.to ?? to;
  const lastDay = addDays(day, days - 1);
  return { start: atLocal(day, f), end: t === '24:00' ? dayStart(addDays(lastDay, 1)) : atLocal(lastDay, t) };
}

/** Hvorfor en pakke ikke kan brukes på en dato (tom liste = ok). */
export function optionErrors(o: RentalOption, day: string, today: string): string[] {
  const e: string[] = [];
  if (o.weekdays?.length && !o.weekdays.includes(weekdayOf(day))) e.push(`«${o.label}» gjelder bare ${o.weekdays.map((d) => WEEKDAY_NAMES[d]).join(' og ')}.`);
  if (o.maxDaysAhead && dayStart(day) - dayStart(today) > o.maxDaysAhead * 86400e3) e.push(`«${o.label}» kan tidligst bestilles ${o.maxDaysAhead} dager før.`);
  return e;
}

/** Deler en leie over flere dager i én booking per dag, så kalenderen viser hver dag riktig. */
export function splitByDay(start: number, end: number): { day: string; start: number; end: number }[] {
  const out: { day: string; start: number; end: number }[] = [];
  let s = start;
  while (s < end) {
    const day = osloDay(s);
    const next = Math.min(end, dayStart(addDays(day, 1)));
    out.push({ day, start: s, end: next });
    s = next;
  }
  return out;
}

/** Sjekker en forespørsel om leie. Gir feilmeldinger på norsk; tom liste = ok. */
export function validateRental(r: { name: unknown; email: unknown; phone?: unknown; organization?: unknown; purpose: unknown; acceptTerms: unknown }): string[] {
  const e: string[] = [];
  const str = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
  if (!str(r.name, 2, 80)) e.push('Skriv navnet ditt (2–80 tegn).');
  if (typeof r.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim()) || r.email.length > 120) e.push('Skriv en gyldig e-postadresse.');
  if (r.phone !== undefined && r.phone !== '' && (typeof r.phone !== 'string' || !/^[+0-9 ()-]{5,20}$/.test(r.phone.trim()))) e.push('Telefonnummeret ser ikke riktig ut.');
  if (r.organization !== undefined && r.organization !== '' && !str(r.organization, 1, 120)) e.push('Navnet på lag eller firma er for langt.');
  if (!str(r.purpose, 3, 1000)) e.push('Skriv kort hva lokalet skal brukes til.');
  if (r.acceptTerms !== true) e.push('Du må godta leievilkårene.');
  return e;
}

/** «fre. 9. jan. kl. 16:00 – søn. 11. jan. kl. 18:00», eller én dato når leien er samme dag. */
export function rentalWhen(start: number, end: number): string {
  const a = osloDay(start);
  const b = osloDay(end - 1);
  const t = (ms: number) => (osloTime(ms) === '00:00' ? '24:00' : osloTime(ms));
  return a === b ? `${formatDayShort(a)} ${formatRange(start, end)}` : `${formatDayShort(a)} kl. ${osloTime(start)} – ${formatDayShort(b)} kl. ${t(end)}`;
}
