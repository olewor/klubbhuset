// Admin: forespørsler om leie, hvilke lokaler som leies ut (med pris) og leievilkårene.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { api } from '../api';
import { Spinner, useToast } from '../components/ui';
import type { FieldRental, RentalRequest } from '@shared/model';
import { formatKr } from '@shared/rental';
import { formatDayShort, formatRange } from '@shared/time';

const STATUS: Record<RentalRequest['status'], string> = { new: 'Ny', approved: 'Godkjent', declined: 'Avslått', cancelled: 'Avlyst' };

function useRentalRequests(clubId: string) {
  const [items, setItems] = useState<WithId<RentalRequest>[] | null>(null);
  useEffect(() => {
    const q = query(collection(db, 'clubs', clubId, 'rentalRequests'), orderBy('createdAt', 'desc'), limit(100));
    return onSnapshot(q, (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as RentalRequest }))), () => setItems([]));
  }, [clubId]);
  return items;
}

export function RentalAdmin() {
  const { clubId } = useClub();
  const list = useRentalRequests(clubId);
  const open = (list ?? []).filter((r) => r.data.status === 'new');
  const done = (list ?? []).filter((r) => r.data.status !== 'new');
  return (
    <div className="cal-layout">
      <div className="cal-main stack" style={{ gap: 18 }}>
        <div className="card">
          <div className="spread">
            <h2>Forespørsler om leie</h2>
            <Link className="small" to={`/c/${clubId}/leie`}>Se utleiesiden</Link>
          </div>
          {list === null ? <Spinner /> : open.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen nye forespørsler.</p> : (
            <ul className="list">{open.map((r) => <li key={r.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}><RequestView r={r} /></li>)}</ul>
          )}
        </div>
        {done.length > 0 && (
          <div className="card">
            <h2>Behandlet</h2>
            <ul className="list">{done.map((r) => <li key={r.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}><RequestView r={r} /></li>)}</ul>
          </div>
        )}
      </div>
      <aside>
        <Terms />
        <Rooms />
      </aside>
    </div>
  );
}

function RequestView({ r }: { r: WithId<RentalRequest> }) {
  const { clubId, fieldById } = useClub();
  const { busy, run } = useRun();
  const [reply, setReply] = useState('');
  const d = r.data;
  const toast = useToast();
  const review = (approve: boolean) => run(async () => {
    const res = await api.reviewRental({ clubId, requestId: r.id, approve, reply: reply.trim() || undefined });
    const what = approve ? 'Leien er godkjent og lagt i kalenderen.' : 'Forespørselen er avslått.';
    toast(res.emailed ? `${what} Leietaker har fått e-post.` : `${what} E-post kunne ikke sendes, så gi beskjed til ${d.email} selv.`);
  });
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="spread">
        <strong>{fieldById.get(d.fieldId)?.name ?? 'Ukjent lokale'} · {formatDayShort(d.day)} {formatRange(d.start, d.end)}</strong>
        <span className={`pill ${d.status === 'new' ? 'pending' : ''}`}>{STATUS[d.status]}</span>
      </div>
      <span className="small">{d.organization ? `${d.organization} · ` : ''}{d.name} · <a href={`mailto:${d.email}`}>{d.email}</a>{d.phone && <> · <a href={`tel:${d.phone.replace(/\s/g, '')}`}>{d.phone}</a></>}</span>
      <span className="small" style={{ whiteSpace: 'pre-line' }}>{d.purpose}</span>
      <span className="small muted">{d.price !== null ? `Prisoverslag ${formatKr(d.price)}` : 'Ingen pris'} · sendt {new Date(d.createdAt).toLocaleDateString('nb-NO')}{d.reply ? ` · svar: ${d.reply}` : ''}</span>
      {d.status === 'new' && (
        <>
          <label className="field small">Melding til leietaker (valgfritt)
            <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={2000} placeholder="For eksempel nøkkelhenting, eller hvorfor tiden ikke passer" />
          </label>
          <div className="row">
            <button className="primary small" disabled={busy} onClick={() => review(true)}>Godkjenn og book</button>
            <button className="small danger" disabled={busy} onClick={() => review(false)}>Avslå</button>
          </div>
        </>
      )}
    </div>
  );
}

function Terms() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const [terms, setTerms] = useState(club?.rental?.terms ?? '');
  const [intro, setIntro] = useState(club?.rental?.intro ?? '');
  const [url, setUrl] = useState(club?.rental?.contractUrl ?? '');
  const urlOk = !url || /^https:\/\/\S+$/.test(url.trim());
  const save = () => run(() => updateDoc(doc(db, 'clubs', clubId), {
    rental: { terms: terms.trim(), updatedAt: Date.now(), ...(intro.trim() ? { intro: intro.trim() } : {}), ...(url.trim() ? { contractUrl: url.trim() } : {}) },
  }), 'Leievilkårene er lagret');
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Leievilkår</h2>
      <p className="small muted" style={{ margin: 0 }}>Leietaker må godta vilkårene før forespørselen sendes. Utleiesiden vises først når vilkårene er lagt inn og minst ett lokale leies ut.</p>
      <label className="field">Kort tekst øverst (valgfritt)<textarea rows={2} value={intro} onChange={(e) => setIntro(e.target.value)} maxLength={1000} /></label>
      <label className="field">Vilkår<textarea rows={6} value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={10000} placeholder="Betaling, avbestilling, rydding, nøkler, alkohol, ansvar for skader …" /></label>
      <label className="field">Lenke til kontrakt (valgfritt)<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
      {!urlOk && <span className="small" role="alert">Lenken må starte med https://</span>}
      <button className="small" disabled={busy || !terms.trim() || !urlOk} onClick={save}>Lagre vilkår</button>
    </div>
  );
}

function Rooms() {
  const { clubId, fields } = useClub();
  const { busy, run } = useRun();
  const active = fields.filter((f) => f.data.active);
  const set = (id: string, rental: FieldRental) => run(() => updateDoc(doc(db, 'clubs', clubId, 'fields', id), { rental }));
  const num = (v: string) => { const n = Math.round(Number(v)); return v.trim() && Number.isFinite(n) && n >= 0 ? n : undefined; };
  const clean = (r: FieldRental): FieldRental => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== '')) as unknown as FieldRental;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Lokaler som leies ut</h2>
      <p className="small muted" style={{ margin: 0 }}>Kryss av for det som kan leies, og skriv inn pris. Prisen vises på utleiesiden, og leietaker ser et overslag.</p>
      <ul className="list">
        {active.map((f) => {
          const r = f.data.rental ?? { enabled: false };
          return (
            <li key={f.id} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <label className="check" style={{ margin: 0 }}>
                <input type="checkbox" checked={r.enabled} disabled={busy} onChange={(e) => set(f.id, clean({ ...r, enabled: e.target.checked }))} />
                <span>{f.data.name}{f.data.group && <span className="muted small"> · {f.data.group}</span>}</span>
              </label>
              {r.enabled && (
                <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <label className="field small">Per time (kr)<input type="number" min={0} defaultValue={r.pricePerHour ?? ''} onBlur={(e) => set(f.id, clean({ ...r, pricePerHour: num(e.target.value) }))} style={{ width: 100 }} /></label>
                  <label className="field small">Per dag (kr)<input type="number" min={0} defaultValue={r.pricePerDay ?? ''} onBlur={(e) => set(f.id, clean({ ...r, pricePerDay: num(e.target.value) }))} style={{ width: 100 }} /></label>
                  <label className="field small">Personer<input type="number" min={0} defaultValue={r.capacity ?? ''} onBlur={(e) => set(f.id, clean({ ...r, capacity: num(e.target.value) }))} style={{ width: 80 }} /></label>
                  <label className="field small" style={{ flex: 1, minWidth: 160 }}>Merknad<input defaultValue={r.priceNote ?? ''} maxLength={200} onBlur={(e) => set(f.id, clean({ ...r, priceNote: e.target.value.trim() || undefined }))} /></label>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
