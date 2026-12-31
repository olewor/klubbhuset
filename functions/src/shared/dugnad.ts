// Hjelpefunksjoner for dugnader. Rene funksjoner uten Firebase, brukt av webappen og testene.
import type { Booking, Dugnad, DugnadRole, DugnadSignup, DugnadTemplate, Team } from './model';
import { DUGNAD_KEEP_DAYS_MAX, DUGNAD_SIGNUP_KEEP_DAYS } from './model';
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
export function validateDugnad(
  d: { title: string; day: string; from?: string; to?: string; teamIds: string[]; roles?: DugnadRole[]; perTeam?: Record<string, number> },
  /** today: dagens dato (YYYY-MM-DD). originalDay: datoen før endring, så en gammel dugnad kan rettes uten å flytte datoen. */
  opts: { today?: string; originalDay?: string } = {},
): string[] {
  const e: string[] = [];
  if (!d.title.trim()) e.push('Dugnaden må ha et navn.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day)) e.push('Velg en dato.');
  else if (opts.today && d.day < opts.today && d.day !== opts.originalDay) e.push('Datoen har passert. Velg en dato fra i dag og fremover.');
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

/** Om det går an å melde seg på: dugnaden må ha oppgaver eller antall per lag. */
export function hasSignup(d: Pick<Dugnad, 'roles' | 'perTeam'>): boolean {
  return (d.roles?.length ?? 0) > 0 || Object.values(d.perTeam ?? {}).some((n) => n > 0);
}

/**
 * Ledige plasser på en oppgave for et lag. Begrenses både av oppgavens antall
 * og av hvor mange laget skal stille med. Infinity = ingen grense.
 */
export function spotsLeft(d: Pick<Dugnad, 'roles' | 'perTeam' | 'taken' | 'takenByTeam'>, role: string, teamId: string): number {
  let left = Infinity;
  const r = d.roles?.find((x) => x.label === role);
  if (d.roles?.length) {
    if (!r) return 0;
    left = r.count - (d.taken?.[role] ?? 0);
  } else if (role !== '') return 0;
  const team = d.perTeam?.[teamId];
  if (team && team > 0) left = Math.min(left, team - (d.takenByTeam?.[teamId] ?? 0));
  return Math.max(0, left);
}

/** Sjekker en påmelding. Gir feilmeldinger på norsk; tom liste = ok. */
export function validateSignup(s: { name: unknown; role: unknown; teamId: unknown }): string[] {
  const e: string[] = [];
  if (typeof s.name !== 'string' || s.name.trim().length < 2 || s.name.trim().length > 80) e.push('Skriv navnet ditt (2–80 tegn).');
  if (typeof s.role !== 'string' || s.role.length > 80) e.push('Ugyldig oppgave.');
  if (typeof s.teamId !== 'string' || !s.teamId) e.push('Velg lag.');
  return e;
}

/** Lagringstiden for påmeldinger i dager, innenfor lovlige grenser. */
export function keepDays(club: { dugnadKeepDays?: number } | undefined): number {
  const n = club?.dugnadKeepDays;
  return typeof n === 'number' && Number.isInteger(n) && n >= 7 && n <= DUGNAD_KEEP_DAYS_MAX ? n : DUGNAD_SIGNUP_KEEP_DAYS;
}

export interface AttendanceRow {
  teamId: string;
  /** Dugnader laget har fått i perioden */
  dugnads: number;
  signedUp: number;
  attended: number;
  /** Påmeldte som er markert som ikke møtt */
  noShow: number;
}

/** Oppmøte per lag for en periode: grunnlaget for rapporten til f.eks. stiftelser og kommunen. */
export function attendanceByTeam(dugnads: Pick<Dugnad, 'teamIds'>[], signups: Pick<DugnadSignup, 'teamId' | 'attended'>[]): AttendanceRow[] {
  const rows = new Map<string, AttendanceRow>();
  const row = (t: string) => {
    let r = rows.get(t);
    if (!r) rows.set(t, (r = { teamId: t, dugnads: 0, signedUp: 0, attended: 0, noShow: 0 }));
    return r;
  };
  for (const d of dugnads) for (const t of d.teamIds) row(t).dugnads++;
  for (const s of signups) {
    const r = row(s.teamId);
    r.signedUp++;
    if (s.attended === true) r.attended++;
    if (s.attended === false) r.noShow++;
  }
  return [...rows.values()];
}
