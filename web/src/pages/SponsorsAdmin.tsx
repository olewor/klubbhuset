// Admin → Sponsorer: logoer som vises på infoskjermen og lagsidene. Bare visning, ingen avtaleoppfølging.
import { FormEvent, useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { Spinner, useToast } from '../components/ui';
import { logoFromFile } from '../logo';
import { validSponsorUrl, type Sponsor } from '@shared/sponsors';

type Draft = Omit<Sponsor, 'createdAt' | 'updatedAt'> & { createdAt?: number };

export function SponsorsAdmin() {
  const { clubId, teams, teamById } = useClub();
  const { busy, run } = useRun();
  const [list, setList] = useState<WithId<Sponsor>[] | null>(null);
  const [edit, setEdit] = useState<WithId<Draft> | null>(null);

  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'sponsors'),
    (s) => setList(s.docs.map((d) => ({ id: d.id, data: d.data() as Sponsor })).sort((a, b) => a.data.order - b.data.order || a.data.name.localeCompare(b.data.name, 'nb'))),
    () => setList([])), [clubId]);

  const move = (i: number, dir: -1 | 1) => {
    if (!list) return;
    const a = list[i], b = list[i + dir];
    if (!a || !b) return;
    void run(async () => {
      await updateDoc(doc(db, 'clubs', clubId, 'sponsors', a.id), { order: i + dir, updatedAt: Date.now() });
      await updateDoc(doc(db, 'clubs', clubId, 'sponsors', b.id), { order: i, updatedAt: Date.now() });
    });
  };

  const newDraft = (): WithId<Draft> => ({ id: '', data: { name: '', logoUrl: '', url: '', teamIds: [], active: true, order: list?.length ?? 0 } });

  return (
    <div className="cal-layout">
      <div className="cal-main card stack" style={{ gap: 12 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0 }}>Sponsorer</h2>
          <button className="small primary" onClick={() => setEdit(newDraft())}>+ Ny sponsor</button>
        </div>
        {!list ? <Spinner /> : list.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ingen sponsorer lagt inn ennå.</p> : (
          <ul className="list">
            {list.map((s, i) => (
              <li key={s.id} className="spread" style={{ gap: 10 }}>
                <div className="sponsor-thumb">{s.data.logoUrl ? <img src={s.data.logoUrl} alt="" /> : <span className="small muted">Ingen logo</span>}</div>
                <div className="grow stack" style={{ gap: 0 }}>
                  <strong>{s.data.name}{!s.data.active && <span className="muted"> · skjult</span>}</strong>
                  <span className="small muted">{s.data.teamIds.length === 0 ? 'Hele klubben' : s.data.teamIds.map((id) => teamById.get(id)?.name ?? 'Slettet lag').join(', ')}</span>
                </div>
                <button className="small" aria-label={`Flytt ${s.data.name} opp`} disabled={busy || i === 0} onClick={() => move(i, -1)}>↑</button>
                <button className="small" aria-label={`Flytt ${s.data.name} ned`} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button className="small" onClick={() => setEdit({ id: s.id, data: { ...s.data, url: s.data.url ?? '' } })}>Endre</button>
              </li>
            ))}
          </ul>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          Klubbens sponsorer vises på infoskjermen etter tur og nederst på alle lagsider. Sponsorer for enkeltlag vises på lagsiden til laget og på infoskjermen.
        </p>
      </div>
      <aside>{edit && <SponsorForm key={edit.id || 'new'} item={edit} teams={teams.filter((t) => t.data.active)} onDone={() => setEdit(null)} />}</aside>
    </div>
  );
}

function SponsorForm({ item, teams, onDone }: { item: WithId<Draft>; teams: { id: string; data: { name: string } }[]; onDone: () => void }) {
  const { clubId } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const [s, setS] = useState(item.data);
  const set = (patch: Partial<Draft>) => setS({ ...s, ...patch });
  const urlOk = validSponsorUrl(s.url ?? '');

  const pick = async (file?: File) => {
    if (!file) return;
    try { set({ logoUrl: await logoFromFile(file) }); }
    catch (e) { toast((e as Error).message); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const ref = item.id ? doc(db, 'clubs', clubId, 'sponsors', item.id) : doc(collection(db, 'clubs', clubId, 'sponsors'));
      const url = (s.url ?? '').trim();
      await setDoc(ref, {
        name: s.name.trim(), logoUrl: s.logoUrl, ...(url ? { url } : {}), teamIds: s.teamIds, active: s.active, order: s.order,
        createdAt: s.createdAt ?? Date.now(), updatedAt: Date.now(),
      } satisfies Sponsor);
      onDone();
    }, 'Sponsoren er lagret');
  };
  const remove = () => {
    if (!confirm(`Slette ${s.name}?`)) return;
    void run(async () => { await deleteDoc(doc(db, 'clubs', clubId, 'sponsors', item.id)); onDone(); }, 'Slettet');
  };
  const toggleTeam = (id: string) => set({ teamIds: s.teamIds.includes(id) ? s.teamIds.filter((t) => t !== id) : [...s.teamIds, id] });

  return (
    <form className="card stack" style={{ gap: 10 }} onSubmit={save}>
      <h2>{item.id ? 'Endre sponsor' : 'Ny sponsor'}</h2>
      <label className="field">Navn<input required value={s.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Firmanavn" /></label>
      <div className="stack" style={{ gap: 6 }}>
        <span className="small">Logo</span>
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <div className="sponsor-thumb">{s.logoUrl ? <img src={s.logoUrl} alt={`Logo for ${s.name || 'sponsoren'}`} /> : <span className="small muted">Ingen</span>}</div>
          <label className="btn small">Velg bilde<input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} /></label>
          {s.logoUrl && <button type="button" className="small" onClick={() => set({ logoUrl: '' })}>Fjern</button>}
        </div>
        <span className="small muted">PNG eller SVG med gjennomsiktig bakgrunn blir finest. Bildet gjøres mindre automatisk.</span>
      </div>
      <label className="field">Nettside (valgfritt)<input type="url" value={s.url ?? ''} maxLength={300} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></label>
      {!urlOk && <div className="alert err small" role="alert">Nettsiden må begynne med https://</div>}
      <fieldset className="stack" style={{ gap: 4, border: 0, padding: 0, margin: 0 }}>
        <legend className="small">Støtter</legend>
        <label className="check"><input type="checkbox" checked={s.teamIds.length === 0} onChange={() => set({ teamIds: [] })} /> Hele klubben</label>
        <div className="check-grid">
          {teams.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={s.teamIds.includes(t.id)} onChange={() => toggleTeam(t.id)} /> {t.data.name}</label>)}
        </div>
      </fieldset>
      <label className="check"><input type="checkbox" checked={s.active} onChange={(e) => set({ active: e.target.checked })} /> Vis sponsoren</label>
      <div className="row">
        <button className="primary" type="submit" disabled={busy || !s.name.trim() || !urlOk}>Lagre</button>
        <button type="button" onClick={onDone}>Avbryt</button>
        {item.id && <button type="button" className="danger" disabled={busy} onClick={remove}>Slett</button>}
      </div>
    </form>
  );
}
