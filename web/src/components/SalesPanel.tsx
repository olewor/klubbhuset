import { FormEvent, useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useRun } from '../useRun';
import { useToast } from './ui';
import type { WithId } from '../club';
import type { Dugnad, DugnadOrder, DugnadSeller, OrderStatus } from '@shared/model';
import { ORDER_STATUS_LABEL, ordersCsv, shopClosesDay, shopIsOpen, summarizeOrders } from '@shared/dugnadShop';
import { formatDayLong, osloDay } from '@shared/time';

export const shopUrl = (clubId: string, dugnadId: string, sellerId?: string) =>
  `${location.origin}/c/${clubId}/salg/${dugnadId}${sellerId ? `/${sellerId}` : ''}`;

function useTeamDocs<T>(clubId: string, col: string, dugnadId: string, teamId: string) {
  const [items, setItems] = useState<WithId<T>[] | null>(null);
  useEffect(() => onSnapshot(
    query(collection(db, 'clubs', clubId, col), where('dugnadId', '==', dugnadId), where('teamId', '==', teamId)),
    (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as T }))),
    () => setItems([]),
  ), [clubId, col, dugnadId, teamId]);
  return items;
}

/** Salget for ett lag: selgere med egne lenker, bestillinger og oppsummering. For lagleder og baneansvarlig. */
export function SalesPanel({ clubId, dugnadId, d, teamId }: { clubId: string; dugnadId: string; d: Dugnad; teamId: string }) {
  const sellers = useTeamDocs<DugnadSeller>(clubId, 'dugnadSellers', dugnadId, teamId);
  const orders = useTeamDocs<DugnadOrder>(clubId, 'dugnadOrders', dugnadId, teamId);
  const [name, setName] = useState('');
  const { busy, run } = useRun();
  const toast = useToast();
  const open = shopIsOpen(d, osloDay(Date.now()));
  const sorted = [...(orders ?? [])].sort((a, b) => b.data.createdAt - a.data.createdAt);
  const sum = summarizeOrders(sorted.map((o) => o.data));
  const products = d.shop?.products ?? [];

  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast('Lenken er kopiert'); } catch { prompt('Kopier lenken:', url); }
  };
  const addSellers = (e: FormEvent) => {
    e.preventDefault();
    const names = name.split(/[,\n]/).map((n) => n.trim()).filter(Boolean).slice(0, 60);
    if (!names.length) return;
    void run(async () => {
      for (const n of names) await addDoc(collection(db, 'clubs', clubId, 'dugnadSellers'), { dugnadId, teamId, name: n.slice(0, 40), createdAt: Date.now() });
      setName('');
    }, names.length === 1 ? 'Selgeren er lagt til' : `${names.length} selgere er lagt til`);
  };
  const setStatus = (id: string, status: OrderStatus) => run(() => updateDoc(doc(db, 'clubs', clubId, 'dugnadOrders', id), { status, updatedAt: Date.now() }));
  const download = () => {
    const blob = new Blob(['\ufeff' + ordersCsv(sorted.map((o) => o.data), products)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bestillinger-${d.title.replace(/[^\wæøåÆØÅ-]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <details className="sales">
      <summary>Salg og bestillinger · {sum.orders} {sum.orders === 1 ? 'bestilling' : 'bestillinger'} · {sum.total.toLocaleString('nb-NO')} kr</summary>
      <div className="stack" style={{ paddingTop: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>
          {open ? `Bestillingssiden er åpen til og med ${formatDayLong(shopClosesDay(d))}.` : 'Bestillingssiden er stengt.'}{' '}
          Del lenken til hver selger. Kjøperne bestiller uten å logge inn, og salget telles på selgeren.
          Bestillingene slettes automatisk en stund etter salget.
        </p>

        <h3 style={{ fontSize: 16, margin: 0 }}>Selgere</h3>
        <p className="small muted" style={{ margin: 0 }}>Skriv bare fornavn. Navnet vises for kjøperen. Flere navn kan skilles med komma.</p>
        <form className="row" onSubmit={addSellers}>
          <input aria-label="Fornavn på selger" value={name} onChange={(e) => setName(e.target.value)} placeholder="Emma, Noah, Sara" style={{ flex: 1, minWidth: 160 }} />
          <button type="submit" disabled={busy || !name.trim()}>Legg til</button>
        </form>
        {sellers && sellers.length > 0 && (
          <ul className="list">
            {[...sellers].sort((a, b) => a.data.name.localeCompare(b.data.name, 'nb')).map((s) => (
              <li key={s.id}>
                <span className="grow"><strong>{s.data.name}</strong> <span className="small muted">{s.data.sold ?? 0} solgt · {(s.data.total ?? 0).toLocaleString('nb-NO')} kr</span></span>
                <button className="small" onClick={() => copy(shopUrl(clubId, dugnadId, s.id))}>Kopier lenke</button>
                <button className="small" aria-label={`Fjern ${s.data.name}`} disabled={busy}
                  onClick={() => { if (confirm(`Fjerne ${s.data.name}? Lenken slutter å virke. Bestillinger som er gjort, blir liggende.`)) void run(() => deleteDoc(doc(db, 'clubs', clubId, 'dugnadSellers', s.id))); }}>✕</button>
              </li>
            ))}
          </ul>
        )}
        {d.teamIds.length === 1 && (
          <div className="row"><span className="small muted grow">Felles lenke uten selger:</span><button className="small" onClick={() => copy(shopUrl(clubId, dugnadId))}>Kopier lenke</button></div>
        )}

        {sum.orders > 0 && (
          <>
            <h3 style={{ fontSize: 16, margin: 0 }}>Oppsummering</h3>
            <div className="table-wrap">
              <table className="drift-table">
                <thead><tr><th>Produkt</th><th className="num">Antall</th><th className="num">Sum</th></tr></thead>
                <tbody>
                  {sum.byProduct.map((p) => <tr key={p.productId}><td>{p.name}</td><td className="num">{p.qty}</td><td className="num">{p.total.toLocaleString('nb-NO')} kr</td></tr>)}
                  <tr><td><strong>Totalt</strong></td><td /><td className="num"><strong>{sum.total.toLocaleString('nb-NO')} kr</strong></td></tr>
                </tbody>
              </table>
            </div>
            {sum.unpaid > 0 && <p className="small" style={{ margin: 0 }}>Ikke merket betalt: {sum.unpaid.toLocaleString('nb-NO')} kr</p>}

            <h3 style={{ fontSize: 16, margin: 0 }}>Bestillinger</h3>
            <ul className="list">
              {sorted.map((o) => (
                <li key={o.id} style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <span className="grow" style={{ minWidth: 200 }}>
                    <strong>{o.data.buyerName}</strong> <span className="small muted">{o.data.sellerName ? `via ${o.data.sellerName}` : 'uten selger'}</span>
                    <br /><span className="small">{o.data.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')} · <strong>{o.data.total.toLocaleString('nb-NO')} kr</strong></span>
                    <br /><span className="small muted">{[o.data.buyerPhone, o.data.buyerEmail, o.data.comment].filter(Boolean).join(' · ')}</span>
                  </span>
                  <label className="row small">Status
                    <select value={o.data.status} disabled={busy} onChange={(e) => setStatus(o.id, e.target.value as OrderStatus)}>
                      {(Object.keys(ORDER_STATUS_LABEL) as OrderStatus[]).map((k) => <option key={k} value={k}>{ORDER_STATUS_LABEL[k]}</option>)}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
            <div><button className="small" onClick={download}>Last ned bestillingene (CSV)</button></div>
          </>
        )}
      </div>
    </details>
  );
}
