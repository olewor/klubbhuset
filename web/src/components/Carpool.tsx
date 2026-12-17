// Samkjøring til bortekamper på lagsiden. Åpen for alle med lenken, uten innlogging, bare fornavn.
import { FormEvent, useEffect, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { api } from '../api';
import { useRun } from '../useRun';
import { RIDE_KIND_LABEL, RIDE_MAX_SEATS, rideSummary, type AwayMatch, type Ride, type RideKind } from '@shared/rides';
import { formatDayShort, osloTime } from '@shared/time';

const MY_RIDES = 'lagtid-rides';
const myRides = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(MY_RIDES) ?? '{}'); } catch { return {}; } };
const saveMine = (v: Record<string, string>) => { try { localStorage.setItem(MY_RIDES, JSON.stringify(v)); } catch { /* privat modus */ } };

type WithId<T> = T & { id: string };

export function Carpool({ clubId, teamId, canEdit }: { clubId: string; teamId: string; canEdit: boolean }) {
  const [matches, setMatches] = useState<WithId<AwayMatch>[] | null>(null);
  const [rides, setRides] = useState<WithId<Ride>[]>([]);
  const [mine, setMine] = useState(myRides);
  const [form, setForm] = useState<{ matchId: string; kind: RideKind } | null>(null);
  const { busy, run } = useRun();

  useEffect(() => {
    let gone = false;
    getDocs(query(collection(db, 'clubs', clubId, 'awayMatches'), where('teamId', '==', teamId), where('kickoff', '>=', Date.now()), orderBy('kickoff'), limit(6)))
      .then((s) => { if (!gone) setMatches(s.docs.map((d) => ({ id: d.id, ...(d.data() as AwayMatch) }))); })
      .catch(() => { if (!gone) setMatches([]); });
    return () => { gone = true; };
  }, [clubId, teamId]);
  useEffect(() => {
    if (!matches?.length) return;
    return onSnapshot(query(collection(db, 'clubs', clubId, 'rides'), where('teamId', '==', teamId)),
      (s) => setRides(s.docs.map((d) => ({ id: d.id, ...(d.data() as Ride) })).sort((a, b) => a.createdAt - b.createdAt)), () => {});
  }, [clubId, teamId, matches?.length]);

  if (!matches || matches.length === 0) return null;

  const remove = (r: WithId<Ride>) => {
    if (!confirm(`Fjerne «${RIDE_KIND_LABEL[r.kind]}: ${r.name}»?`)) return;
    void run(async () => {
      if (mine[r.id]) await api.rideCancel({ clubId, rideId: r.id, token: mine[r.id] });
      else await deleteDoc(doc(db, 'clubs', clubId, 'rides', r.id));
      const next = { ...mine }; delete next[r.id]; setMine(next); saveMine(next);
    }, 'Fjernet');
  };

  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Samkjøring til bortekamper</h2>
      <p className="small muted" style={{ margin: 0 }}>Har du ledige plasser i bilen, eller trenger barnet skyss? Skriv bare fornavnet. Avtal resten i lagets vanlige kanal.</p>
      <ul className="list carpool">
        {matches.map((m) => {
          const list = rides.filter((r) => r.matchId === m.id);
          const sum = rideSummary(list);
          return (
            <li key={m.id} className="stack" style={{ gap: 6 }}>
              <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
                <div className="stack" style={{ gap: 0 }}>
                  <strong>{m.title}</strong>
                  <span className="small muted">{formatDayShort(m.day)} kl. {osloTime(m.kickoff)} · {m.location}</span>
                </div>
                {list.length > 0 && <span className="small">{sum.offered} ledige plasser · {sum.needed} trenger plass</span>}
              </div>
              {list.length > 0 && (
                <ul className="ride-list">
                  {list.map((r) => (
                    <li key={r.id} className={`ride ride-${r.kind}`}>
                      <span className="pill">{r.kind === 'offer' ? `Kjører · ${r.seats} ${r.seats === 1 ? 'plass' : 'plasser'}` : `Trenger ${r.seats} ${r.seats === 1 ? 'plass' : 'plasser'}`}</span>
                      <strong>{r.name}</strong>
                      {r.note && <span className="small muted">{r.note}</span>}
                      {(mine[r.id] || canEdit) && <button className="ghost small" disabled={busy} onClick={() => remove(r)}>Fjern</button>}
                    </li>
                  ))}
                </ul>
              )}
              {form?.matchId === m.id ? (
                <RideForm clubId={clubId} matchId={m.id} kind={form.kind} onDone={(id, token) => {
                  if (id) { const next = { ...mine, [id]: token }; setMine(next); saveMine(next); }
                  setForm(null);
                }} />
              ) : (
                <div className="row" style={{ gap: 8 }}>
                  <button className="small" onClick={() => setForm({ matchId: m.id, kind: 'offer' })}>Jeg kan kjøre</button>
                  <button className="small" onClick={() => setForm({ matchId: m.id, kind: 'need' })}>Trenger plass</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RideForm({ clubId, matchId, kind, onDone }: { clubId: string; matchId: string; kind: RideKind; onDone: (id: string, token: string) => void }) {
  const { busy, run } = useRun();
  const [name, setName] = useState('');
  const [seats, setSeats] = useState(kind === 'offer' ? 3 : 1);
  const [note, setNote] = useState('');
  const [website, setWebsite] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    let res = { rideId: '', token: '' };
    void run(async () => { res = await api.rideAdd({ clubId, matchId, kind, name, seats, note, website }); }, 'Lagt inn')
      .then((ok) => { if (ok) onDone(res.rideId, res.token); });
  };
  return (
    <form className="stack ride-form" style={{ gap: 8 }} onSubmit={submit}>
      <div className="grid-2">
        <label className="field">Fornavn<input required value={name} maxLength={30} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">{kind === 'offer' ? 'Ledige plasser' : 'Hvor mange trenger plass'}
          <select value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
            {Array.from({ length: RIDE_MAX_SEATS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <label className="field">Kommentar (valgfritt)<input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={kind === 'offer' ? 'Kjører fra skolen kl. 16' : 'Kan møte ved klubbhuset'} /></label>
      <label className="sr-only" aria-hidden="true">Nettside<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
      <p className="small muted" style={{ margin: 0 }}>Alle med lenken til lagsiden kan se dette. Ikke skriv telefonnummer eller e-post. Innlegget slettes etter kampen.</p>
      <div className="row">
        <button className="primary small" type="submit" disabled={busy || !name.trim()}>{kind === 'offer' ? 'Tilby plass' : 'Be om plass'}</button>
        <button className="small" type="button" onClick={() => onDone('', '')}>Avbryt</button>
      </div>
    </form>
  );
}
