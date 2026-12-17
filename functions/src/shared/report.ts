// Rapport til kommunen og søknader om anleggsmidler: aktivitetstall, banetimer, lag og spillere,
// hentet fra det som allerede ligger i Lagtid. Ren logikk, regnes ut i nettleseren.
import type { Booking, PartCount } from './model';

/** Aldersgruppene idretten og kommunene bruker (NIF). */
export const AGE_GROUPS = ['0–5', '6–12', '13–19', '20–25', '26+'] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

export function ageGroup(birthYear: number, year: number): AgeGroup {
  const age = year - birthYear;
  if (age <= 5) return '0–5';
  if (age <= 12) return '6–12';
  if (age <= 19) return '13–19';
  if (age <= 25) return '20–25';
  return '26+';
}

export interface ActivityCell {
  /** Antall økter, kamper eller arrangementer */
  count: number;
  /** Timer på banen, uansett del */
  hours: number;
  /** Timer omregnet til hel bane */
  fieldHours: number;
}

export interface ActivityReport {
  byField: { fieldId: string; name: string; training: ActivityCell; match: ActivityCell; event: ActivityCell; external: ActivityCell }[];
  total: { training: ActivityCell; match: ActivityCell; event: ActivityCell; external: ActivityCell };
  /** Lag med minst én bekreftet booking i perioden */
  activeTeams: number;
}

const cell = (): ActivityCell => ({ count: 0, hours: 0, fieldHours: 0 });
const add = (c: ActivityCell, hours: number, share: number) => { c.count++; c.hours += hours; c.fieldHours += hours * share; };

/**
 * Aktivitet per bane i perioden (dager fra og med til og med). Bare bekreftede bookinger.
 * Bookinger for eksterne lag telles for seg, så klubbens egen aktivitet ikke blåses opp.
 */
export function activityReport(
  bookings: Pick<Booking, 'fieldId' | 'parts' | 'start' | 'end' | 'day' | 'status' | 'kind' | 'teamId'>[],
  fields: { id: string; name: string; parts: PartCount }[],
  externalTeams: Set<string>,
  from: string,
  to: string,
): ActivityReport {
  const rows = new Map(fields.map((f) => [f.id, { fieldId: f.id, name: f.name, training: cell(), match: cell(), event: cell(), external: cell() }]));
  const total = { training: cell(), match: cell(), event: cell(), external: cell() };
  const teams = new Set<string>();
  for (const b of bookings) {
    const row = rows.get(b.fieldId);
    if (!row || b.status !== 'confirmed' || b.day < from || b.day > to) continue;
    const f = fields.find((x) => x.id === b.fieldId)!;
    const hours = (b.end - b.start) / 3600e3;
    const share = Math.min(1, (b.parts.length || f.parts) / f.parts);
    const key = b.teamId && externalTeams.has(b.teamId) ? 'external' : b.kind;
    add(row[key], hours, share);
    add(total[key], hours, share);
    if (b.teamId && !externalTeams.has(b.teamId)) teams.add(b.teamId);
  }
  return { byField: [...rows.values()], total, activeTeams: teams.size };
}

export interface PlayerStats {
  total: number;
  /** Uten fødselsår */
  unknownAge: number;
  byAge: Record<AgeGroup, number>;
  byTeam: { teamId: string; count: number }[];
}

/** Spillere fra spillerlistene, per aldersgruppe (alder ved utgangen av året) og per lag. */
export function playerStats(players: { teamId: string; birthYear?: number; request?: string }[], year: number): PlayerStats {
  const byAge = Object.fromEntries(AGE_GROUPS.map((g) => [g, 0])) as Record<AgeGroup, number>;
  const byTeam = new Map<string, number>();
  let total = 0, unknownAge = 0;
  for (const p of players) {
    // Spillere lagleder har meldt ut, telles ikke.
    if (p.request === 'remove') continue;
    total++;
    byTeam.set(p.teamId, (byTeam.get(p.teamId) ?? 0) + 1);
    if (p.birthYear) byAge[ageGroup(p.birthYear, year)]++; else unknownAge++;
  }
  return { total, unknownAge, byAge, byTeam: [...byTeam].map(([teamId, count]) => ({ teamId, count })) };
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
