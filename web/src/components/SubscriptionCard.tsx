import { FormEvent, useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { api } from '../api';
import { useRun } from '../useRun';
import { Spinner } from './ui';
import {
  PLAN_LABEL, PRICE_HALFYEAR, PRICE_MONTH, STATUS_LABEL, accessUntilOnCancel, formatOrgNumber, trialNoticeDate, type Billing,
} from '@shared/subscription';
import { formatDayLong, osloDay } from '@shared/time';

/** Abonnementet til klubben, under Admin → Innstillinger. Bare baneansvarlig ser det. */
export function SubscriptionCard({ clubId }: { clubId: string }) {
  const [b, setB] = useState<Billing | null | undefined>(undefined);
  const { busy, run } = useRun();
  useEffect(() => onSnapshot(doc(db, 'billing', clubId), (s) => setB(s.exists() && s.get('status') ? (s.data() as Billing) : null), () => setB(null)), [clubId]);

  if (b === undefined) return <div className="card" style={{ maxWidth: 640 }}><Spinner /></div>;
  if (b === null) {
    return (
      <div className="card" style={{ maxWidth: 640 }}>
        <h2>Abonnement</h2>
        <p style={{ margin: 0 }}>Det er ikke registrert noe abonnement for klubben. Ta kontakt med support via «Hjelp».</p>
      </div>
    );
  }
  const today = osloDay(Date.now());
  const until = b.status === 'cancelled' ? b.accessUntil : null;
  const wouldEnd = accessUntilOnCancel(b, today);

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>Abonnement</h2>
      <dl className="sub-dl">
        <div><dt>Status</dt><dd><span className={`pill st-${b.status === 'trial' ? 'new' : b.status === 'active' || b.status === 'free' ? 'customer' : 'closed'}`}>{STATUS_LABEL[b.status]}</span></dd></div>
        {b.status !== 'free' && <div><dt>Gratis til og med</dt><dd>{formatDayLong(b.trialEnds)}</dd></div>}
        {b.plan && b.status !== 'free' && <div><dt>Betaling</dt><dd>{PLAN_LABEL[b.plan]}</dd></div>}
        {until && <div><dt>Full tilgang til og med</dt><dd>{formatDayLong(until)}. Deretter kan dere se alt, men ikke gjøre endringer.</dd></div>}
      </dl>
      {b.status === 'trial' && (
        <p style={{ margin: 0 }}>
          Etter gratisperioden fortsetter dere som før for {PRICE_MONTH} kr i måneden, eller {PRICE_HALFYEAR.toLocaleString('nb-NO')} kr for et halvår:
          betal for fem måneder, få seks. Alle priser inkl. mva. Vil dere ikke fortsette, si opp senest {formatDayLong(trialNoticeDate(b.trialEnds))}.
        </p>
      )}
      {b.status === 'free' ? (
        <p style={{ margin: 0 }}>Klubben har gratis avtale og betaler ikke for Lagtid. Spørsmål om avtalen tar dere via «Hjelp».</p>
      ) : b.status !== 'cancelled' ? (
        <div className="row">
          <button className="danger" disabled={busy} onClick={() => {
            if (!confirm(`Si opp Lagtid? Dere har full tilgang til og med ${formatDayLong(wouldEnd)}. Deretter kan dere se alt, men ikke gjøre endringer.`)) return;
            void run(() => api.cancelSubscription({ clubId }), 'Abonnementet er sagt opp');
          }}>Si opp</button>
          <span className="small muted">
            {b.plan === 'halfyear' ? 'Halvår fornyes automatisk hvis det ikke sies opp senest én måned før perioden slutter.' : b.plan === 'month' ? 'Månedlig kan sies opp når som helst og løper ut måneden.' : ''}
          </span>
        </div>
      ) : until && today <= until ? (
        <div className="row"><button disabled={busy} onClick={() => run(() => api.cancelSubscription({ clubId, undo: true }), 'Oppsigelsen er angret')}>Angre oppsigelsen</button></div>
      ) : (
        <p style={{ margin: 0 }}>Vil dere starte igjen, ta kontakt via «Hjelp».</p>
      )}
      <BillingContact clubId={clubId} b={b} />
    </div>
  );
}

function BillingContact({ clubId, b }: { clubId: string; b: Billing }) {
  const [v, setV] = useState({ contactName: b.contactName, contactEmail: b.contactEmail, orgNumber: formatOrgNumber(b.orgNumber) });
  const { busy, run } = useRun();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => api.updateBillingContact({ clubId, ...v }), 'Lagret'); };
  return (
    <form className="stack" onSubmit={submit} style={{ borderTop: '1px solid var(--line-2)', paddingTop: 12 }}>
      <strong>Faktura</strong>
      <p className="small muted" style={{ margin: 0 }}>Faktura sendes forskuddsvis på e-post, aldri etterskuddsvis. Halvår følger sesongen: 1. mars–31. august og 1. september–28./29. februar.</p>
      <div className="grid-2 drift-form">
        <label className="field">Kontaktperson<input required value={v.contactName} maxLength={100} onChange={(e) => setV({ ...v, contactName: e.target.value })} /></label>
        <label className="field">E-post for faktura<input required type="email" value={v.contactEmail} maxLength={200} onChange={(e) => setV({ ...v, contactEmail: e.target.value })} /></label>
        <label className="field">Organisasjonsnummer<input required inputMode="numeric" value={v.orgNumber} maxLength={11} onChange={(e) => setV({ ...v, orgNumber: e.target.value })} /></label>
      </div>
      <div><button type="submit" disabled={busy}>Lagre</button></div>
    </form>
  );
}
