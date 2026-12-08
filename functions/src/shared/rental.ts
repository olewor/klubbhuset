// Utleie: prisoverslag og sjekk av forespørsler. Rene funksjoner, brukt av webappen og Cloud Functions.
import type { FieldRental } from './model';

/**
 * Prisoverslag i hele kroner: timepris × antall timer, men aldri mer enn dagsprisen
 * for hver påbegynte dag. null når rommet ikke har pris.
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

export function formatKr(n: number): string {
  return `kr ${n.toLocaleString('nb-NO')}`;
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
