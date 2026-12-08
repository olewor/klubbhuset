// Dommer på hjemmekamper: lagleder velger hvem som dømte (fra klubbens dommerliste, eller en
// dommer utenfor listen med kontonummer), og klubben betaler ut fra Admin → Dommere.
import { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub, type WithId } from '../club';
import { useRefereeNames, useRefereePayouts, useTeamBookings, useTodayStart } from '../hooks';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { Spinner } from './ui';
import type { Booking, RefereePayout } from '@shared/model';
import { accountDigits, validAccountNo } from '@shared/referee';
import { formatKr } from '@shared/rental';
import { addDays, formatDayShort, formatRange, osloDay } from '@shared/time';

const STATUS: Record<RefereePayout['status'], string> = { new: 'Sendt', approved: 'Godkjent', paid: 'Utbetalt', rejected: 'Avvist' };
const DAYS_BACK = 60;

export function RefereeCard({ teamIds }: { teamIds: string[] }) {
  const { clubId, club, teamById } = useClub();
  const today = useTodayStart();
  const bookings = useTeamBookings(clubId, teamIds, today - DAYS_BACK * 86400000);
  const payouts = useRefereePayouts(clubId, { teamIds });
  const [open, setOpen] = useState<string | null>(null);
  const [free, setFree] = useState(false);
  const fees = club?.refereeFees ?? [];
  const todayDay = osloDay(today);
  // Hjemmekamper til og med i dag, nyeste først.
  const matches = useMemo(() => (bookings ?? [])
    .filter((b) => b.data.kind === 'match' && b.data.teamId && teamIds.includes(b.data.teamId) && b.data.day <= todayDay && b.data.status !== 'cancelled' && b.data.status !== 'rejected')
    .sort((a, b) => b.data.start - a.data.start), [bookings, teamIds, todayDay]);
  const byBooking = new Map<string, WithId<RefereePayout>[]>();
  for (const p of payouts ?? []) if (p.data.bookingId) byBooking.set(p.data.bookingId, [...(byBooking.get(p.data.bookingId) ?? []), p]);
  const other = (payouts ?? []).filter((p) => !p.data.bookingId && p.data.day >= addDays(todayDay, -DAYS_BACK));
  const missing = matches.filter((m) => !byBooking.has(m.id)).length;

  if (!fees.length) return null;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="spread">
        <h2>Dommere</h2>
        <button className="small" onClick={() => setFree(!free)} aria-expanded={free}>{free ? 'Lukk' : '+ Annen kamp'}</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Velg hvem som dømte hjemmekampene, så betaler klubben ut honoraret.{missing > 0 && <strong> {missing} {missing === 1 ? 'kamp mangler' : 'kamper mangler'} dommer.</strong>}
      </p>
      {free && <PayoutForm teamIds={teamIds} onDone={() => setFree(false)} />}
      {bookings === null || payouts === null ? <Spinner /> : matches.length === 0 && other.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>Ingen hjemmekamper de siste {DAYS_BACK} dagene.</p>
      ) : (
        <ul className="list">
          {matches.map((m) => {
            const list = byBooking.get(m.id) ?? [];
            return (
              <li key={m.id} className="stack" style={{ gap: 6, alignItems: 'stretch' }}>
                <div className="spread">
                  <div className="stack" style={{ gap: 0 }}>
                    <strong>{m.data.title}</strong>
                    <span className="small muted">{formatDayShort(m.data.day)} {formatRange(m.data.start, m.data.end)}{teamIds.length > 1 ? ` · ${teamById.get(m.data.teamId!)?.name ?? ''}` : ''}</span>
                  </div>
                  <button className={`small${list.length ? ' ghost' : ' primary'}`} onClick={() => setOpen(open === m.id ? null : m.id)} aria-expanded={open === m.id}>
                    {list.length ? '+ Dommer' : 'Velg dommer'}
                  </button>
                </div>
                {list.map((p) => <PayoutLine key={p.id} p={p} />)}
                {open === m.id && <PayoutForm match={m} teamIds={teamIds} onDone={() => setOpen(null)} />}
              </li>
            );
          })}
          {other.map((p) => (
            <li key={p.id} className="stack" style={{ gap: 4, alignItems: 'stretch' }}>
              <span className="small"><strong>{p.data.match}</strong> · {formatDayShort(p.data.day)}</span>
              <PayoutLine p={p} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PayoutLine({ p }: { p: WithId<RefereePayout> }) {
  const { clubId } = useClub();
  const { busy, run } = useRun();
  const d = p.data;
  return (
    <div className="row small" style={{ gap: 8, justifyContent: 'space-between' }}>
      <span>Dommer: <strong>{d.name}</strong> · {d.feeLabel} {formatKr(d.amount)}</span>
      <span className="row" style={{ gap: 6 }}>
        <span className={`pill ${d.status === 'paid' ? '' : d.status === 'rejected' ? 'conflict' : 'pending'}`}>{STATUS[d.status]}</span>
        {d.status === 'new' && (
          <button className="small ghost" disabled={busy} onClick={() => confirm(`Fjerne ${d.name}?`) && run(() => deleteDoc(doc(db, 'clubs', clubId, 'refereePayouts', p.id)), 'Fjernet')}>Fjern</button>
        )}
      </span>
    </div>
  );
}

function PayoutForm({ match, teamIds, onDone }: { match?: WithId<Booking>; teamIds: string[]; onDone: () => void }) {
  const { clubId, club, teamById } = useClub();
  const { user } = useAuth();
  const names = useRefereeNames(clubId);
  const { busy, run } = useRun();
  const fees = club?.refereeFees ?? [];
  const [refId, setRefId] = useState('');
  const [name, setName] = useState('');
  const [acc, setAcc] = useState('');
  const [feeId, setFeeId] = useState(fees[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [team, setTeam] = useState(match?.data.teamId ?? teamIds[0] ?? '');
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(osloDay(Date.now()));
  const outside = refId === 'annen';
  const fee = fees.find((f) => f.id === feeId);
  const accOk = !outside || validAccountNo(acc);
  const ok = !!fee && !!team && (outside ? name.trim().length >= 2 && accOk : !!refId) && (!!match || title.trim().length > 2);

  const save = () => run(async () => {
    const r = names.find((x) => x.id === refId);
    const now = Date.now();
    const p: RefereePayout = {
      teamId: team, match: match ? match.data.title : title.trim(), day: match ? match.data.day : day,
      name: outside ? name.trim() : r!.name, feeLabel: fee!.label, amount: fee!.amount,
      status: 'new', createdBy: user!.uid, createdAt: now, updatedAt: now,
      ...(match ? { bookingId: match.id } : {}),
      ...(outside ? { accountNo: accountDigits(acc) } : { refereeId: refId }),
      ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}),
    };
    await addDoc(collection(db, 'clubs', clubId, 'refereePayouts'), p);
    onDone();
  }, 'Dommeren er registrert');

  return (
    <div className="stack sub-form" style={{ gap: 8 }}>
      {!match && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {teamIds.length > 1 && (
            <label className="field" style={{ flex: 1, minWidth: 140 }}>Lag
              <select value={team} onChange={(e) => setTeam(e.target.value)}>{teamIds.map((t) => <option key={t} value={t}>{teamById.get(t)?.name ?? t}</option>)}</select>
            </label>
          )}
          <label className="field" style={{ flex: 2, minWidth: 180 }}>Kamp<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="For eksempel Hønefoss G12 – Jevnaker" /></label>
          <label className="field" style={{ flex: 1, minWidth: 140 }}>Dato<input type="date" value={day} max={osloDay(Date.now())} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
        </div>
      )}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: 2, minWidth: 180 }}>Dommer
          <select value={refId} onChange={(e) => setRefId(e.target.value)}>
            <option value="">Velg …</option>
            {names.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            <option value="annen">Annen dommer (ikke i listen)</option>
          </select>
        </label>
        <label className="field" style={{ flex: 1, minWidth: 140 }}>Honorar
          <select value={feeId} onChange={(e) => setFeeId(e.target.value)}>
            {fees.map((f) => <option key={f.id} value={f.id}>{f.label} ({formatKr(f.amount)})</option>)}
          </select>
        </label>
      </div>
      {outside && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field" style={{ flex: 2, minWidth: 180 }}>Navn<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" /></label>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>Kontonummer
            <input value={acc} onChange={(e) => setAcc(e.target.value)} inputMode="numeric" maxLength={14} placeholder="1234 56 78903" autoComplete="off" />
            {acc && !accOk && <span className="small" role="alert">Kontonummeret er ikke gyldig (11 siffer).</span>}
          </label>
        </div>
      )}
      <label className="field">Merknad (valgfritt)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="For eksempel to omganger, eller assistentdommer" /></label>
      <div className="row">
        <button className="primary small" disabled={busy || !ok} onClick={save}>Lagre</button>
        <button className="small" onClick={onDone}>Avbryt</button>
      </div>
      {outside && <p className="small muted" style={{ margin: 0 }}>Kontonummeret brukes bare til utbetalingen, og bare baneansvarlig og lagledere for laget ser det.</p>}
    </div>
  );
}
