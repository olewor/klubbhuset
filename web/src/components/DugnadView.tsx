// Visning av én dugnad: brukes på lagsiden, i kalenderen, på Min side og i admin.
// Med påmelding kan foreldre melde seg på en oppgave uten å logge inn.
import { useState } from 'react';
import type { Dugnad, DugnadSignup, Team } from '@shared/model';
import { DUGNAD_KIND_LABEL, hasSignup, keepDays, spotsLeft, totalNeeded, validateSignup } from '@shared/dugnad';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { formatDayLong, osloDay } from '@shared/time';
import { useClub, type WithId } from '../club';
import { groupTeams } from './TeamOptions';
import { api } from '../api';
import { readMySignups, useMySignups, writeMySignups } from '../hooks';
import { useRun } from '../useRun';

export function dugnadTime(d: Pick<Dugnad, 'from' | 'to'>) {
  return d.from ? (d.to ? `${d.from}–${d.to}` : `kl. ${d.from}`) : '';
}

/**
 * Én dugnad. Med teamId vises hvor mange det laget skal stille med.
 * Med id og signup kan man melde seg på; med signups (lagleder/admin) vises navnene.
 */
export function DugnadView({ d, id, teamId, showTeams, signup, signups }: {
  d: Dugnad; id?: string; teamId?: string; showTeams?: boolean; signup?: boolean; signups?: WithId<DugnadSignup>[];
}) {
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
      {d.roles && d.roles.length > 0 && !(signup && id) && (
        <span className="small">
          {d.roles.map((r) => `${r.label}: ${r.count}${d.taken?.[r.label] ? ` (${d.taken[r.label]} påmeldt)` : ''}`).join(' · ')}{d.roles.length > 1 && <span className="muted"> · totalt {total}</span>}
        </span>
      )}
      {showTeams && <span className="small muted">{teamSummary(d, teams.filter((t) => t.data.active), (tid) => teamById.get(tid)?.name)}</span>}
      {d.note && <span className="small" style={{ whiteSpace: 'pre-line' }}>{d.note}</span>}
      {id && (signup || signups) && hasSignup(d) && <SignupBox id={id} d={d} teamId={teamId} signups={signups} canSignup={!!signup} />}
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

/** Oppgavene med ledige plasser, påmelding og (for lagleder/admin) hvem som har meldt seg på. */
function SignupBox({ id, d, teamId, signups, canSignup }: { id: string; d: Dugnad; teamId?: string; signups?: WithId<DugnadSignup>[]; canSignup: boolean }) {
  const { clubId, teamById, member } = useClub();
  const { busy, run } = useRun();
  const mine = useMySignups(clubId).filter((s) => s.dugnadId === id);
  const [open, setOpen] = useState<string | null>(null);
  const [walkIn, setWalkIn] = useState<string | null>(null);
  const today = osloDay(Date.now());
  const past = d.day < today;
  // Lagleder registrerer oppmøte fra dugnadsdagen av.
  const attendance = !!signups && d.day <= today;
  const myTeams = (teamId ? [teamId] : d.teamIds).filter((t) => member?.role === 'admin' || member?.teamIds.includes(t));
  const setAttended = (signupId: string, v: boolean) => run(() => updateDoc(doc(db, 'clubs', clubId, 'dugnadSignups', signupId), { attended: v }));
  const roles = d.roles?.length ? d.roles.map((r) => ({ label: r.label, count: r.count })) : [{ label: '', count: 0 }];
  const teamIds = teamId ? [teamId] : d.teamIds;
  // Ledig for minst ett av lagene som kan velges.
  const left = (role: string) => Math.max(0, ...teamIds.map((t) => spotsLeft(d, role, t)));
  const teamNeed = teamId ? d.perTeam?.[teamId] : undefined;
  const teamTaken = teamId ? d.takenByTeam?.[teamId] ?? 0 : 0;

  const cancel = (signupId: string, token?: string) => run(async () => {
    await api.dugnadCancel({ clubId, signupId, token });
    writeMySignups(clubId, readMySignups(clubId).filter((s) => s.signupId !== signupId));
  }, token ? 'Du er meldt av' : 'Påmeldingen er fjernet');

  return (
    <div className="signup">
      {teamNeed ? <span className="small">Laget: <strong>{teamTaken} av {teamNeed}</strong> påmeldt</span> : null}
      {attendance && <span className="small muted">Kryss av for dem som møtte. Oppmøtet brukes i klubbens dugnadsrapport.</span>}
      <ul className="signup-roles">
        {roles.map((r) => {
          const l = left(r.label);
          const taken = d.taken?.[r.label] ?? 0;
          const names = signups?.filter((s) => s.data.role === r.label && (!teamId || s.data.teamId === teamId)) ?? [];
          return (
            <li key={r.label || '-'}>
              <div className="spread">
                <span>
                  <strong>{r.label || 'Påmelding'}</strong>{' '}
                  <span className="small muted">
                    {r.count ? `${taken} av ${r.count} påmeldt` : `${taken} påmeldt`}
                    {l === 0 ? ' · fullt' : Number.isFinite(l) && r.count && l < r.count - taken ? ` · ${l} ledig for laget` : ''}
                  </span>
                </span>
                {canSignup && !past && l > 0 && open !== r.label && (
                  <button type="button" className="small" onClick={() => setOpen(r.label)} aria-label={`Meld deg på ${r.label || 'dugnaden'}`}>Meld deg på</button>
                )}
                {attendance && myTeams.length > 0 && walkIn !== r.label && (
                  <button type="button" className="small ghost" onClick={() => setWalkIn(r.label)} aria-label={`Legg til en som møtte på ${r.label || 'dugnaden'}`}>+ Møtte uten påmelding</button>
                )}
              </div>
              {r.count > 0 && <span className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (taken / r.count) * 100)}%` }} /></span>}
              {names.length > 0 && (
                <ul className="signup-names">
                  {names.map((s) => (
                    <li key={s.id}>
                      {attendance ? (
                        <label className="check small attended">
                          <input type="checkbox" checked={s.data.attended === true} disabled={busy} onChange={(e) => setAttended(s.id, e.target.checked)} />
                          <span>{s.data.name}{!teamId && d.teamIds.length > 1 && <span className="muted"> · {teamById.get(s.data.teamId)?.name ?? ''}</span>}
                            <span className="muted"> · {s.data.attended === true ? 'møtte' : s.data.attended === false ? 'møtte ikke' : 'ikke registrert'}</span></span>
                        </label>
                      ) : (
                        <span>{s.data.name}{!teamId && d.teamIds.length > 1 && <span className="muted"> · {teamById.get(s.data.teamId)?.name ?? ''}</span>}</span>
                      )}
                      <button type="button" className="small ghost" disabled={busy} onClick={() => { if (confirm(`Fjerne ${s.data.name} fra ${r.label || 'dugnaden'}?`)) cancel(s.id); }}>Fjern</button>
                    </li>
                  ))}
                </ul>
              )}
              {open === r.label && (
                <SignupForm d={d} id={id} role={r.label} teamIds={teamIds.filter((t) => spotsLeft(d, r.label, t) > 0)} fixedTeam={teamId} onDone={() => setOpen(null)} />
              )}
              {walkIn === r.label && (
                <SignupForm d={d} id={id} role={r.label} teamIds={myTeams} fixedTeam={teamId} walkIn onDone={() => setWalkIn(null)} />
              )}
            </li>
          );
        })}
      </ul>
      {mine.length > 0 && (
        <div className="alert ok signup-mine">
          {mine.map((s) => (
            <div key={s.signupId} className="spread">
              <span>Du er påmeldt{s.role ? <> til <strong>{s.role}</strong></> : ''} som {s.name}.</span>
              {!past && <button type="button" className="small" disabled={busy} onClick={() => cancel(s.signupId, s.token)}>Meld av</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SignupForm({ d, id, role, teamIds, fixedTeam, walkIn, onDone }: { d: Dugnad; id: string; role: string; teamIds: string[]; fixedTeam?: string; walkIn?: boolean; onDone: () => void }) {
  const { clubId, club, teamById } = useClub();
  const { busy, run } = useRun();
  const [name, setName] = useState('');
  const [team, setTeam] = useState(fixedTeam ?? (teamIds.length === 1 ? teamIds[0] : ''));
  const [errors, setErrors] = useState<string[]>([]);
  const days = keepDays(club ?? undefined);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateSignup({ name, role, teamId: team });
    setErrors(err);
    if (err.length) return;
    const ok = await run(async () => {
      const r = await api.dugnadSignup({ clubId, dugnadId: id, teamId: team, role, name: name.trim(), ...(walkIn ? { attended: true } : {}) });
      if (!walkIn) writeMySignups(clubId, [...readMySignups(clubId), { ...r, dugnadId: id, teamId: team, role, name: name.trim(), day: d.day }]);
    }, walkIn ? 'Oppmøtet er registrert' : 'Takk! Du er påmeldt.');
    if (ok) onDone();
  };
  return (
    <form className="signup-form" onSubmit={submit}>
      <label className="field">{walkIn ? 'Navn på den som møtte' : 'Navnet ditt'}
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete={walkIn ? 'off' : 'name'} maxLength={80} required />
      </label>
      {!fixedTeam && teamIds.length > 1 && (
        <label className="field">Lag
          <select value={team} onChange={(e) => setTeam(e.target.value)} required>
            <option value="">{walkIn ? 'Velg lag' : 'Velg laget til barnet'}</option>
            {teamIds.map((t) => <option key={t} value={t}>{teamById.get(t)?.name ?? t}</option>)}
          </select>
        </label>
      )}
      {errors.length > 0 && <div className="alert err" role="alert">{errors.join(' ')}</div>}
      <p className="small muted" style={{ margin: 0 }}>
        {walkIn ? 'Bare navnet lagres. ' : 'Vi lagrer bare navnet ditt. Det kan bare ses av laglederen og baneansvarlig. '}
        Det slettes {days === 365 ? 'ett år' : `${days} dager`} etter dugnaden.{walkIn ? '' : ' Skriv ikke barnets navn.'}
      </p>
      <div className="row">
        <button type="submit" className="primary small" disabled={busy}>{walkIn ? 'Registrer oppmøte' : `Meld meg på${role ? ` – ${role}` : ''}`}</button>
        <button type="button" className="small ghost" onClick={onDone}>Avbryt</button>
      </div>
    </form>
  );
}
