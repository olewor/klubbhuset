// Admin → Spillere: endringer lagledere har meldt (legg inn / fjern i FIKS), import av spillerlister
// limt inn fra Excel, og hva lagleder krysser av for (depositum, drakt …).
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { collection, deleteDoc, deleteField, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub, type WithId } from '../club';
import { usePlayers } from '../hooks';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { Spinner } from '../components/ui';
import { TeamOptions } from '../components/TeamOptions';
import type { Player, RosterCheck } from '@shared/model';
import { parsePlayerList } from '@shared/referee';
import { plural } from '@shared/text';

const key = (teamId: string, name: string) => `${teamId}|${name.trim().toLowerCase().replace(/\s+/g, ' ')}`;

export function PlayersAdmin() {
  const { clubId, teams } = useClub();
  const players = usePlayers(clubId, null);
  const requests = (players ?? []).filter((p) => p.data.request);
  const count = new Map<string, number>();
  for (const p of players ?? []) if (p.data.request !== 'add') count.set(p.data.teamId, (count.get(p.data.teamId) ?? 0) + 1);
  const own = teams.filter((t) => t.data.active && !t.data.external);
  const withList = own.filter((t) => count.get(t.id));
  const without = own.filter((t) => !count.get(t.id));
  return (
    <div className="cal-layout">
      <div className="cal-main stack" style={{ gap: 18 }}>
        <div className="card stack" style={{ gap: 10 }}>
          <h2>Endringer fra lagledere</h2>
          {players === null ? <Spinner /> : requests.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen endringer venter.</p> : (
            <ul className="list">{requests.map((p) => <RequestRow key={p.id} p={p} />)}</ul>
          )}
        </div>
        <Import players={players ?? []} />
        <div className="card stack" style={{ gap: 8 }}>
          <h2>Spillerlister</h2>
          {withList.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen lag har spillerliste ennå. Importer fra FIKS over.</p> : (
            <ul className="list">
              {withList.map((t) => (
                <li key={t.id} className="spread">
                  <Link to={`/c/${clubId}/lag/${t.id}`}>{t.data.name}</Link>
                  <span className="small muted">{plural(count.get(t.id) ?? 0, 'spiller', 'spillere')}</span>
                </li>
              ))}
            </ul>
          )}
          {without.length > 0 && <p className="small muted" style={{ margin: 0 }}>Uten spillerliste: {without.map((t) => t.data.name).join(', ')}.</p>}
        </div>
      </div>
      <aside>
        <Checks />
        <DeleteTeam players={players ?? []} />
      </aside>
    </div>
  );
}

function RequestRow({ p }: { p: WithId<Player> }) {
  const { clubId, teamById } = useClub();
  const { busy, run } = useRun();
  const d = p.data;
  const ref = doc(db, 'clubs', clubId, 'players', p.id);
  const clear = () => updateDoc(ref, { request: deleteField(), requestNote: deleteField(), updatedAt: Date.now() });
  return (
    <li className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
      <div className="stack" style={{ gap: 0 }}>
        <strong>{d.name}{d.birthYear ? ` (${d.birthYear})` : ''}</strong>
        <span className="small muted">{teamById.get(d.teamId)?.name ?? 'Ukjent lag'} · {d.request === 'add' ? 'ny spiller' : 'skal fjernes'}{d.requestNote ? `: ${d.requestNote}` : ''}</span>
      </div>
      {d.request === 'add' ? (
        <span className="row" style={{ gap: 6 }}>
          <button className="small primary" disabled={busy} onClick={() => run(clear, `${d.name} er lagt inn`)}>Lagt inn i FIKS</button>
          <button className="small danger" disabled={busy} onClick={() => confirm(`Avvise ${d.name}?`) && run(() => deleteDoc(ref), 'Avvist')}>Avvis</button>
        </span>
      ) : (
        <span className="row" style={{ gap: 6 }}>
          <button className="small primary" disabled={busy} onClick={() => run(() => deleteDoc(ref), `${d.name} er fjernet`)}>Fjernet i FIKS</button>
          <button className="small" disabled={busy} onClick={() => run(clear, 'Beholdt')}>Behold</button>
        </span>
      )}
    </li>
  );
}

function Import({ players }: { players: WithId<Player>[] }) {
  const { clubId, teams } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const [text, setText] = useState('');
  const [teamId, setTeamId] = useState('');
  const parsed = useMemo(() => parsePlayerList(text), [text]);
  const byName = new Map(teams.map((t) => [t.data.name.trim().toLowerCase(), t.id]));
  const rows = parsed.rows.map((r) => ({ ...r, teamId: r.team ? byName.get(r.team.trim().toLowerCase()) ?? '' : teamId }));
  const unknown = [...new Set(rows.filter((r) => !r.teamId && r.team).map((r) => r.team!))];
  const existing = new Set(players.map((p) => key(p.data.teamId, p.data.name)));
  const fresh = rows.filter((r) => r.teamId && !existing.has(key(r.teamId, r.name)));
  const missingTeam = rows.some((r) => !r.teamId && !r.team);
  // Med ett lag valgt: spillere i appen som ikke står i listen (kanskje sluttet).
  const inList = new Set(rows.map((r) => key(r.teamId, r.name)));
  const notInList = teamId && !rows.some((r) => r.team) ? players.filter((p) => p.data.teamId === teamId && !p.data.request && !inList.has(key(teamId, p.data.name))) : [];

  const save = () => run(async () => {
    for (let i = 0; i < fresh.length; i += 400) {
      const b = writeBatch(db);
      for (const r of fresh.slice(i, i + 400)) {
        b.set(doc(collection(db, 'clubs', clubId, 'players')), { teamId: r.teamId, name: r.name, ...(r.birthYear ? { birthYear: r.birthYear } : {}), ...(r.position ? { position: r.position } : {}), updatedAt: Date.now(), updatedBy: user?.uid ?? '' });
      }
      await b.commit();
    }
    setText('');
  }, `${plural(fresh.length, 'spiller', 'spillere')} er lagt inn`);
  const removeMissing = () => confirm(`Fjerne ${plural(notInList.length, 'spiller', 'spillere')} som ikke står i listen?`) && run(async () => {
    const b = writeBatch(db);
    notInList.forEach((p) => b.delete(doc(db, 'clubs', clubId, 'players', p.id)));
    await b.commit();
  }, 'Fjernet');

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Importer spillere</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Ta ut spillerlisten fra FIKS eller medlemsregisteret til Excel, merk kolonnene og lim inn her. Appen kjenner igjen
        Navn (eller Fornavn og Etternavn), Fødselsdato eller Fødselsår, Lag og Posisjon. Bare navn, fødselsår og posisjon lagres. Spillere som
        finnes fra før, hoppes over, så du kan importere på nytt.
      </p>
      <label className="field">Lag (når listen ikke har kolonnen Lag)
        <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Velg lag …</option>
          <TeamOptions teams={teams.filter((t) => t.data.active)} />
        </select>
      </label>
      <label className="field">Lim inn fra Excel
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Fornavn\tEtternavn\tFødselsdato\nOla\tNordmann\t12.03.2014'} spellCheck={false} />
      </label>
      {text.trim() && (
        <div className="small stack" style={{ gap: 4 }} aria-live="polite">
          <span>{rows.length} i listen · <strong>{fresh.length} nye</strong> · {rows.length - fresh.length - rows.filter((r) => !r.teamId).length} finnes fra før</span>
          {missingTeam && <span role="alert">Velg lag, eller ta med kolonnen Lag.</span>}
          {unknown.length > 0 && <span role="alert">Ukjente lag: {unknown.join(', ')}. Navnet må være som i appen.</span>}
          {parsed.errors.map((e) => <span key={e} role="alert">{e}</span>)}
          {notInList.length > 0 && (
            <span>Står på laget i appen, men ikke i listen: {notInList.map((p) => p.data.name).join(', ')}. <button className="small ghost" disabled={busy} onClick={removeMissing}>Fjern dem</button></span>
          )}
        </div>
      )}
      <button className="primary" style={{ alignSelf: 'flex-start' }} disabled={busy || fresh.length === 0} onClick={save}>{fresh.length ? `Legg inn ${plural(fresh.length, 'spiller', 'spillere')}` : 'Legg inn spillere'}</button>
    </div>
  );
}

function Checks() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const [list, setList] = useState<RosterCheck[]>(club?.rosterChecks ?? []);
  const [label, setLabel] = useState('');
  const save = (next: RosterCheck[]) => run(async () => { await updateDoc(doc(db, 'clubs', clubId), { rosterChecks: next }); setList(next); }, 'Lagret');
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2>Avkrysning per spiller</h2>
      <p className="small muted" style={{ margin: 0 }}>Det lagleder krysser av for på spillerlisten, for eksempel depositum for drakt eller treningsavgift.</p>
      <ul className="list">
        {list.map((c) => (
          <li key={c.id} className="spread">
            <span>{c.label}</span>
            <button className="small ghost" disabled={busy} onClick={() => confirm(`Fjerne «${c.label}»? Avkrysningene for den skjules.`) && save(list.filter((x) => x.id !== c.id))}>Fjern</button>
          </li>
        ))}
      </ul>
      {list.length < 20 && (
        <div className="row">
          <input aria-label="Ny avkrysning" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Drakt levert" style={{ flex: 1, minWidth: 0 }} />
          <button className="small" disabled={busy || label.trim().length < 2} onClick={() => { save([...list, { id: Math.random().toString(36).slice(2, 8), label: label.trim() }]); setLabel(''); }}>Legg til</button>
        </div>
      )}
    </div>
  );
}

/** Personvern: slett hele spillerlisten for et lag, f.eks. når laget legges ned. */
function DeleteTeam({ players }: { players: WithId<Player>[] }) {
  const { clubId, teams, teamById } = useClub();
  const { busy, run } = useRun();
  const [teamId, setTeamId] = useState('');
  const list = players.filter((p) => p.data.teamId === teamId);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2>Slett spillerliste</h2>
      <p className="small muted" style={{ margin: 0 }}>Spillere som slutter, fjernes fortløpende. Legges et lag ned, sletter du hele listen her.</p>
      <select aria-label="Lag" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
        <option value="">Velg lag …</option>
        <TeamOptions teams={teams} />
      </select>
      <button className="small danger" style={{ alignSelf: 'flex-start' }} disabled={busy || !list.length}
        onClick={() => confirm(`Slette ${list.length === 1 ? '1 spiller' : `alle ${list.length} spillere`} på ${teamById.get(teamId)?.name}?`) && run(async () => {
          for (let i = 0; i < list.length; i += 400) {
            const b = writeBatch(db);
            list.slice(i, i + 400).forEach((p) => b.delete(doc(db, 'clubs', clubId, 'players', p.id)));
            await b.commit();
          }
        }, 'Spillerlisten er slettet')}>
        {list.length ? `Slett ${plural(list.length, 'spiller', 'spillere')}` : 'Slett spillere'}
      </button>
    </div>
  );
}
