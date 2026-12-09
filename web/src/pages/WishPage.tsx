import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub } from '../club';
import { useWish } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { CenterSpinner } from '../components/ui';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { wishErrors } from '@shared/allocation';
import type { PlanSlot, TrainingRound, TrainingWish, WishShare, WishSlot } from '@shared/model';
import { formatDayShort, WEEKDAY_NAMES } from '@shared/time';
import { partsLabelLower } from '@shared/slots';

/** Lytter på en runde med treningsønsker. undefined = laster, null = finnes ikke. */
export function useRound(clubId: string, roundId: string) {
  const [r, setR] = useState<TrainingRound | null | undefined>(undefined);
  useEffect(() => onSnapshot(doc(db, 'clubs', clubId, 'trainingRounds', roundId),
    (s) => setR(s.exists() ? (s.data() as TrainingRound) : null), () => setR(null)), [clubId, roundId]);
  return r;
}

export const SHARE_LABEL: Record<WishShare, string> = { 1: 'Hel bane', 2: 'Halv bane', 4: 'Kvart bane' };

export function shareOptions(parts: number): WishShare[] {
  return parts >= 4 ? [1, 2, 4] : parts >= 2 ? [1, 2] : [1];
}

const emptySlot = (): WishSlot => ({ weekday: -1, start: '17:00', end: '18:30', fieldId: '', share: 1 });

/** Kort tekst for en økt, f.eks. «tirsdag 17:00–18:30, Kunstgress 1 (halv)». */
export function slotText(s: { weekday: number; start: string; end: string; fieldId: string }, fieldName: (id: string) => string, extra?: string) {
  return `${WEEKDAY_NAMES[s.weekday] ?? '?'} ${s.start}–${s.end}, ${fieldName(s.fieldId)}${extra ? ` (${extra})` : ''}`;
}

export function WishPage() {
  const { roundId = '' } = useParams();
  const { user } = useAuth();
  const { clubId, myTeams, isAdmin, fieldById, teamById, loading } = useClub();
  const round = useRound(clubId, roundId);
  const [params, setParams] = useSearchParams();
  const teams = useMemo(() => myTeams.filter((t) => round?.teamIds.includes(t.id)), [myTeams, round]);
  const teamId = teams.some((t) => t.id === params.get('lag')) ? params.get('lag')! : teams[0]?.id ?? '';
  const saved = useWish(clubId, roundId, teamId);

  if (loading || round === undefined) return <ClubLayout narrow><CenterSpinner /></ClubLayout>;
  if (!round) return <ClubLayout narrow><div className="card">Fant ikke runden. Den kan være slettet.</div></ClubLayout>;
  if (!user) return <ClubLayout narrow><div className="card">Logg inn for å sende treningsønsker.</div></ClubLayout>;

  return (
    <ClubLayout narrow>
      <p className="small"><Link to={`/c/${clubId}/mine`}>← Min side</Link></p>
      <h1 className="display" style={{ fontSize: 30 }}>{round.title}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Treningstider for {formatDayShort(round.from)}–{formatDayShort(round.to)}. {round.status === 'open' ? <>Frist for ønsker: <strong>{formatDayShort(round.deadline)}</strong>.</> : round.status === 'closed' ? 'Runden er stengt for nye ønsker. Klubben fordeler nå.' : 'Tidene er fordelt.'}
      </p>
      {round.intro && <div className="card" style={{ whiteSpace: 'pre-wrap' }}>{round.intro}</div>}
      {teams.length === 0 ? (
        <div className="card">{isAdmin ? 'Ingen lag er med i runden.' : 'Ingen av lagene dine er med i denne runden.'}</div>
      ) : (
        <>
          {teams.length > 1 && (
            <div className="team-filter" role="group" aria-label="Velg lag">
              {teams.map((t) => (
                <button type="button" key={t.id} aria-pressed={teamId === t.id} onClick={() => { const p = new URLSearchParams(params); p.set('lag', t.id); setParams(p, { replace: true }); }}>{t.data.name}</button>
              ))}
            </div>
          )}
          {round.status === 'done' && (
            <PlanForTeam slots={round.plan?.[teamId] ?? []} fieldName={(id) => fieldById.get(id)?.name ?? 'ukjent bane'} parts={(id) => fieldById.get(id)?.parts ?? 1} teamName={teamById.get(teamId)?.name ?? ''} />
          )}
          {saved === undefined ? <CenterSpinner /> : (
            <WishForm key={`${teamId}|${saved ? 'x' : '-'}`} round={round} roundId={roundId} teamId={teamId} saved={saved} uid={user.uid} />
          )}
        </>
      )}
    </ClubLayout>
  );
}

function PlanForTeam({ slots, fieldName, parts, teamName }: { slots: PlanSlot[]; fieldName: (id: string) => string; parts: (id: string) => number; teamName: string }) {
  return (
    <div className="card ok">
      <h2>Tildelte tider for {teamName}</h2>
      {slots.length === 0 ? <p className="muted" style={{ margin: 0 }}>Laget fikk ingen faste tider i denne runden. Ta kontakt med baneansvarlig.</p> : (
        <ul className="plain">
          {[...slots].sort((a, b) => a.weekday - b.weekday).map((s, i) => (
            <li key={i}>{slotText(s, fieldName, partsLabelLower(parts(s.fieldId) as 1 | 2 | 4, s.parts))}</li>
          ))}
        </ul>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>Tidene ligger i kalenderen og på Min side.</p>
    </div>
  );
}

function WishForm({ round, roundId, teamId, saved, uid }: { round: TrainingRound; roundId: string; teamId: string; saved: TrainingWish | null; uid: string }) {
  const { clubId, fields } = useClub();
  const { busy, run } = useRun();
  const readOnly = round.status !== 'open';
  const roundFields = fields.filter((f) => round.fieldIds.includes(f.id));
  const fieldParts = (id: string) => roundFields.find((f) => f.id === id)?.data.parts ?? 1;
  const [sessions, setSessions] = useState(saved?.sessions ?? Math.min(2, round.maxSessions));
  const [options, setOptions] = useState<WishSlot[][]>(() => {
    const base = Array.from({ length: round.priorities }, (_, i) => saved?.options[i]?.slots.map((s) => ({ ...s })) ?? []);
    return base;
  });
  const [note, setNote] = useState(saved?.note ?? '');
  const [touched, setTouched] = useState(false);

  // Hver prioritering har like mange økter som laget ber om.
  const rows = options.map((o) => Array.from({ length: sessions }, (_, j) => o[j] ?? emptySlot()));
  const setSlot = (p: number, j: number, patch: Partial<WishSlot>) => {
    const next = rows.map((o) => o.map((s) => ({ ...s })));
    const s = { ...next[p][j], ...patch };
    if (patch.fieldId !== undefined && !shareOptions(fieldParts(s.fieldId)).includes(s.share)) s.share = 1;
    next[p][j] = s;
    setOptions(next);
  };
  const copyFirst = (p: number) => setOptions(rows.map((o, i) => (i === p ? rows[0].map((s) => ({ ...s })) : o)));

  // Tomme prioriteringer (etter den første) tas ikke med.
  const filled = (o: WishSlot[]) => o.some((s) => s.fieldId || s.weekday >= 0);
  const outOptions = rows.filter((o, i) => i === 0 || filled(o)).map((slots) => ({ slots }));
  const errs = wishErrors({ sessions, options: outOptions }, round);

  async function save() {
    setTouched(true);
    if (errs.length) return;
    await run(() => setDoc(doc(db, 'clubs', clubId, 'trainingWishes', `${roundId}_${teamId}`), {
      roundId, teamId, sessions, options: outOptions, note: note.trim().slice(0, 1000), updatedAt: Date.now(), updatedBy: uid,
    } satisfies TrainingWish), 'Ønskene er sendt. Du kan endre dem fram til fristen.');
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      {saved && <p className="small muted" style={{ margin: 0 }}>Sist sendt {new Date(saved.updatedAt).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' })}.{!readOnly && ' Endringer lagres når du trykker «Send ønsker» igjen.'}</p>}
      {!saved && readOnly && <div className="card">Laget sendte ikke ønsker i denne runden.</div>}
      {(saved || !readOnly) && (
        <fieldset className="card wish-form" disabled={readOnly || busy}>
          <label className="field" style={{ maxWidth: 260 }}>Antall økter i uka
            <select value={sessions} onChange={(e) => setSessions(Number(e.target.value))}>
              {Array.from({ length: round.maxSessions }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <p className="small muted" style={{ margin: 0 }}>
            Fyll inn tidene dere helst vil ha som 1. prioritet. Gi gjerne {round.priorities > 2 ? '2. og 3.' : '2.'} prioritet også, så er det lettere for klubben å finne plass til alle.
          </p>
          {rows.slice(0, round.priorities).map((o, p) => (
            <div key={p} className="fieldset wish-prio">
              <div className="spread">
                <strong>{p + 1}. prioritet{p > 0 && <span className="muted" style={{ fontWeight: 400 }}> (valgfri)</span>}</strong>
                {p > 0 && !readOnly && <button type="button" className="small" onClick={() => copyFirst(p)}>Kopier fra 1. prioritet</button>}
              </div>
              {o.map((s, j) => (
                <div key={j} className="wish-slot" role="group" aria-label={`${p + 1}. prioritet, økt ${j + 1}`}>
                  <label className="field">Dag
                    <select value={s.weekday} onChange={(e) => setSlot(p, j, { weekday: Number(e.target.value) })}>
                      <option value={-1}>Velg dag</option>
                      {WEEKDAY_NAMES.map((d, i) => <option key={i} value={i}>{d[0].toUpperCase() + d.slice(1)}</option>)}
                    </select>
                  </label>
                  <label className="field">Fra<input type="time" step={900} value={s.start} onChange={(e) => setSlot(p, j, { start: e.target.value })} /></label>
                  <label className="field">Til<input type="time" step={900} value={s.end} onChange={(e) => setSlot(p, j, { end: e.target.value })} /></label>
                  <label className="field">Bane
                    <select value={s.fieldId} onChange={(e) => setSlot(p, j, { fieldId: e.target.value })}>
                      <option value="">Velg bane</option>
                      {roundFields.map((f) => <option key={f.id} value={f.id}>{f.data.name}</option>)}
                    </select>
                  </label>
                  <label className="field">Del av banen
                    <select value={s.share} onChange={(e) => setSlot(p, j, { share: Number(e.target.value) as WishShare })}>
                      {shareOptions(fieldParts(s.fieldId)).map((x) => <option key={x} value={x}>{SHARE_LABEL[x]}</option>)}
                    </select>
                  </label>
                </div>
              ))}
            </div>
          ))}
          <label className="field">Kommentar til klubben (valgfri)
            <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="F.eks. «Kan ikke trene fredag» eller «Deler gjerne bane med J12»." />
          </label>
          {touched && errs.length > 0 && (
            <div className="card warn" role="alert">
              <strong>Sjekk dette før du sender:</strong>
              <ul style={{ margin: '6px 0 0' }}>{errs.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          )}
          {!readOnly && (
            <div className="row">
              <button className="primary" type="button" onClick={save} disabled={busy}>{saved ? 'Send oppdaterte ønsker' : 'Send ønsker'}</button>
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}
