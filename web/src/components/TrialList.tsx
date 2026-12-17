import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { TRIAL_STATUS_LABEL, type TrialRequest, type TrialStatus } from '@shared/trial';
import { formatDayShort, osloDay } from '@shared/time';

/**
 * Forespørsler om prøvetrening. Baneansvarlig ser alle, lagleder bare dem som ble sendt til hen.
 * Kontaktinfoen slettes automatisk etter en tid.
 */
export function TrialList({ uid, admin }: { uid: string | null; admin?: boolean }) {
  const { clubId, teamById } = useClub();
  const { busy, run } = useRun();
  const [list, setList] = useState<WithId<TrialRequest>[] | null>(null);
  useEffect(() => {
    const col = collection(db, 'clubs', clubId, 'trialRequests');
    const q = admin ? query(col, orderBy('createdAt', 'desc')) : uid ? query(col, where('leaderUids', 'array-contains', uid)) : null;
    if (!q) { setList([]); return; }
    return onSnapshot(q, (s) => setList(s.docs.map((d) => ({ id: d.id, data: d.data() as TrialRequest })).sort((a, b) => b.data.createdAt - a.data.createdAt)), () => setList([]));
  }, [clubId, uid, admin]);
  if (!list || (list.length === 0 && !admin)) return null;
  const open = list.filter((r) => r.data.status !== 'done');
  const setStatus = (id: string, status: TrialStatus) => run(() => updateDoc(doc(db, 'clubs', clubId, 'trialRequests', id), { status, updatedAt: Date.now() }));

  return (
    <div className="card">
      <h2>Prøvetrening{open.length ? ` (${open.length} åpne)` : ''}</h2>
      {list.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ingen forespørsler ennå.</p> : (
        <ul className="list">
          {list.map((r) => {
            const t = r.data;
            return (
              <li key={r.id} className="stack" style={{ gap: 4 }}>
                <div className="spread" style={{ gap: 8 }}>
                  <strong>{t.childName} ({t.birthYear}{t.gender ? `, ${t.gender}` : ''})</strong>
                  <span className={`pill ${t.status === 'new' ? 'st-new' : t.status === 'done' ? '' : 'st-customer'}`}>{TRIAL_STATUS_LABEL[t.status]}</span>
                </div>
                <span className="small">
                  {t.parentName}
                  {t.phone && <> · <a href={`tel:${t.phone.replace(/\s/g, '')}`}>{t.phone}</a></>}
                  {t.email && <> · <a href={`mailto:${t.email}`}>{t.email}</a></>}
                </span>
                {t.message && <span className="small muted">«{t.message}»</span>}
                <span className="small muted">
                  {formatDayShort(osloDay(t.createdAt))} · {t.teamIds.length ? t.teamIds.map((id) => teamById.get(id)?.name ?? id).join(', ') : 'Ingen lag passet årskullet'} · slettes etter {formatDayShort(t.deleteAfter)}
                </span>
                <div className="row" style={{ gap: 6 }}>
                  {t.status !== 'contacted' && <button className="small" disabled={busy} onClick={() => setStatus(r.id, 'contacted')}>Kontaktet</button>}
                  {t.status !== 'done' && <button className="small" disabled={busy} onClick={() => setStatus(r.id, 'done')}>Ferdig</button>}
                  {t.status === 'done' && <button className="small" disabled={busy} onClick={() => setStatus(r.id, 'new')}>Åpne igjen</button>}
                  {admin && <button className="small danger" disabled={busy} onClick={() => confirm('Slette forespørselen nå?') && run(() => deleteDoc(doc(db, 'clubs', clubId, 'trialRequests', r.id)), 'Slettet')}>Slett</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
