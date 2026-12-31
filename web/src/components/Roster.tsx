// Spillerlisten for ett lag: lagleder krysser av (f.eks. depositum betalt, drakt levert) og
// ber om at spillere legges til eller fjernes. Baneansvarlig bekrefter under Admin → Spillere.
// Bare navn, fødselsår, posisjon og «ute» (uten årsak) lagres, og bare lagledere for laget og baneansvarlig ser listen.
import { useState } from 'react';
import { addDoc, collection, deleteDoc, deleteField, doc, updateDoc } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub } from '../club';
import { usePlayers } from '../hooks';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { Spinner } from './ui';
import type { Player } from '@shared/model';
import { birthYearError } from '@shared/referee';

/** Forslag i posisjonsfeltet. Fritekst, så andre idretter kan skrive sine egne. */
const POSITIONS = ['Keeper', 'Forsvar', 'Midtbane', 'Angrep'];

export function Roster({ teamId }: { teamId: string }) {
  const { clubId, club, isAdmin, teamById } = useClub();
  const { user } = useAuth();
  const players = usePlayers(clubId, [teamId]);
  const { busy, run } = useRun();
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [open, setOpen] = useState(false);
  const checks = club?.rosterChecks ?? [];
  const ref = (id: string) => doc(db, 'clubs', clubId, 'players', id);
  const stamp = () => ({ updatedAt: Date.now(), updatedBy: user?.uid ?? '' });

  const setField = (id: string, data: Partial<Record<'position' | 'out' | 'outUntil', unknown>>) => run(() => updateDoc(ref(id), { ...data, ...stamp() }));
  const savePosition = (id: string, p: Player, v: string) => {
    const t = v.trim().slice(0, 30);
    if (t === (p.position ?? '')) return;
    return setField(id, { position: t || deleteField() });
  };
  const toggle = (id: string, p: Player, key: string, v: boolean) =>
    run(() => updateDoc(ref(id), { [`checks.${key}`]: v, ...stamp() }));
  const markRemove = (id: string, p: Player) => {
    if (p.request === 'add') {
      if (!confirm(`Trekke tilbake ${p.name}?`)) return;
      return run(() => deleteDoc(ref(id)), 'Trukket tilbake');
    }
    if (p.request === 'remove') return run(() => updateDoc(ref(id), { request: deleteField(), requestNote: deleteField(), ...stamp() }), 'Angret');
    const why = prompt(`Hvorfor skal ${p.name} fjernes? (valgfritt, f.eks. «sluttet» eller «byttet lag»)`);
    if (why === null) return;
    return run(() => updateDoc(ref(id), { request: 'remove', ...(why.trim() ? { requestNote: why.trim().slice(0, 200) } : {}), ...stamp() }), 'Baneansvarlig får beskjed');
  };
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const dupName = !!cleanName && (players ?? []).some((p) => p.data.name.toLowerCase() === cleanName.toLowerCase());
  const yearErr = year ? birthYearError(Number(year)) : null;
  const add = () => {
    const y = Number(year);
    const data: Player = {
      teamId, name: name.trim().replace(/\s+/g, ' '), ...(year && !yearErr ? { birthYear: y } : {}),
      ...(isAdmin ? {} : { request: 'add' as const }), ...stamp(),
    };
    return run(async () => { await addDoc(collection(db, 'clubs', clubId, 'players'), data); setName(''); setYear(''); },
      isAdmin ? 'Spilleren er lagt til' : 'Baneansvarlig får beskjed om ny spiller');
  };

  const list = players ?? [];
  const counted = list.filter((x) => x.data.request !== 'add');
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="spread">
        <h2>Spillere {players && <span className="muted" style={{ fontWeight: 400 }}>({counted.length})</span>}</h2>
        <button className="small" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Lukk' : '+ Ny spiller'}</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Bare for lagledere i {teamById.get(teamId)?.name ?? 'laget'} og baneansvarlig. Meld fra her når spillere skal legges til eller fjernes,
        så oppdaterer klubben FIKS.{checks.length > 0 && ' Kryss av for det som er levert og betalt.'}
        {' '}«Ute» betyr at spilleren ikke kan være med en periode. Ikke skriv hvorfor (f.eks. skade eller sykdom) her, det er helseopplysninger.
      </p>
      <datalist id="roster-positions">{[...new Set([...POSITIONS, ...list.map((x) => x.data.position ?? '').filter(Boolean)])].map((x) => <option key={x} value={x} />)}</datalist>
      {open && (
        <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: 2, minWidth: 180 }}>Navn<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" /></label>
          <label className="field" style={{ flex: 1, minWidth: 100 }}>Fødselsår<input type="number" inputMode="numeric" min={1950} max={2030} value={year} onChange={(e) => setYear(e.target.value)}
            aria-invalid={!!yearErr} aria-describedby={yearErr ? 'roster-year-err' : undefined} /></label>
          <button className="primary" disabled={busy || name.trim().length < 2 || !!yearErr || dupName} onClick={add}>{isAdmin ? 'Legg til' : 'Meld inn'}</button>
        </div>
      )}
      {open && dupName && <p className="small err-text" role="alert" style={{ margin: 0 }}>{cleanName} står allerede på listen.</p>}
      {open && yearErr && <p id="roster-year-err" className="small err-text" role="alert" style={{ margin: 0 }}>{yearErr}</p>}
      {players === null ? <Spinner /> : list.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen spillere er lagt inn ennå.</p> : (
        <div className="table-wrap">
          <table className="report roster">
            <thead>
              <tr>
                <th scope="col">Navn</th>
                <th scope="col">Født</th>
                <th scope="col">Posisjon</th>
                <th scope="col">Status</th>
                {checks.map((c) => <th key={c.id} scope="col" className="center">{c.label}</th>)}
                <th scope="col"><span className="sr-only">Endring</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ id, data: p }) => (
                <tr key={id} className={p.request ? `req-${p.request}` : ''}>
                  <th scope="row">
                    {p.name}
                    {p.request === 'add' && <span className="pill pending" style={{ marginLeft: 6 }}>Ny, venter</span>}
                    {p.request === 'remove' && <span className="pill conflict" style={{ marginLeft: 6 }}>Skal fjernes</span>}
                    {p.requestNote && <div className="small muted" style={{ fontWeight: 400 }}>{p.requestNote}</div>}
                  </th>
                  <td>{p.birthYear ?? ''}</td>
                  <td>
                    <input className="roster-pos" aria-label={`Posisjon: ${p.name}`} defaultValue={p.position ?? ''} key={p.position ?? ''} maxLength={30} list="roster-positions"
                      onBlur={(e) => savePosition(id, p, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  </td>
                  <td>
                    <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                      <select aria-label={`Status: ${p.name}`} value={p.out ? 'ute' : ''} disabled={busy}
                        onChange={(e) => setField(id, e.target.value ? { out: true } : { out: deleteField(), outUntil: deleteField() })}>
                        <option value="">Med</option>
                        <option value="ute">Ute</option>
                      </select>
                      {p.out && (
                        <input type="date" aria-label={`Tilbake (omtrent): ${p.name}`} title="Tilbake (omtrent)" value={p.outUntil ?? ''} disabled={busy}
                          onChange={(e) => setField(id, { outUntil: e.target.value || deleteField() })} style={{ width: 'auto' }} />
                      )}
                    </div>
                  </td>
                  {checks.map((c) => (
                    <td key={c.id} className="center">
                      <input type="checkbox" aria-label={`${c.label}: ${p.name}`} checked={!!p.checks?.[c.id]} disabled={busy} onChange={(e) => toggle(id, p, c.id, e.target.checked)} />
                    </td>
                  ))}
                  <td className="right">
                    <button className="small ghost" disabled={busy} onClick={() => markRemove(id, p)}>
                      {p.request === 'add' ? 'Trekk tilbake' : p.request === 'remove' ? 'Angre' : 'Skal fjernes'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            {checks.length > 0 && counted.length > 0 && (
              <tfoot>
                <tr>
                  <th scope="row">Avkrysset</th><td /><td /><td className="small">{counted.filter((x) => x.data.out).length ? `${counted.filter((x) => x.data.out).length} ute` : ''}</td>
                  {checks.map((c) => <td key={c.id} className="center">{counted.filter((x) => x.data.checks?.[c.id]).length} av {counted.length}</td>)}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
