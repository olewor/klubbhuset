// Admin: forespørsler om leie, hvilke lokaler som leies ut (med pris) og leievilkårene.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { api } from '../api';
import { Spinner, useToast } from '../components/ui';
import type { RentalRequest } from '@shared/model';
import { formatKr, rentalWhen } from '@shared/rental';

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
        <strong>{fieldById.get(d.fieldId)?.name ?? 'Ukjent lokale'} · {rentalWhen(d.start, d.end)}</strong>
        <span className={`pill ${d.status === 'new' ? 'pending' : ''}`}>{STATUS[d.status]}</span>
      </div>
      <span className="small">{d.organization ? `${d.organization} · ` : ''}{d.name} · <a href={`mailto:${d.email}`}>{d.email}</a>{d.phone && <> · <a href={`tel:${d.phone.replace(/\s/g, '')}`}>{d.phone}</a></>}</span>
      <span className="small" style={{ whiteSpace: 'pre-line' }}>{d.purpose}</span>
      <span className="small muted">{d.option ? `${d.option} · ` : ''}{d.price !== null ? `Pris ${formatKr(d.price)}` : 'Pris etter avtale'}{d.member ? ' (medlem, med rabatt)' : ''} · sendt {new Date(d.createdAt).toLocaleDateString('nb-NO')}{d.reply ? ` · svar: ${d.reply}` : ''}</span>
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
  const [pay, setPay] = useState(club?.rental?.paymentInfo ?? '');
  const [discount, setDiscount] = useState(String(club?.rental?.memberDiscount ?? ''));
  const urlOk = !url || /^https:\/\/\S+$/.test(url.trim());
  const disc = Math.round(Number(discount) || 0);
  const discOk = disc >= 0 && disc <= 100;
  const save = () => run(() => updateDoc(doc(db, 'clubs', clubId), {
    rental: {
      terms: terms.trim(), updatedAt: Date.now(),
      ...(intro.trim() ? { intro: intro.trim() } : {}), ...(url.trim() ? { contractUrl: url.trim() } : {}),
      ...(pay.trim() ? { paymentInfo: pay.trim() } : {}), ...(disc > 0 ? { memberDiscount: disc } : {}),
    },
  }), 'Leievilkårene er lagret');
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Leievilkår</h2>
      <p className="small muted" style={{ margin: 0 }}>Leietaker må godta vilkårene før forespørselen sendes. Utleiesiden vises først når vilkårene er lagt inn og minst ett lokale leies ut.</p>
      <label className="field">Kort tekst øverst (valgfritt)<textarea rows={2} value={intro} onChange={(e) => setIntro(e.target.value)} maxLength={1000} /></label>
      <label className="field">Vilkår<textarea rows={6} value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={10000} placeholder="Betaling, avbestilling, rydding, nøkler, alkohol, ansvar for skader …" /></label>
      <label className="field">Lenke til kontrakt (valgfritt)<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
      {!urlOk && <span className="small" role="alert">Lenken må starte med https://</span>}
      <label className="field">Betaling (valgfritt)
        <textarea rows={2} value={pay} onChange={(e) => setPay(e.target.value)} maxLength={1000} placeholder="For eksempel: Betales på forhånd med Vipps. Leien er booket når den er betalt." />
        <span className="small muted">Vises på utleiesiden og sendes med bekreftelsen.</span>
      </label>
      <label className="field">Medlemsrabatt (%)
        <input type="number" min={0} max={100} value={discount} onChange={(e) => setDiscount(e.target.value)} style={{ width: 90 }} />
        <span className="small muted">0 eller tom: ingen rabatt. Leietaker krysser selv av for at de er medlem.</span>
      </label>
      <button className="small" disabled={busy || !terms.trim() || !urlOk || !discOk} onClick={save}>Lagre vilkår</button>
    </div>
  );
}

function Rooms() {
  const { clubId, fields } = useClub();
  const rooms = fields.filter((f) => f.data.active && f.data.rental?.enabled);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2>Lokaler som leies ut</h2>
      {rooms.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen ennå.</p> : (
        <ul className="list">
          {rooms.map((f) => {
            const r = f.data.rental!;
            const n = r.options?.length ?? 0;
            return (
              <li key={f.id} className="stack" style={{ gap: 0, alignItems: 'stretch' }}>
                <strong>{f.data.name}</strong>
                <span className="small muted">{[r.capacity ? `${r.capacity} personer` : '', n ? `${n} prispakker` : r.pricePerHour || r.pricePerDay ? 'time-/dagspris' : 'pris etter avtale'].filter(Boolean).join(' · ')}</span>
              </li>
            );
          })}
        </ul>
      )}
      <Link className="btn small" style={{ alignSelf: 'flex-start' }} to={`/c/${clubId}/admin?fane=baner`}>Endre under Baner og rom</Link>
    </div>
  );
}
