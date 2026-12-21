// Felles sjekker for skjemaene for lag og baner. Gir feilmeldinger på norsk; tom liste = ok.
import type { Field, Team } from './model';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Kalenderlenker må være webcal:// eller https://. */
export function validCalendarUrl(url: string): boolean {
  return /^(https|webcal):\/\/[^\s/]+\.[^\s]+$/i.test(url.trim());
}

export function validateTeam(t: Pick<Team, 'name' | 'icalUrl' | 'matchBlockMinutes' | 'warmupMinutes'>, others: { id: string; name: string }[], ownId: string): string[] {
  const e: string[] = [];
  if (!t.name.trim()) e.push('Laget må ha et navn.');
  else if (others.some((o) => o.id !== ownId && same(o.name, t.name))) e.push(`Det finnes allerede et lag som heter «${t.name.trim()}».`);
  if (t.icalUrl?.trim() && !validCalendarUrl(t.icalUrl)) e.push('Kalenderlenken må begynne med webcal:// eller https://.');
  const block = Number(t.matchBlockMinutes);
  const blockOk = Number.isInteger(block) && block >= 15 && block <= 360;
  if (!blockOk) e.push('«Hold av banen» må være et helt antall minutter fra 15 til 360.');
  const warm = Number(t.warmupMinutes);
  if (!Number.isInteger(warm) || warm < 0 || warm > 120) e.push('«Før avspark» må være et helt antall minutter fra 0 til 120.');
  else if (blockOk && warm >= block) e.push('«Før avspark» må være kortere enn tiden banen holdes av.');
  return e;
}

export function validateField(f: Pick<Field, 'name'>, others: { id: string; name: string }[], ownId: string): string[] {
  const e: string[] = [];
  if (!f.name.trim()) e.push('Banen må ha et navn.');
  else if (others.some((o) => o.id !== ownId && same(o.name, f.name))) e.push(`Det finnes allerede en bane som heter «${f.name.trim()}».`);
  return e;
}
