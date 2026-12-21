import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { addDoc, collection, deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { useClub, type WithId } from '../club';
import { useRoundWishes, useTodayStart, useTrainingRounds } from '../hooks';
import { useRun } from '../useRun';
import { useToast, Spinner } from '../components/ui';
import { groupTeams } from '../components/TeamOptions';
import { api } from '../api';
import { db, errorText } from '../firebase';
import { SHARE_LABEL, slotText } from './WishPage';
import { isLockedDay, partBlocks, planConflicts, seriesFor, suggestPlan, type FieldInfo } from '@shared/allocation';
import { MAX_SERIES_OCCURRENCES, type PartCount, type PlanSlot, type TrainingRound, type TrainingWish, type WishShare } from '@shared/model';
import { addDays, atLocal, formatDayShort, osloDay, WEEKDAY_NAMES } from '@shared/time';
import { partsLabel } from '@shared/slots';


const STATUS_LABEL: Record<TrainingRound['status'], string> = { open: 'Åpen for ønsker', closed: 'Stengt – fordeles', done: 'Ferdig fordelt' };

export function TrainingAdmin() {
  const { clubId } = useClub();
  const rounds = useTrainingRounds(clubId);
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<'view' | 'new' | 'edit'>('view');
  const selectedId = params.get('runde') ?? rounds?.[0]?.id ?? '';
  const selected = rounds?.find((r) => r.id === selectedId) ?? null;
  const select = (id: string) => { const p = new URLSearchParams(params); p.set('runde', id); setParams(p, { replace: true }); setMode('view'); };

  if (rounds === null) return <Spinner />;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        {rounds.map((r) => (
          <button key={r.id} type="button" className="small" aria-pressed={r.id === selectedId && mode === 'view'} onClick={() => select(r.id)}>
            {r.data.title} <span className="pill">{STATUS_LABEL[r.data.status]}</span>
          </button>
        ))}
        <button type="button" className="small primary" onClick={() => setMode('new')}>Ny runde</button>
      </div>
      {mode === 'new' && <RoundForm onDone={(id) => { setMode('view'); if (id) select(id); }} />}
      {mode === 'edit' && selected && <RoundForm round={selected} onDone={() => setMode('view')} />}
      {mode === 'view' && (selected ? <RoundDetail key={selected.id} round={selected} onEdit={() => setMode('edit')} /> : (
        <div className="card">
          <h2>Ingen runder ennå</h2>
          <p style={{ margin: 0 }}>Lag en runde når lagene skal sende ønsker om faste treningstider for neste sesong. Lagene får varsel og e-post, fyller inn antall økter og ønskede tider i prioritert rekkefølge, og du får samlet oversikt og forslag til fordeling.</p>
        </div>
      ))}
    </div>
  );
}

// ---------------- Ny / endre runde ----------------

function RoundForm({ round, onDone }: { round?: WithId<TrainingRound>; onDone: (id?: string) => void }) {
  const { clubId, club, teams, fields } = useClub();
  const { busy, run } = useRun();
  const today = osloDay(useTodayStart());
  const activeTeams = teams.filter((t) => t.data.active);
  const activeFields = fields.filter((f) => f.data.active && !f.data.resource);
  const r = round?.data;
  const [f, setF] = useState({
    title: r?.title ?? '',
    from: r?.from ?? addDays(today, 30),
    to: r?.to ?? addDays(today, 150),
    deadline: r?.deadline ?? addDays(today, 14),
    intro: r?.intro ?? '',
    priorities: r?.priorities ?? 3,
    maxSessions: r?.maxSessions ?? 3,
    teamIds: r?.teamIds ?? activeTeams.filter((t) => !t.data.external).map((t) => t.id),
    fieldIds: r?.fieldIds ?? (activeFields.some((x) => x.data.favorite) ? activeFields.filter((x) => x.data.favorite) : activeFields).map((x) => x.id),
    lock: !round && !club?.bookingLock,
  });
  const toggle = (key: 'teamIds' | 'fieldIds', id: string) => setF({ ...f, [key]: f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id] });
  const errs = [
    !f.title.trim() && 'Gi runden et navn.',
    !(f.from && f.to && f.to >= f.from) && 'Perioden må slutte etter at den starter.',
    !f.deadline && 'Velg frist.',
    f.teamIds.length === 0 && 'Velg minst ett lag.',
    f.fieldIds.length === 0 && 'Velg minst én bane.',
  ].filter(Boolean) as string[];

  async function save() {
    const now = Date.now();
    const data = {
      title: f.title.trim(), from: f.from, to: f.to, deadline: f.deadline, intro: f.intro.trim(),
      priorities: f.priorities, maxSessions: f.maxSessions,
      // Behold rekkefølgen fra klubbens lagliste og baneliste.
      teamIds: teams.filter((t) => f.teamIds.includes(t.id)).map((t) => t.id),
      fieldIds: fields.filter((x) => f.fieldIds.includes(x.id)).map((x) => x.id),
      updatedAt: now,
    };
    let id = round?.id;
    const ok = await run(async () => {
      if (round) await updateDoc(doc(db, 'clubs', clubId, 'trainingRounds', round.id), data);
      else id = (await addDoc(collection(db, 'clubs', clubId, 'trainingRounds'), { ...data, status: 'open', createdAt: now })).id;
      if (f.lock) {
        await updateDoc(doc(db, 'clubs', clubId), { bookingLock: { from: f.from, to: f.to, note: `Send ønsker innen ${formatDayShort(f.deadline)}.` } });
      }
    }, round ? 'Runden er lagret' : 'Runden er laget. Send den ut til lagene når du er klar.');
    if (ok) onDone(id);
  }

  return (
    <div className="card">
      <h2>{round ? 'Endre runde' : 'Ny runde med treningsønsker'}</h2>
      <label className="field">Navn<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Treningstider sesong 2027" /></label>
      <div className="grid-3">
        <label className="field">Tidene gjelder fra<input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="field">til og med<input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="field">Frist for lagene<input type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></label>
      </div>
      <div className="grid-2">
        <label className="field">Prioriteringer per lag
          <select value={f.priorities} onChange={(e) => setF({ ...f, priorities: Number(e.target.value) })}>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n === 1 ? 'Bare 1. prioritet' : `1.–${n}. prioritet`}</option>)}
          </select>
        </label>
        <label className="field">Maks økter i uka
          <select value={f.maxSessions} onChange={(e) => setF({ ...f, maxSessions: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <label className="field">Melding til lagene (valgfri)
        <textarea rows={3} maxLength={2000} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} placeholder="F.eks. hvilke baner som er åpne, og hvordan klubben prioriterer." />
      </label>
      <fieldset className="fieldset">
        <legend>Lag som skal sende ønsker ({f.teamIds.length})</legend>
        <div className="row small">
          <button type="button" className="small" onClick={() => setF({ ...f, teamIds: activeTeams.filter((t) => !t.data.external).map((t) => t.id) })}>Alle egne lag</button>
          <button type="button" className="small" onClick={() => setF({ ...f, teamIds: [] })}>Ingen</button>
        </div>
        {groupTeams(activeTeams).map((g) => (
          <div key={g.group || '-'}>
            {g.group && <div className="small muted" style={{ fontWeight: 600 }}>{g.group}</div>}
            <div className="check-grid">
              {g.teams.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={f.teamIds.includes(t.id)} onChange={() => toggle('teamIds', t.id)} />{t.data.name}</label>)}
            </div>
          </div>
        ))}
      </fieldset>
      <fieldset className="fieldset">
        <legend>Baner lagene kan ønske ({f.fieldIds.length})</legend>
        <div className="check-grid">
          {activeFields.map((x) => <label key={x.id} className="check"><input type="checkbox" checked={f.fieldIds.includes(x.id)} onChange={() => toggle('fieldIds', x.id)} />{x.data.name}</label>)}
        </div>
      </fieldset>
      {!round && (
        <label className="check"><input type="checkbox" checked={f.lock} onChange={(e) => setF({ ...f, lock: e.target.checked })} />Steng booking for lagledere i perioden til tidene er fordelt</label>
      )}
      {errs.length > 0 && <p className="small muted" style={{ margin: 0 }}>{errs.join(' ')}</p>}
      <div className="row">
        <button className="primary" disabled={busy || errs.length > 0} onClick={save}>{round ? 'Lagre' : 'Lag runde'}</button>
        <button type="button" onClick={() => onDone()}>Avbryt</button>
      </div>
    </div>
  );
}

// ---------------- Oversikt over en runde ----------------

function RoundDetail({ round, onEdit }: { round: WithId<TrainingRound>; onEdit: () => void }) {
  const { clubId, club, teamById, fieldById } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const r = round.data;
  const wishes = useRoundWishes(clubId, round.id);
  const ref = doc(db, 'clubs', clubId, 'trainingRounds', round.id);
  const link = `${location.origin}/c/${clubId}/onsker/${round.id}`;
  const fieldName = (id: string) => fieldById.get(id)?.name ?? 'ukjent bane';
  const byTeam = new Map((wishes ?? []).map((w) => [w.data.teamId, w.data]));
  const missing = r.teamIds.filter((t) => !byTeam.has(t));
  const lock = club?.bookingLock ?? null;
  const locked = !!lock && (isLockedDay(lock, r.from) || isLockedDay(lock, r.to));

  async function send(onlyMissing: boolean) {
    await run(async () => {
      const res = await api.notifyTrainingRound({ clubId, roundId: round.id, onlyMissing });
      const without = res.withoutLeader.map((t) => teamById.get(t)?.name ?? t);
      toast(`Sendt til ${res.recipients} lagledere.${without.length ? ` Uten lagleder i Lagtid: ${without.join(', ')}.` : ''}`);
    });
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="card">
        <div className="spread">
          <h2 style={{ margin: 0 }}>{r.title}</h2>
          <span className="pill">{STATUS_LABEL[r.status]}</span>
        </div>
        <p style={{ margin: 0 }}>
          Gjelder {formatDayShort(r.from)}–{formatDayShort(r.to)} · frist {formatDayShort(r.deadline)} · {r.teamIds.length} lag · {r.fieldIds.length} baner · {r.priorities} prioritering{r.priorities > 1 ? 'er' : ''}
          {r.sentAt ? ` · sendt ut ${new Date(r.sentAt).toLocaleDateString('nb-NO')}` : ' · ikke sendt ut ennå'}
        </p>
        <p className="small" style={{ margin: 0 }}>Lenke til skjemaet: <a href={link}>{link}</a></p>
        <div className="row">
          {r.status === 'open' && <SendButtons busy={busy} sent={!!r.sentAt} missing={missing.length} onSend={send} />}
          {r.status === 'open' && <button className="small" disabled={busy} onClick={() => run(() => updateDoc(ref, { status: 'closed', updatedAt: Date.now() }), 'Runden er stengt for nye ønsker')}>Steng for nye ønsker</button>}
          {r.status !== 'open' && <button className="small" disabled={busy} onClick={() => run(() => updateDoc(ref, { status: 'open', updatedAt: Date.now() }), 'Runden er åpnet igjen')}>Åpne for ønsker igjen</button>}
          <button className="small" disabled={busy} onClick={onEdit}>Endre</button>
          <button className="small danger" disabled={busy} onClick={() => confirm(`Slette «${r.title}»? Ønskene fra lagene blir liggende, men vises ikke lenger.`) && run(() => deleteDoc(ref), 'Runden er slettet')}>Slett</button>
        </div>
      </div>

      <div className={`card${locked ? ' lock-banner' : ''}`}>
        <h2 style={{ margin: 0 }}>Booking for lagledere</h2>
        {locked ? (
          <>
            <p style={{ margin: 0 }}>Stengt fra {formatDayShort(lock!.from)}{lock!.to ? ` til ${formatDayShort(lock!.to)}` : ''}. Lagledere kan ikke booke i perioden før tidene er fordelt. Du kan fortsatt booke.</p>
            <div className="row"><button className="small" disabled={busy} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId), { bookingLock: null }), 'Booking er åpnet for lagledere')}>Åpne booking for lagledere</button></div>
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>Åpen. Lagledere kan booke ledige tider i perioden selv. Steng til tidene er fordelt, så ingen tar tider før fordelingen.</p>
            <div className="row"><button className="small" disabled={busy} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId), { bookingLock: { from: r.from, to: r.to, note: `Send ønsker innen ${formatDayShort(r.deadline)}.` } }), 'Booking er stengt for lagledere i perioden')}>Steng booking i perioden</button></div>
          </>
        )}
      </div>

      <div className="card">
        <h2 style={{ margin: 0 }}>Ønsker ({byTeam.size} av {r.teamIds.length} lag)</h2>
        {wishes === null ? <Spinner /> : (
          <>
            {missing.length > 0 && <p className="small" style={{ margin: 0 }}><strong>Mangler:</strong> {missing.map((t) => teamById.get(t)?.name ?? t).join(', ')}</p>}
            {byTeam.size > 0 && (
              <div className="table-wrap">
                <table className="report wish-table">
                  <thead><tr><th>Lag</th><th className="center">Økter</th>{Array.from({ length: r.priorities }, (_, i) => <th key={i}>{i + 1}. prioritet</th>)}<th>Kommentar</th></tr></thead>
                  <tbody>
                    {r.teamIds.filter((t) => byTeam.has(t)).map((t) => {
                      const w = byTeam.get(t)!;
                      return (
                        <tr key={t}>
                          <td><strong>{teamById.get(t)?.name ?? t}</strong></td>
                          <td className="center">{w.sessions}</td>
                          {Array.from({ length: r.priorities }, (_, i) => (
                            <td key={i}><div className="slots">{w.options[i]?.slots.map((s, j) => <span key={j}>{slotText(s, fieldName, SHARE_LABEL[s.share].toLowerCase())}</span>) ?? <span className="muted">–</span>}</div></td>
                          ))}
                          <td className="small">{w.note}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {wishes !== null && <PlanEditor round={round} wishes={byTeam} />}
    </div>
  );
}

function SendButtons({ busy, sent, missing, onSend }: { busy: boolean; sent: boolean; missing: number; onSend: (onlyMissing: boolean) => void }) {
  if (!sent) return <button className="small primary" disabled={busy} onClick={() => confirm('Sende varsel og e-post til laglederne for alle lagene i runden?') && onSend(false)}>Send ut til lagene</button>;
  return <button className="small" disabled={busy || missing === 0} onClick={() => confirm(`Sende påminnelse til ${missing} lag som ikke har svart?`) && onSend(true)}>Send påminnelse ({missing})</button>;
}

// ---------------- Fordeling ----------------

type Plan = Record<string, PlanSlot[]>;

function PlanEditor({ round, wishes }: { round: WithId<TrainingRound>; wishes: Map<string, TrainingWish> }) {
  const { clubId, teamById, fieldById, fields } = useClub();
  const toast = useToast();
  const { busy, run } = useRun();
  const r = round.data;
  const today = osloDay(useTodayStart());
  const [plan, setPlan] = useState<Plan>(() => r.plan ?? {});
  const [note, setNote] = useState(r.planNote ?? '');
  const [dirty, setDirty] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [unlock, setUnlock] = useState(true);
  const [report, setReport] = useState<string[] | null>(null);
  const roundFields = fields.filter((f) => r.fieldIds.includes(f.id));
  const fieldInfo = useMemo(() => new Map<string, FieldInfo>(roundFields.map((f) => [f.id, { id: f.id, name: f.data.name, parts: f.data.parts }])), [roundFields]);
  const teamName = (id: string) => teamById.get(id)?.name ?? id;
  const conflicts = planConflicts(plan);
  const set = (next: Plan, n?: string) => { setPlan(next); if (n !== undefined) setNote(n); setDirty(true); };
  const total = Object.values(plan).reduce((n, l) => n + l.length, 0);

  function auto() {
    const s = suggestPlan(r.teamIds, wishes, fieldInfo, r.priorities, teamName);
    set(s.plan, s.note);
    toast('Forslaget er laget. Se over og juster før du lagrer.');
  }
  async function ai() {
    setAiBusy(true);
    try {
      const res = await api.suggestTrainingPlanAI({ clubId, roundId: round.id });
      set(res.plan, res.note);
      toast('AI-forslaget er klart. Se over og juster før du lagrer.');
    } catch (e) {
      toast(errorText(e));
    } finally {
      setAiBusy(false);
    }
  }
  const update = (teamId: string, i: number, patch: Partial<PlanSlot>) => {
    const list = [...(plan[teamId] ?? [])];
    const s = { ...list[i], ...patch };
    if (patch.fieldId) s.parts = partBlocks(fieldInfo.get(patch.fieldId)?.parts ?? 1, 1)[0];
    list[i] = s;
    set({ ...plan, [teamId]: list });
  };
  const remove = (teamId: string, i: number) => set({ ...plan, [teamId]: (plan[teamId] ?? []).filter((_, j) => j !== i) });
  const add = (teamId: string) => {
    const f = roundFields[0];
    if (!f) return;
    set({ ...plan, [teamId]: [...(plan[teamId] ?? []), { weekday: 0, start: '17:00', end: '18:30', fieldId: f.id, parts: partBlocks(f.data.parts, 1)[0] }] });
  };

  async function savePlan() {
    await run(() => updateDoc(doc(db, 'clubs', clubId, 'trainingRounds', round.id), { plan, planNote: note.slice(0, 4000), updatedAt: Date.now() }), 'Fordelingen er lagret');
    setDirty(false);
  }

  async function createBookings() {
    if (conflicts.length) { toast('Rett opp kollisjonene først.'); return; }
    const from = r.from > today ? r.from : today;
    const jobs: { teamId: string; s: PlanSlot; first: string; weeks: number }[] = [];
    for (const [teamId, list] of Object.entries(plan)) {
      for (const s of list) {
        const ser = seriesFor(s.weekday, from, r.to);
        if (ser) jobs.push({ teamId, s, ...ser });
      }
    }
    if (jobs.length === 0) { toast('Ingen tider å opprette i perioden.'); return; }
    if (!confirm(`Opprette ${jobs.length} faste treningstider (ukentlig fra ${formatDayShort(from)} til ${formatDayShort(r.to)}) i kalenderen?`)) return;
    const problems: string[] = [];
    await run(async () => {
      await updateDoc(doc(db, 'clubs', clubId, 'trainingRounds', round.id), { plan, planNote: note.slice(0, 4000), updatedAt: Date.now() });
      for (const j of jobs) {
        // En serie kan ha maks MAX_SERIES_OCCURRENCES uker; lengre perioder deles opp.
        for (let w = 0; w < j.weeks; w += MAX_SERIES_OCCURRENCES) {
          const day = addDays(j.first, 7 * w);
          const n = Math.min(MAX_SERIES_OCCURRENCES, j.weeks - w);
          const label = `${teamName(j.teamId)} ${slotText(j.s, (id) => fieldById.get(id)?.name ?? id)}`;
          try {
            const res = await api.createBooking({
              clubId, fieldId: j.s.fieldId, parts: j.s.parts, teamId: j.teamId, kind: 'training',
              start: atLocal(day, j.s.start), end: atLocal(day, j.s.end), repeatWeeks: n - 1,
              note: r.title.slice(0, 200),
            });
            const failed = res.results.filter((x) => x.error);
            if (failed.length) problems.push(`${label}: ${failed.length} uke(r) ble ikke booket (${failed[0].error})`);
          } catch (e) {
            problems.push(`${label}: ${errorText(e)}`);
          }
        }
      }
      await updateDoc(doc(db, 'clubs', clubId, 'trainingRounds', round.id), { status: 'done', updatedAt: Date.now() });
      if (unlock) await updateDoc(doc(db, 'clubs', clubId), { bookingLock: null });
    });
    setReport(problems);
    toast(problems.length ? `Ferdig, men ${problems.length === 1 ? '1 tid' : `${problems.length} tider`} ble ikke booket. Se listen.` : 'Treningstidene er lagt inn i kalenderen');
    setDirty(false);
  }

  return (
    <div className="card">
      <div className="spread">
        <h2 style={{ margin: 0 }}>Fordeling ({total} økter)</h2>
        <div className="row">
          <button className="small" disabled={busy || aiBusy || wishes.size === 0} onClick={() => (total === 0 || confirm('Erstatte fordelingen med et nytt forslag?')) && auto()}>Lag forslag</button>
          <button className="small" disabled={busy || aiBusy || wishes.size === 0} onClick={() => (total === 0 || confirm('Erstatte fordelingen med AI-forslaget?')) && ai()}>{aiBusy ? 'AI tenker …' : 'AI-forslag'}</button>
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        «Lag forslag» gir først alle lag 1. prioritet der det er plass, i lagrekkefølgen, så 2. prioritet for dem som ikke fikk plass, og så videre. «AI-forslag» lar AI veie ønskene mot hverandre og forklare valgene. Det bruker klubbens egen nøkkel til Claude, ChatGPT eller Gemini (Admin → Innstillinger). Bare lagnavn, banenavn og tider sendes, ingen personopplysninger. Begge forslagene kan justeres her før du lagrer.
      </p>
      {note && <div className="card ok small" style={{ padding: 12, whiteSpace: 'pre-wrap' }}>{note}</div>}
      {conflicts.length > 0 && (
        <div className="card warn small" role="alert" style={{ padding: 12 }}>
          <strong>{conflicts.length} kollisjon{conflicts.length > 1 ? 'er' : ''}:</strong> {conflicts.slice(0, 8).map((c) => `${teamName(c.a)} og ${teamName(c.b)} ${slotText(c.slot, (id) => fieldById.get(id)?.name ?? id)}`).join('; ')}
        </div>
      )}
      {r.teamIds.filter((t) => wishes.has(t) || plan[t]?.length).map((teamId) => {
        const list = plan[teamId] ?? [];
        const w = wishes.get(teamId);
        const missingN = (w?.sessions ?? 0) - list.length;
        return (
          <div key={teamId} className="fieldset">
            <div className="spread">
              <strong>{teamName(teamId)}</strong>
              <span className="small muted">{w ? `Ba om ${w.sessions} økt${w.sessions > 1 ? 'er' : ''}` : 'Sendte ikke ønsker'}{missingN > 0 && <strong style={{ color: 'var(--danger)' }}> · mangler {missingN}</strong>}</span>
            </div>
            {list.map((s, i) => (
              <PlanRow key={i} slot={s} conflict={overlapsAny(s, Object.entries(plan).flatMap(([t, l]) => l.filter((o) => !(t === teamId && o === s))))}
                fields={roundFields.map((f) => ({ id: f.id, name: f.data.name, parts: f.data.parts }))}
                onChange={(p) => update(teamId, i, p)} onRemove={() => remove(teamId, i)} />
            ))}
            <div><button type="button" className="small" onClick={() => add(teamId)}>+ Legg til økt</button></div>
          </div>
        );
      })}
      <div className="row">
        <button className="primary" disabled={busy || !dirty} onClick={savePlan}>Lagre fordeling</button>
        {dirty && <span className="small muted">Ikke lagret</span>}
      </div>
      {r.status !== 'done' && total > 0 && (
        <div className="fieldset">
          <strong>Legg tidene inn i kalenderen</strong>
          <p className="small" style={{ margin: 0 }}>Hver økt blir en ukentlig serie fra {formatDayShort(r.from > today ? r.from : today)} til {formatDayShort(r.to)}. Lagene ser tidene på Min side og i kalenderen. Tider som kolliderer med noe som allerede er booket, blir listet opp etterpå.</p>
          <label className="check"><input type="checkbox" checked={unlock} onChange={(e) => setUnlock(e.target.checked)} />Åpne booking for lagledere igjen etterpå</label>
          <div><button className="primary" disabled={busy || conflicts.length > 0} onClick={createBookings}>{busy ? 'Oppretter …' : 'Opprett treningstider'}</button></div>
        </div>
      )}
      {report && (
        <div className={`card small ${report.length ? 'warn' : 'ok'}`} style={{ padding: 12 }}>
          {report.length === 0 ? 'Alle tidene ble lagt inn.' : (
            <><strong>Dette ble ikke booket:</strong><ul style={{ margin: '6px 0 0' }}>{report.map((p) => <li key={p}>{p}</li>)}</ul><span>Rett opp i kalenderen, eller book de manglende tidene for hånd.</span></>
          )}
          <div><Link to={`/c/${clubId}?visning=uke`}>Se kalenderen</Link></div>
        </div>
      )}
    </div>
  );
}

function overlapsAny(s: PlanSlot, others: PlanSlot[]) {
  return planConflicts({ a: [s], b: others.filter((o) => o !== s) }).length > 0;
}

function PlanRow({ slot, fields, conflict, onChange, onRemove }: { slot: PlanSlot; fields: FieldInfo[]; conflict: boolean; onChange: (p: Partial<PlanSlot>) => void; onRemove: () => void }) {
  const f = fields.find((x) => x.id === slot.fieldId);
  const blocks = f ? ([1, 2, 4] as WishShare[]).filter((sh) => sh <= f.parts).flatMap((sh) => partBlocks(f.parts, sh)) : [];
  return (
    <div className={`plan-row${conflict ? ' conflict' : ''}`}>
      <select aria-label="Dag" value={slot.weekday} onChange={(e) => onChange({ weekday: Number(e.target.value) })}>
        {WEEKDAY_NAMES.map((d, i) => <option key={i} value={i}>{d}</option>)}
      </select>
      <input aria-label="Fra" type="time" step={900} value={slot.start} onChange={(e) => onChange({ start: e.target.value })} />
      <input aria-label="Til" type="time" step={900} value={slot.end} onChange={(e) => onChange({ end: e.target.value })} />
      <select aria-label="Bane" value={slot.fieldId} onChange={(e) => onChange({ fieldId: e.target.value })}>
        {fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <select aria-label="Banedel" value={slot.parts.join(',')} onChange={(e) => onChange({ parts: e.target.value.split(',').map(Number) })}>
        {blocks.map((b) => <option key={b.join(',')} value={b.join(',')}>{partsLabel(f!.parts as PartCount, b)}</option>)}
      </select>
      <button type="button" className="small" aria-label="Fjern økt" onClick={onRemove}>Fjern</button>
    </div>
  );
}
