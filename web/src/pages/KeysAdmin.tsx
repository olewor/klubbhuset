// Admin → Nøkler: register over nøkler og brikker, hvem som har dem, og når de skal leveres tilbake.
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { api } from '../api';
import { Spinner, useToast } from '../components/ui';
import { KEY_STATE_LABEL, keyState, keysCsv, validateKey, type ClubKey } from '@shared/keys';
import type { Member } from '@shared/model';
import { formatDayShort, osloDay } from '@shared/time';

type Filter = 'out' | 'all';

const empty = (): Omit<ClubKey, 'createdAt' | 'updatedAt'> => ({
  label: '', code: '', holderName: '', holderUid: null, teamId: null, issuedDay: osloDay(Date.now()), dueDay: null, returnedDay: null, note: '',
});

export function KeysAdmin() {
  const { clubId, teams, teamById } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const [keys, setKeys] = useState<WithId<ClubKey>[] | null>(null);
  const [members, setMembers] = useState<WithId<Member>[]>([]);
  const [edit, setEdit] = useState<WithId<Omit<ClubKey, 'createdAt' | 'updatedAt'>> | null>(null);
  const [filter, setFilter] = useState<Filter>('out');
  const [q, setQ] = useState('');
  const today = osloDay(Date.now());

  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'keys'), (s) => setKeys(s.docs.map((d) => ({ id: d.id, data: d.data() as ClubKey }))), () => setKeys([])), [clubId]);
  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'members'), (s) => setMembers(s.docs.map((d) => ({ id: d.id, data: d.data() as Member })).sort((a, b) => a.data.name.localeCompare(b.data.name, 'nb'))), () => {}), [clubId]);

  const shown = useMemo(() => (keys ?? [])
    .filter((k) => filter === 'all' || !k.data.returnedDay)
    .filter((k) => !q.trim() || `${k.data.label} ${k.data.code ?? ''} ${k.data.holderName}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.data.label.localeCompare(b.data.label, 'nb', { numeric: true })), [keys, filter, q]);
  const out = (keys ?? []).filter((k) => !k.data.returnedDay);
  const overdue = out.filter((k) => keyState(k.data, today) === 'overdue');

  const download = () => {
    const blob = new Blob(['\ufeff' + keysCsv(shown.map((k) => k.data), (id) => teamById.get(id)?.name ?? '', today)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `nokler-${today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const remind = (onlyOverdue: boolean) => run(async () => {
    const r = await api.remindKeys({ clubId, onlyOverdue });
    toast(`Påminnelse sendt til ${r.notified} ${r.notified === 1 ? 'person' : 'personer'}.${r.withoutUser ? ` ${r.withoutUser} nøkler er hos personer som ikke er i Lagtid; dem må du kontakte selv.` : ''}`);
  });

  return (
    <div className="cal-layout">
      <div className="cal-main card stack" style={{ gap: 12 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0 }}>Nøkler</h2>
          <button className="small primary" onClick={() => setEdit({ id: '', data: empty() })}>+ Lever ut nøkkel</button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {out.length} ute{overdue.length ? `, ${overdue.length} over fristen` : ''}. Personer som er med i Lagtid, ser nøklene sine på Min side.
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input aria-label="Søk" placeholder="Søk etter nøkkel eller person" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
          <div className="segmented" role="group" aria-label="Vis">
            <button aria-pressed={filter === 'out'} onClick={() => setFilter('out')}>Ute</button>
            <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Alle</button>
          </div>
        </div>
        {!keys ? <Spinner /> : shown.length === 0 ? <p className="muted" style={{ margin: 0 }}>{filter === 'out' ? 'Ingen nøkler er ute.' : 'Ingen nøkler registrert ennå.'}</p> : (
          <ul className="list">
            {shown.map((k) => {
              const st = keyState(k.data, today);
              return (
                <li key={k.id} className="spread" style={{ gap: 8 }}>
                  <div className="grow stack" style={{ gap: 0 }}>
                    <strong>{k.data.label}{k.data.code ? <span className="muted"> · nr. {k.data.code}</span> : null}</strong>
                    <span className="small muted">
                      {k.data.returnedDay ? `Levert ${formatDayShort(k.data.returnedDay)}` : `${k.data.holderName}${k.data.teamId ? ` (${teamById.get(k.data.teamId)?.name ?? ''})` : ''} · fra ${formatDayShort(k.data.issuedDay)}${k.data.dueDay ? ` · frist ${formatDayShort(k.data.dueDay)}` : ''}`}
                    </span>
                  </div>
                  <span className={`pill ${st === 'overdue' ? 'st-closed' : st === 'returned' ? '' : 'st-new'}`}>{KEY_STATE_LABEL[st]}</span>
                  {!k.data.returnedDay
                    ? <button className="small" disabled={busy} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId, 'keys', k.id), { returnedDay: today, updatedAt: Date.now() }), 'Nøkkelen er levert')}>Levert</button>
                    : <button className="small" onClick={() => setEdit({ id: '', data: { ...empty(), label: k.data.label, code: k.data.code ?? '' } })}>Lever ut igjen</button>}
                  <button className="small" onClick={() => setEdit({ id: k.id, data: { ...empty(), ...k.data } })}>Endre</button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="small" disabled={busy || out.length === 0} onClick={() => remind(false)}>Minn alle om å levere</button>
          {overdue.length > 0 && <button className="small" disabled={busy} onClick={() => remind(true)}>Minn bare dem over fristen</button>}
          <button className="small" disabled={shown.length === 0} onClick={download}>Last ned (CSV)</button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Påminnelsen går som varsel og e-post til dem som er med i Lagtid. Andre må du kontakte selv.</p>
      </div>
      <aside>{edit && <KeyForm key={edit.id || 'new'} item={edit} members={members} teams={teams.filter((t) => t.data.active)} onDone={() => setEdit(null)} />}</aside>
    </div>
  );
}

function KeyForm({ item, members, teams, onDone }: { item: WithId<Omit<ClubKey, 'createdAt' | 'updatedAt'>>; members: WithId<Member>[]; teams: { id: string; data: { name: string } }[]; onDone: () => void }) {
  const { clubId } = useClub();
  const { busy, run } = useRun();
  const [k, setK] = useState(item.data);
  const errors = validateKey(k);
  const set = (patch: Partial<typeof k>) => setK({ ...k, ...patch });
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const ref = item.id ? doc(db, 'clubs', clubId, 'keys', item.id) : doc(collection(db, 'clubs', clubId, 'keys'));
      await setDoc(ref, {
        label: k.label.trim(), code: (k.code ?? '').trim(), holderName: k.holderName.trim(), holderUid: k.holderUid || null, teamId: k.teamId || null,
        issuedDay: k.issuedDay, dueDay: k.dueDay || null, returnedDay: k.returnedDay || null, note: (k.note ?? '').trim(),
        createdAt: item.id ? (item.data as Partial<ClubKey>).createdAt ?? Date.now() : Date.now(), updatedAt: Date.now(),
      } satisfies ClubKey);
      onDone();
    }, 'Nøkkelen er lagret');
  };
  const remove = () => {
    if (!confirm(`Slette ${k.label} fra registeret?`)) return;
    void run(async () => { await deleteDoc(doc(db, 'clubs', clubId, 'keys', item.id)); onDone(); }, 'Slettet');
  };
  return (
    <form className="card stack" style={{ gap: 10 }} onSubmit={save}>
      <h2>{item.id ? 'Endre nøkkel' : 'Lever ut nøkkel'}</h2>
      <div className="grid-2">
        <label className="field">Går til<input required value={k.label} maxLength={80} onChange={(e) => set({ label: e.target.value })} placeholder="Garderobe 3" /></label>
        <label className="field">Nummer (valgfritt)<input value={k.code ?? ''} maxLength={40} onChange={(e) => set({ code: e.target.value })} placeholder="Nøkkel 12 eller brikke 0451" /></label>
      </div>
      <label className="field">Person i Lagtid
        <select value={k.holderUid ?? ''} onChange={(e) => {
          const m = members.find((x) => x.id === e.target.value);
          set({ holderUid: m?.id ?? null, holderName: m ? m.data.name : k.holderName, teamId: m && !k.teamId ? m.data.teamIds[0] ?? null : k.teamId });
        }}>
          <option value="">Ikke i Lagtid (skriv navnet under)</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.data.name || m.data.email}</option>)}
        </select>
      </label>
      <label className="field">Navn<input value={k.holderName} maxLength={80} onChange={(e) => set({ holderName: e.target.value })} placeholder="Fornavn og etternavn" /></label>
      <label className="field">Lag (valgfritt)
        <select value={k.teamId ?? ''} onChange={(e) => set({ teamId: e.target.value || null })}>
          <option value="">Ikke knyttet til et lag</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}
        </select>
      </label>
      <div className="grid-2">
        <label className="field">Utlevert<input type="date" required value={k.issuedDay} onChange={(e) => set({ issuedDay: e.target.value })} /></label>
        <label className="field">Frist for å levere<input type="date" value={k.dueDay ?? ''} min={k.issuedDay} onChange={(e) => set({ dueDay: e.target.value || null })} /></label>
      </div>
      {item.id && <label className="field">Levert<input type="date" value={k.returnedDay ?? ''} onChange={(e) => set({ returnedDay: e.target.value || null })} /></label>}
      <label className="field">Merknad (valgfritt)<input value={k.note ?? ''} maxLength={300} onChange={(e) => set({ note: e.target.value })} /></label>
      {errors.length > 0 && k.label && <div className="alert err small" role="alert">{errors.join(' ')}</div>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy || errors.length > 0}>Lagre</button>
        <button type="button" onClick={onDone}>Avbryt</button>
        {item.id && <button type="button" className="danger" disabled={busy} onClick={remove}>Slett</button>}
      </div>
    </form>
  );
}
