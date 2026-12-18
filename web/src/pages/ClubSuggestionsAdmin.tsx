import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { useToast } from '../components/ui';
import { CLUB_SUGGESTION_STATUS, type ClubSuggestion, type ClubSuggestionStatus } from '@shared/clubSuggestion';
import { formatDayShort, osloDay } from '@shared/time';

/** Admin → Forslag: klubbens forslagskasse, med innstillinger og lenke til skjemaet. */
export function ClubSuggestionsAdmin() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const [list, setList] = useState<WithId<ClubSuggestion>[] | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [enabled, setEnabled] = useState(!!club?.suggestionBox?.enabled);
  const [info, setInfo] = useState(club?.suggestionBox?.info ?? '');
  const url = `${location.origin}/c/${clubId}/forslag`;

  useEffect(() => onSnapshot(query(collection(db, 'clubs', clubId, 'suggestions'), orderBy('createdAt', 'desc')),
    (s) => setList(s.docs.map((d) => ({ id: d.id, data: d.data() as ClubSuggestion }))), () => setList([])), [clubId]);

  const setStatus = (id: string, status: ClubSuggestionStatus) =>
    run(() => updateDoc(doc(db, 'clubs', clubId, 'suggestions', id), { status, updatedAt: Date.now() }));
  const shown = (list ?? []).filter((s) => filter === 'all' || s.data.status !== 'done');
  const fresh = (list ?? []).filter((s) => s.data.status === 'new').length;

  return (
    <div className="cal-layout">
      <div className="cal-main card">
        <div className="spread">
          <h2>Forslag{fresh ? ` (${fresh} nye)` : ''}</h2>
          <label className="row small">Vis
            <select value={filter} onChange={(e) => setFilter(e.target.value as 'open' | 'all')}>
              <option value="open">Ikke fulgt opp</option>
              <option value="all">Alle</option>
            </select>
          </label>
        </div>
        {!list ? null : shown.length === 0 ? <p className="muted" style={{ margin: 0 }}>{list.length ? 'Alle forslag er fulgt opp.' : 'Ingen forslag ennå.'}</p> : (
          <ul className="list">
            {shown.map((r) => {
              const s = r.data;
              return (
                <li key={r.id} className="stack" style={{ gap: 4, alignItems: 'stretch', textAlign: 'left' }}>
                  <div className="spread" style={{ gap: 8 }}>
                    <strong>{s.name || 'Anonym'}</strong>
                    <span className={`pill ${s.status === 'new' ? 'st-new' : s.status === 'read' ? 'st-customer' : ''}`}>{CLUB_SUGGESTION_STATUS[s.status]}</span>
                  </div>
                  <p className="case-text" style={{ margin: 0 }}>{s.message}</p>
                  <span className="small muted">
                    {formatDayShort(osloDay(s.createdAt))}
                    {s.email && <> · <a href={`mailto:${s.email}?subject=${encodeURIComponent('Forslaget ditt')}`}>Svar på e-post</a></>}
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    {s.status === 'new' && <button className="small" disabled={busy} onClick={() => setStatus(r.id, 'read')}>Lest</button>}
                    {s.status !== 'done' && <button className="small" disabled={busy} onClick={() => setStatus(r.id, 'done')}>Fulgt opp</button>}
                    {s.status === 'done' && <button className="small" disabled={busy} onClick={() => setStatus(r.id, 'read')}>Åpne igjen</button>}
                    <button className="small danger" disabled={busy} onClick={() => confirm('Slette forslaget nå?') && run(() => deleteDoc(doc(db, 'clubs', clubId, 'suggestions', r.id)), 'Slettet')}>Slett</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <aside>
        <div className="card stack" style={{ gap: 10 }}>
          <h2>Forslagskassen</h2>
          <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Ta imot forslag</label>
          <label className="field">Tekst øverst (valgfritt)<textarea rows={4} maxLength={2000} value={info} onChange={(e) => setInfo(e.target.value)} placeholder="For eksempel hva dere gjerne vil ha forslag om, og hvem som leser dem" /></label>
          <button className="primary small" disabled={busy} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId), { suggestionBox: { enabled, info: info.trim() } }), 'Lagret')}>Lagre</button>
          <p className="small muted" style={{ margin: 0 }}>Alle kan sende forslag, også foreldre uten innlogging, og velge å være anonyme. Du får varsel om nye forslag. Forslagene slettes etter ett år.</p>
          {club?.suggestionBox?.enabled && (
            <div className="stack" style={{ gap: 6 }}>
              <span className="small">Lenke til nettsiden, Spond eller Facebook:</span>
              <code className="small" style={{ wordBreak: 'break-all' }}>{url}</code>
              <button className="small" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Lenken er kopiert'))}>Kopier lenken</button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
