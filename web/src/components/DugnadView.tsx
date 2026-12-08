// Visning av én dugnad: brukes på lagsiden og i admin.
import type { Dugnad, Team } from '@shared/model';
import { DUGNAD_KIND_LABEL, totalNeeded } from '@shared/dugnad';
import { formatDayLong } from '@shared/time';
import { useClub, type WithId } from '../club';
import { groupTeams } from './TeamOptions';

export function dugnadTime(d: Pick<Dugnad, 'from' | 'to'>) {
  return d.from ? (d.to ? `${d.from}–${d.to}` : `kl. ${d.from}`) : '';
}

/** Én dugnad. Med teamId vises hvor mange det laget skal stille med. */
export function DugnadView({ d, teamId, showTeams }: { d: Dugnad; teamId?: string; showTeams?: boolean }) {
  const { teamById, teams } = useClub();
  const mine = teamId ? d.perTeam?.[teamId] : undefined;
  const total = totalNeeded(d.roles);
  const when = [formatDayLong(d.day).replace(/^./, (c) => c.toUpperCase()), dugnadTime(d), d.place].filter(Boolean).join(' · ');
  return (
    <div className="dugnad">
      <div className="dugnad-head">
        <span className={`pill dugnad-${d.kind}`}>{DUGNAD_KIND_LABEL[d.kind]}</span>
        <strong>{d.title}</strong>
      </div>
      <span className="small muted">{when}</span>
      {mine !== undefined && mine > 0 && <span className="dugnad-mine">Laget stiller med <strong>{mine} {mine === 1 ? 'person' : 'personer'}</strong></span>}
      {d.roles && d.roles.length > 0 && (
        <span className="small">
          {d.roles.map((r) => `${r.label}: ${r.count}`).join(' · ')}{d.roles.length > 1 && <span className="muted"> · totalt {total}</span>}
        </span>
      )}
      {showTeams && <span className="small muted">{teamSummary(d, teams.filter((t) => t.data.active), (id) => teamById.get(id)?.name)}</span>}
      {d.note && <span className="small" style={{ whiteSpace: 'pre-line' }}>{d.note}</span>}
    </div>
  );
}

/** «Alle lag», «Alle i Barn (26 lag), G12-1 (6)» osv. Hele grupper uten eget antall slås sammen. */
function teamSummary(d: Dugnad, active: WithId<Team>[], name: (id: string) => string | undefined) {
  const chosen = new Set(d.teamIds);
  const plain = (id: string) => !d.perTeam?.[id];
  if (active.length > 1 && active.every((t) => chosen.has(t.id) && plain(t.id))) return `Alle lag (${active.length})`;
  const parts: string[] = [];
  const done = new Set<string>();
  for (const g of groupTeams(active)) {
    if (g.group && g.teams.length > 1 && g.teams.every((t) => chosen.has(t.id) && plain(t.id))) {
      parts.push(`Alle i ${g.group} (${g.teams.length} lag)`);
      g.teams.forEach((t) => done.add(t.id));
    }
  }
  for (const id of d.teamIds) if (!done.has(id)) parts.push(`${name(id) ?? 'Ukjent lag'}${d.perTeam?.[id] ? ` (${d.perTeam[id]})` : ''}`);
  return parts.join(', ');
}
