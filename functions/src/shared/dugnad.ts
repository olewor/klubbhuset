// Hjelpefunksjoner for dugnader. Rene funksjoner uten Firebase, brukt av webappen og testene.
import type { Booking, DugnadRole, DugnadTemplate, Team } from './model';
import { osloDay, osloTime } from './time';

export const DUGNAD_KIND_LABEL = { sale: 'Salgsdugnad', match: 'Kampdugnad', other: 'Dugnad' } as const;

/** Summen av antall på oppgavene. */
export function totalNeeded(roles: DugnadRole[] | undefined): number {
  return (roles ?? []).reduce((n, r) => n + (Number.isFinite(r.count) && r.count > 0 ? Math.floor(r.count) : 0), 0);
}

/**
 * Fordeler et antall personer så jevnt som mulig på lagene.
 * De første lagene får én ekstra når det ikke går opp: 10 på 3 lag = 4, 3, 3.
 */
export function splitCount(total: number, teamIds: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!teamIds.length || total <= 0) return out;
  const base = Math.floor(total / teamIds.length);
  const rest = total - base * teamIds.length;
  teamIds.forEach((id, i) => { out[id] = base + (i < rest ? 1 : 0); });
  return out;
}

/** Avspark for en hjemmekamp: bookingen starter når banen holdes av, altså før avspark. */
export function kickoff(match: Booking, team: Team | undefined): number {
  return match.start + (team?.warmupMinutes ?? 0) * 60000;
}

/** Velger malen for en kamp: malen for laget, ellers en mal uten lag. */
export function templateFor(templates: DugnadTemplate[] | undefined, teamId: string | null): DugnadTemplate | undefined {
  const list = templates ?? [];
  return list.find((t) => t.teamId && t.teamId === teamId) ?? list.find((t) => !t.teamId);
}

/** Forslag til kampdugnad ut fra en kamp og en mal. */
export function dugnadFromMatch(match: Booking, team: Team | undefined, template: DugnadTemplate | undefined) {
  const ko = kickoff(match, team);
  const from = template ? ko - template.arriveMinutes * 60000 : match.start;
  const to = template ? ko + template.doneMinutes * 60000 : match.end;
  return {
    kind: 'match' as const,
    title: `Kampdugnad: ${match.title}`,
    day: osloDay(from),
    from: osloTime(from),
    to: osloDay(to) === osloDay(from) ? osloTime(to) : '23:59',
    roles: (template?.roles ?? []).map((r) => ({ ...r })),
    templateId: template?.id,
  };
}

/** Sjekker en dugnad før lagring. Gir feilmeldinger på norsk; tom liste = ok. */
export function validateDugnad(d: { title: string; day: string; from?: string; to?: string; teamIds: string[]; roles?: DugnadRole[]; perTeam?: Record<string, number> }): string[] {
  const e: string[] = [];
  if (!d.title.trim()) e.push('Dugnaden må ha et navn.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day)) e.push('Velg en dato.');
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (d.from && !t.test(d.from)) e.push('Fra-tiden må skrives som TT:MM.');
  if (d.to && !t.test(d.to)) e.push('Til-tiden må skrives som TT:MM.');
  if (d.from && d.to && t.test(d.from) && t.test(d.to) && d.to <= d.from) e.push('Til-tiden må være etter fra-tiden.');
  if (!d.teamIds.length) e.push('Velg minst ett lag.');
  for (const r of d.roles ?? []) {
    if (!r.label.trim()) e.push('Alle oppgaver må ha et navn.');
    if (!Number.isInteger(r.count) || r.count < 1 || r.count > 500) e.push(`Antall for «${r.label || 'oppgave'}» må være et helt tall fra 1 til 500.`);
  }
  for (const [id, n] of Object.entries(d.perTeam ?? {})) {
    if (!d.teamIds.includes(id)) e.push('Antall per lag gjelder et lag som ikke er valgt.');
    else if (!Number.isInteger(n) || n < 0 || n > 500) e.push('Antall per lag må være et helt tall fra 0 til 500.');
  }
  return [...new Set(e)];
}
