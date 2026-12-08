import type { Team } from '@shared/model';
import type { WithId } from '../club';

/** Lag sortert i grupper (f.eks. Barn, Ungdom, Voksen), i samme rekkefølge som lagene. */
export function groupTeams<T extends WithId<Team>>(teams: T[]): { group: string; teams: T[] }[] {
  const out: { group: string; teams: T[] }[] = [];
  for (const t of teams) {
    const g = t.data.group?.trim() ?? '';
    const hit = out.find((x) => x.group === g);
    if (hit) hit.teams.push(t); else out.push({ group: g, teams: [t] });
  }
  return out;
}

/** <option>-er for lag, med <optgroup> når klubben bruker grupper. */
export function TeamOptions({ teams, valuePrefix = '' }: { teams: WithId<Team>[]; valuePrefix?: string }) {
  const groups = groupTeams(teams);
  const opt = (t: WithId<Team>) => <option key={t.id} value={valuePrefix + t.id}>{t.data.name}</option>;
  if (groups.length === 1 && !groups[0].group) return <>{teams.map(opt)}</>;
  return <>{groups.map((g) => <optgroup key={g.group || '-'} label={g.group || 'Andre'}>{g.teams.map(opt)}</optgroup>)}</>;
}
