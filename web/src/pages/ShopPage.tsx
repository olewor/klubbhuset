import { FormEvent, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db, errorText } from '../firebase';
import { useClub } from '../club';
import { api } from '../api';
import { CenterSpinner } from '../components/ui';
import { MAX_QTY, parseOrder, shopClosesDay, shopIsOpen } from '@shared/dugnadShop';
import { formatDayLong, osloDay } from '@shared/time';
import type { Dugnad, DugnadSeller } from '@shared/model';

type Receipt = Awaited<ReturnType<typeof api.placeOrder>>;

/** Bestillingssiden for en salgsdugnad: /c/{klubb}/salg/{dugnad}/{selger}. Åpen for alle, uten innlogging. */
export function ShopPage() {
  const { dugnadId = '', sellerId = '' } = useParams();
  const { clubId, club, teamById } = useClub();
  const [d, setD] = useState<Dugnad | null | undefined>(undefined);
  const [seller, setSeller] = useState<DugnadSeller | null | undefined>(sellerId ? undefined : null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [buyer, setBuyer] = useState({ buyerName: '', buyerPhone: '', buyerEmail: '', comment: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => onSnapshot(doc(db, 'clubs', clubId, 'dugnads', dugnadId), (s) => setD(s.exists() ? (s.data() as Dugnad) : null), () => setD(null)), [clubId, dugnadId]);
  useEffect(() => {
    if (!sellerId) return;
    getDoc(doc(db, 'clubs', clubId, 'dugnadSellers', sellerId))
      .then((s) => setSeller(s.exists() && s.get('dugnadId') === dugnadId ? (s.data() as DugnadSeller) : null))
      .catch(() => setSeller(null));
  }, [clubId, dugnadId, sellerId]);

  if (d === undefined || seller === undefined) return <CenterSpinner />;
  const clubName = club?.shortName ?? club?.name ?? '';
  const frame = (children: React.ReactNode) => (
    <div className="center-page shop-page">
      <div className="card" style={{ width: 'min(560px, 100%)', gap: 14 }}>
        <div className="row" style={{ gap: 10 }}>
          {club?.logoUrl && <img src={club.logoUrl} alt="" style={{ width: 40, height: 40, objectFit: 'contain' }} />}
          <span className="muted">{clubName}</span>
        </div>
        {children}
      </div>
    </div>
  );
  if (!d || d.kind !== 'sale' || !d.shop) return frame(<p style={{ margin: 0 }}>Fant ikke salget. Sjekk lenken.</p>);
  if (sellerId && !seller) return frame(<p style={{ margin: 0 }}>Fant ikke selgeren. Sjekk lenken du fikk.</p>);
  const team = teamById.get(seller?.teamId ?? d.ownerTeamId ?? d.teamIds[0]);
  const heading = <h1 className="display" style={{ fontSize: 32, margin: 0 }}>{d.title}</h1>;
  const who = seller ? <p style={{ margin: 0 }}>Du handler fra <strong>{seller.name}</strong>{team ? ` på ${team.name}` : ''}.</p> : team ? <p style={{ margin: 0 }}>Salget er til {team.name}.</p> : null;

  if (receipt) {
    return frame(
      <>
        {heading}
        <div className="card ok" role="status" style={{ margin: 0, gap: 6 }}>
          <strong>Takk for bestillingen!</strong>
          <span>{receipt.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}</span>
          <span>Sum: <strong>{receipt.total.toLocaleString('nb-NO')} kr</strong></span>
        </div>
        <p style={{ margin: 0, whiteSpace: 'pre-line' }}><strong>Betaling:</strong> {receipt.payment}</p>
        {receipt.delivery && <p style={{ margin: 0 }}><strong>Levering:</strong> {receipt.delivery}</p>}
        {buyer.buyerEmail && <p className="small muted" style={{ margin: 0 }}>Du får en kvittering på e-post.</p>}
        <button onClick={() => { setReceipt(null); setQty({}); }}>Ny bestilling</button>
      </>,
    );
  }
  if (!shopIsOpen(d, osloDay(Date.now()))) return frame(<>{heading}{who}<p style={{ margin: 0 }}>Salget er avsluttet. Takk for interessen!</p></>);
  if (!seller && d.teamIds.length > 1) return frame(<>{heading}<p style={{ margin: 0 }}>Bruk lenken du har fått fra selgeren.</p></>);

  const total = d.shop.products.reduce((a, p) => a + p.price * (qty[p.id] ?? 0), 0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Samme sjekk som på serveren, så feil vises med en gang.
    const local = parseOrder({ ...buyer, qty }, d.shop!);
    if (!local.ok) { setError(local.error); return; }
    setError('');
    setBusy(true);
    try {
      setReceipt(await api.placeOrder({ clubId, dugnadId, sellerId: sellerId || null, qty, ...buyer }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const step = (id: string, by: number) => setQty({ ...qty, [id]: Math.max(0, Math.min(MAX_QTY, (qty[id] ?? 0) + by)) });

  return frame(
    <form className="stack" onSubmit={submit} style={{ gap: 14 }}>
      {heading}
      {who}
      {d.note && <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{d.note}</p>}
      <ul className="list shop-list">
        {d.shop.products.map((p) => (
          <li key={p.id}>
            <span className="grow"><strong>{p.name}</strong><br /><span className="muted">{p.price.toLocaleString('nb-NO')} kr</span></span>
            <span className="qty">
              <button type="button" aria-label={`Færre ${p.name}`} onClick={() => step(p.id, -1)} disabled={!qty[p.id]}>−</button>
              <output aria-label={`Antall ${p.name}`}>{qty[p.id] ?? 0}</output>
              <button type="button" aria-label={`Flere ${p.name}`} onClick={() => step(p.id, 1)}>+</button>
            </span>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0, fontSize: 18 }}>Sum: <strong>{total.toLocaleString('nb-NO')} kr</strong></p>
      <label className="field">Navnet ditt<input required autoComplete="name" maxLength={100} value={buyer.buyerName} onChange={(e) => setBuyer({ ...buyer, buyerName: e.target.value })} /></label>
      <div className="grid-2 drift-form">
        <label className="field">Telefon<input type="tel" autoComplete="tel" maxLength={30} value={buyer.buyerPhone} onChange={(e) => setBuyer({ ...buyer, buyerPhone: e.target.value })} /></label>
        <label className="field">E-post (for kvittering)<input type="email" autoComplete="email" maxLength={200} value={buyer.buyerEmail} onChange={(e) => setBuyer({ ...buyer, buyerEmail: e.target.value })} /></label>
      </div>
      <label className="field">Kommentar (valgfritt)<input maxLength={500} value={buyer.comment} placeholder="F.eks. leveringsadresse" onChange={(e) => setBuyer({ ...buyer, comment: e.target.value })} /></label>
      <p className="small muted" style={{ margin: 0, whiteSpace: 'pre-line' }}>
        <strong>Betaling:</strong> {d.shop.payment}{d.shop.delivery ? `\nLevering: ${d.shop.delivery}` : ''}{'\n'}Bestill senest {formatDayLong(shopClosesDay(d))}.
      </p>
      {error && <p className="help-error" role="alert">{error}</p>}
      <button className="primary big" type="submit" disabled={busy || total === 0}>{busy ? 'Sender …' : `Bestill for ${total.toLocaleString('nb-NO')} kr`}</button>
      <p className="small muted" style={{ margin: 0 }}>Laget bruker navnet og kontaktinfoen bare til denne bestillingen, og den slettes etter salget.</p>
    </form>,
  );
}
