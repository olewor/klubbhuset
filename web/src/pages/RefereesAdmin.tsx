// Admin → Dommere: dommerlisten med kontonummer, satser for honorar, og utbetaling av det
// lagledere har registrert (godkjenn, skriv ut kvitteringer, last ned til nettbanken, marker som betalt).
import { useState } from 'react';
import { addDoc, collection, doc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { useClub, type WithId } from '../club';
import { useReferees, useRefereePayouts } from '../hooks';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { Spinner } from '../components/ui';
import type { Referee, RefereeFee, RefereePayout } from '@shared/model';
import { accountDigits, formatAccountNo, groupPayouts, validAccountNo, type PayoutGroup } from '@shared/referee';
import { formatKr } from '@shared/rental';
import { formatDayShort, osloDay } from '@shared/time';

type Tab = 'new' | 'approved' | 'paid';

export function RefereesAdmin() {
  const { clubId } = useClub();
  const referees = useReferees(clubId);
  const [tab, setTab] = useState<Tab>('new');
  const payouts = useRefereePayouts(clubId, { status: tab === 'paid' ? ['paid', 'rejected'] : [tab] });
  const accountOf = (id: string) => referees?.find((r) => r.id === id)?.data.accountNo;
  return (
    <div className="cal-layout">
      <div className="cal-main card stack" style={{ gap: 12 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h2>Utbetalinger</h2>
          <div className="segmented" role="tablist">
            {([['new', 'Nye'], ['approved', 'Til utbetaling'], ['paid', 'Utbetalt']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
        </div>
        {payouts === null || referees === null ? <Spinner /> : payouts.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>{tab === 'new' ? 'Ingen nye registreringer fra lagledere.' : tab === 'approved' ? 'Ingenting venter på utbetaling.' : 'Ingen utbetalinger ennå.'}</p>
        ) : tab === 'new' ? <NewList list={payouts} referees={referees} />
          : tab === 'approved' ? <PayList groups={groupPayouts(payouts.map((p) => ({ id: p.id, p: p.data })), accountOf)} />
            : <PaidList list={payouts} />}
      </div>
      <aside>
        <Fees />
        <RefereeList referees={referees} />
      </aside>
    </div>
  );
}

function NewList({ list, referees }: { list: WithId<RefereePayout>[]; referees: WithId<Referee>[] }) {
  const { clubId, teamById } = useClub();
  const { busy, run } = useRun();
  const set = (ids: string[], status: RefereePayout['status']) => run(async () => {
    const b = writeBatch(db);
    ids.forEach((id) => b.update(doc(db, 'clubs', clubId, 'refereePayouts', id), { status, updatedAt: Date.now() }));
    await b.commit();
  }, status === 'approved' ? 'Godkjent' : 'Avvist');
  const addToList = (p: RefereePayout) => run(async () => {
    const ref = await addDoc(collection(db, 'clubs', clubId, 'referees'), { name: p.name, accountNo: p.accountNo!, active: true } satisfies Referee);
    await syncNames(clubId, [...referees, { id: ref.id, data: { name: p.name, accountNo: p.accountNo!, active: true } }]);
  }, `${p.name} er lagt i dommerlisten`);
  return (
    <>
      <ul className="list">
        {list.map(({ id, data: p }) => (
          <li key={id} className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div className="stack" style={{ gap: 0 }}>
              <strong>{p.name} · {formatKr(p.amount)}</strong>
              <span className="small muted">{formatDayShort(p.day)} · {p.match} · {teamById.get(p.teamId)?.name ?? ''} · {p.feeLabel}{p.note ? ` · ${p.note}` : ''}</span>
              {!p.refereeId && <span className="small">Ikke i dommerlisten · konto {formatAccountNo(p.accountNo ?? '')} <button className="link-btn small" disabled={busy} onClick={() => addToList(p)}>Legg i listen</button></span>}
            </div>
            <span className="row" style={{ gap: 6 }}>
              <button className="small primary" disabled={busy} onClick={() => set([id], 'approved')}>Godkjenn</button>
              <button className="small danger" disabled={busy} onClick={() => confirm('Avvise denne?') && set([id], 'rejected')}>Avvis</button>
            </span>
          </li>
        ))}
      </ul>
      <button className="small" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => set(list.map((x) => x.id), 'approved')}>Godkjenn alle ({list.length})</button>
    </>
  );
}

function PayList({ groups }: { groups: PayoutGroup[] }) {
  const { clubId, club, teamById } = useClub();
  const { busy, run } = useRun();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(groups.map((g) => g.key)));
  const chosen = groups.filter((g) => picked.has(g.key));
  const total = chosen.reduce((a, g) => a + g.total, 0);
  const csv = () => {
    const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [['Navn', 'Kontonummer', 'Beløp', 'Melding'].join(';')];
    for (const g of chosen) lines.push([g.name, accountDigits(g.accountNo), String(g.total), `Dommerhonorar ${club?.shortName ?? club?.name ?? ''} ${g.items.length} kamp${g.items.length > 1 ? 'er' : ''}`].map(esc).join(';'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `dommerhonorar-${osloDay(Date.now())}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const paid = () => confirm(`Markere ${chosen.reduce((a, g) => a + g.items.length, 0)} oppdrag (${formatKr(total)}) som utbetalt?`) && run(async () => {
    const b = writeBatch(db);
    const now = Date.now();
    chosen.flatMap((g) => g.items).forEach((x) => b.update(doc(db, 'clubs', clubId, 'refereePayouts', x.id), { status: 'paid', paidAt: now, updatedAt: now }));
    await b.commit();
  }, 'Markert som utbetalt');
  const toggle = (k: string) => { const n = new Set(picked); if (n.has(k)) n.delete(k); else n.add(k); setPicked(n); };

  return (
    <>
      <ul className="list">
        {groups.map((g) => (
          <li key={g.key} className="stack" style={{ gap: 4, alignItems: 'stretch' }}>
            <label className="check spread" style={{ margin: 0 }}>
              <span className="row" style={{ gap: 8 }}>
                <input type="checkbox" checked={picked.has(g.key)} onChange={() => toggle(g.key)} />
                <strong>{g.name}</strong>
                <span className="small muted">{g.accountNo ? formatAccountNo(g.accountNo) : 'mangler kontonummer'}</span>
              </span>
              <strong>{formatKr(g.total)}</strong>
            </label>
            <span className="small muted" style={{ paddingLeft: 28 }}>{g.items.map((x) => `${formatDayShort(x.p.day)} ${x.p.match} (${teamById.get(x.p.teamId)?.name ?? ''})`).join(' · ')}</span>
          </li>
        ))}
      </ul>
      {chosen.some((g) => !validAccountNo(g.accountNo)) && <div className="alert warn small" role="alert">Noen mangler gyldig kontonummer. Rett det i dommerlisten.</div>}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <strong>Valgt: {formatKr(total)}</strong>
        <button className="small" disabled={!chosen.length} onClick={() => window.print()}>Skriv ut kvitteringer</button>
        <button className="small" disabled={!chosen.length} onClick={csv}>Last ned CSV til nettbanken</button>
        <button className="small primary" disabled={busy || !chosen.length} onClick={paid}>Marker som utbetalt</button>
      </div>
      <Receipts groups={chosen} />
    </>
  );
}

/** Utbetalingskvittering per dommer, for utskrift (bare .print-area skrives ut). */
function Receipts({ groups }: { groups: PayoutGroup[] }) {
  const { club, teamById } = useClub();
  const today = formatDayShort(osloDay(Date.now()));
  return (
    <div className="print-area">
      {groups.map((g) => (
        <section key={g.key} className="receipt">
          <h1>Utbetaling av dommerhonorar</h1>
          <p><strong>{club?.name}</strong> · {today}</p>
          <dl className="kv">
            <dt>Dommer</dt><dd>{g.name}</dd>
            <dt>Kontonummer</dt><dd>{formatAccountNo(g.accountNo)}</dd>
          </dl>
          <table className="report">
            <thead><tr><th>Dato</th><th>Kamp</th><th>Lag</th><th>Sats</th><th>Beløp</th></tr></thead>
            <tbody>{g.items.map((x) => <tr key={x.id}><td>{formatDayShort(x.p.day)}</td><td>{x.p.match}</td><td>{teamById.get(x.p.teamId)?.name ?? ''}</td><td>{x.p.feeLabel}</td><td>{formatKr(x.p.amount)}</td></tr>)}</tbody>
            <tfoot><tr><th colSpan={4}>Sum</th><td>{formatKr(g.total)}</td></tr></tfoot>
          </table>
          <p className="sign">Attestert av: ______________________ &nbsp; Dato: ____________</p>
          <p className="sign">Utbetalt: ______________________ &nbsp; Dato: ____________</p>
        </section>
      ))}
    </div>
  );
}

function PaidList({ list }: { list: WithId<RefereePayout>[] }) {
  const { teamById } = useClub();
  return (
    <ul className="list">
      {list.slice(0, 200).map(({ id, data: p }) => (
        <li key={id} className="spread">
          <span className="small">{formatDayShort(p.day)} · <strong>{p.name}</strong> · {p.match} · {teamById.get(p.teamId)?.name ?? ''}</span>
          <span className="small">{p.status === 'rejected' ? 'Avvist' : `${formatKr(p.amount)} · utbetalt ${p.paidAt ? new Date(p.paidAt).toLocaleDateString('nb-NO') : ''}`}</span>
        </li>
      ))}
    </ul>
  );
}

/** Navnelisten lagledere velger fra (uten kontonummer). */
async function syncNames(clubId: string, referees: WithId<Referee>[]) {
  const list = referees.filter((r) => r.data.active).map((r) => ({ id: r.id, name: r.data.name })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  await setDoc(doc(db, 'clubs', clubId, 'internal', 'referees'), { list });
}

function RefereeList({ referees }: { referees: WithId<Referee>[] | null }) {
  const { clubId } = useClub();
  const { busy, run } = useRun();
  const [edit, setEdit] = useState<WithId<Referee> | null>(null);
  const [showAll, setShowAll] = useState(false);
  const list = (referees ?? []).filter((r) => showAll || r.data.active);
  const save = (r: WithId<Referee>) => run(async () => {
    const data: Referee = { name: r.data.name.trim(), accountNo: accountDigits(r.data.accountNo), active: r.data.active, ...(r.data.email?.trim() ? { email: r.data.email.trim() } : {}) };
    let id = r.id;
    if (id) await setDoc(doc(db, 'clubs', clubId, 'referees', id), data);
    else id = (await addDoc(collection(db, 'clubs', clubId, 'referees'), data)).id;
    await syncNames(clubId, [...(referees ?? []).filter((x) => x.id !== id), { id, data }]);
    setEdit(null);
  }, 'Dommeren er lagret');
  const valid = !!edit && edit.data.name.trim().length >= 2 && validAccountNo(edit.data.accountNo);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="spread">
        <h2>Dommerliste</h2>
        <button className="small primary" onClick={() => setEdit({ id: '', data: { name: '', accountNo: '', active: true } })}>+ Ny</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Lagledere ser bare navnene. Kontonummer ser bare baneansvarlig.</p>
      {edit && (
        <div className="stack sub-form" style={{ gap: 6 }}>
          <label className="field">Navn<input value={edit.data.name} onChange={(e) => setEdit({ ...edit, data: { ...edit.data, name: e.target.value } })} maxLength={80} /></label>
          <label className="field">Kontonummer<input value={edit.data.accountNo} inputMode="numeric" maxLength={14} onChange={(e) => setEdit({ ...edit, data: { ...edit.data, accountNo: e.target.value } })} />
            {edit.data.accountNo && !validAccountNo(edit.data.accountNo) && <span className="small" role="alert">Ikke gyldig kontonummer.</span>}
          </label>
          <label className="field">E-post (valgfritt)<input type="email" value={edit.data.email ?? ''} onChange={(e) => setEdit({ ...edit, data: { ...edit.data, email: e.target.value } })} maxLength={120} /></label>
          <label className="check"><input type="checkbox" checked={edit.data.active} onChange={(e) => setEdit({ ...edit, data: { ...edit.data, active: e.target.checked } })} />Aktiv (kan velges av lagledere)</label>
          <div className="row"><button className="small primary" disabled={busy || !valid} onClick={() => save(edit)}>Lagre</button><button className="small" onClick={() => setEdit(null)}>Avbryt</button></div>
        </div>
      )}
      {referees === null ? <Spinner /> : (
        <ul className="list">
          {list.map((r) => (
            <li key={r.id} className="spread">
              <div className="stack" style={{ gap: 0 }}>
                <span>{r.data.name}{!r.data.active && <span className="muted small"> (ikke aktiv)</span>}</span>
                <span className="small muted">{formatAccountNo(r.data.accountNo)}</span>
              </div>
              <button className="small ghost" onClick={() => setEdit(r)}>Endre</button>
            </li>
          ))}
        </ul>
      )}
      {(referees ?? []).some((r) => !r.data.active) && <button className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Skjul inaktive' : 'Vis inaktive'}</button>}
    </div>
  );
}

function Fees() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const [list, setList] = useState<RefereeFee[]>(club?.refereeFees ?? []);
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const save = (next: RefereeFee[]) => run(async () => { await updateDoc(doc(db, 'clubs', clubId), { refereeFees: next }); setList(next); }, 'Satsene er lagret');
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2>Satser</h2>
      <p className="small muted" style={{ margin: 0 }}>Lagleder velger sats når dommeren registreres. Uten satser vises ikke dommerregistreringen.</p>
      <ul className="list">
        {list.map((f) => (
          <li key={f.id} className="spread">
            <span>{f.label}</span>
            <span className="row" style={{ gap: 6 }}>{formatKr(f.amount)}<button className="small ghost" disabled={busy} onClick={() => save(list.filter((x) => x.id !== f.id))}>Fjern</button></span>
          </li>
        ))}
      </ul>
      <div className="row">
        <input aria-label="Navn på sats" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="7er-kamp" style={{ flex: 2, minWidth: 0 }} />
        <input aria-label="Beløp i kroner" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="kr" style={{ flex: 1, minWidth: 0 }} />
        <button className="small" disabled={busy || label.trim().length < 2 || !(Number(amount) >= 0) || amount === ''} onClick={() => { save([...list, { id: Math.random().toString(36).slice(2, 8), label: label.trim(), amount: Math.round(Number(amount)) }]); setLabel(''); setAmount(''); }}>Legg til</button>
      </div>
    </div>
  );
}
