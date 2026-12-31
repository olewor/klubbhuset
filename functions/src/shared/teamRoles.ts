// Roller rundt lagene (trener, lagleder o.l.). Bare en tittel som vises; tilgangen styres av Member.role og teamIds.

/** Standard når klubben ikke har valgt egne roller. */
export const DEFAULT_TEAM_ROLES = ['Trener', 'Lagleder', 'Dugnadsansvarlig'];
export const MAX_TEAM_ROLES = 12;
export const MAX_TITLES = 4;

export function teamRoles(club: { teamRoles?: string[] } | null | undefined): string[] {
  return club?.teamRoles?.length ? club.teamRoles : DEFAULT_TEAM_ROLES;
}

/** Rydder titler: trimmer, fjerner tomme og like, og begrenser antall og lengde. */
export function cleanTitles(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const t = x.trim().slice(0, 40);
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, MAX_TITLES);
}

/** «Trener og lagleder», «Trener, lagleder og dugnadsansvarlig». */
export function titleText(titles: string[] | undefined, fallback = 'Lagleder'): string {
  const t = (titles ?? []).filter(Boolean);
  if (!t.length) return fallback;
  const lower = t.map((x, i) => (i === 0 ? x : x.charAt(0).toLowerCase() + x.slice(1)));
  return lower.length === 1 ? lower[0] : `${lower.slice(0, -1).join(', ')} og ${lower[lower.length - 1]}`;
}

/** Personer med roller på et lag, sortert etter rollenes rekkefølge i klubben og så navn. */
export function staffForTeam<T extends { name: string; titles?: string[]; teamIds: string[] }>(people: T[], teamId: string, roles: string[]): T[] {
  const rank = (p: T) => {
    const i = Math.min(...(p.titles ?? []).map((t) => roles.indexOf(t)).filter((n) => n >= 0));
    return Number.isFinite(i) ? i : roles.length;
  };
  return people.filter((p) => p.teamIds.includes(teamId)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'nb'));
}
