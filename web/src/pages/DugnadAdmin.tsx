// Admin: dugnader per lag, kampdugnader fra hjemmekamper, og maler for kampdugnad.
import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, runTransaction, updateDoc } from 'firebase/firestore';
import { useAuth } from '../auth';
import { colorVars, useClub, type WithId } from '../club';
import { useDugnadSignups, useDugnads, useTeamBookings, useTodayStart } from '../hooks';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { groupTeams } from '../components/TeamOptions';
import { DugnadView } from '../components/DugnadView';
import { Spinner } from '../components/ui';
import type { Booking, Dugnad, DugnadKind, DugnadRole, DugnadShop, DugnadTemplate } from '@shared/model';
import { validateShop } from '@shared/dugnadShop';
import { DUGNAD_KEEP_DAYS_MAX, DUGNAD_MAX_TEMPLATES } from '@shared/model';
import { DUGNAD_KIND_LABEL, attendanceByTeam, keepDays, hasSignup, dugnadFromMatch, splitCount, templateFor, totalNeeded, validateDugnad } from '@shared/dugnad';
import { addDays, formatDayShort, formatRange, osloDay } from '@shared/time';

type Draft = {
  kind: DugnadKind;
  title: string;
  day: string;
  from: string;
  to: string;
  place: string;
  note: string;
  teamIds: string[];
  perTeam: Record<string, number>;
  roles: DugnadRole[];
  matchBookingId?: string;
  templateId?: string;
  ownerTeamId?: string;
  /** Bestillingsside for salgsdugnad */
  shop: DugnadShop | null;
  /** Hvem som opprettet dugnaden; beholdes når den endres */
  createdBy?: string;
  createdAt?: number;
};

export const emptyDraft = (kind: DugnadKind, day: string, ownerTeamId?: string): Draft => ({
  kind, title: '', day, from: '', to: '', place: '', note: '', teamIds: ownerTeamId ? [ownerTeamId] : [], perTeam: {}, roles: [],
  shop: null, ...(ownerTeamId ? { ownerTeamId } : {}),
});

export const toDraft = (d: Dugnad): Draft => ({
  kind: d.kind, title: d.title, day: d.day, from: d.from ?? '', to: d.to ?? '', place: d.place ?? '', note: d.note ?? '',
  teamIds: [...d.teamIds], perTeam: { ...(d.perTeam ?? {}) }, roles: (d.roles ?? []).map((r) => ({ ...r })),
  matchBookingId: d.matchBookingId, templateId: d.templateId, createdBy: d.createdBy, createdAt: d.createdAt,
  shop: d.shop ? { ...d.shop, products: d.shop.products.map((p) => ({ ...p })) } : null,
  ...(d.ownerTeamId ? { ownerTeamId: d.ownerTeamId } : {}),
});

export function DugnadAdmin() {
  const { clubId, club, teams, teamById, fieldById } = useClub();
  const { busy, run } = useRun();
  const todayStart = useTodayStart();
  const today = osloDay(todayStart);
  const [showPast, setShowPast] = useState(false);
  const [edit, setEditState] = useState<{ id?: string; draft: Draft } | null>(null);
  // Nytt skjema hver gang man åpner en dugnad, også når det er samme dugnad.
  const [editKey, setEditKey] = useState(0);
  const setEdit = (e: { id?: string; draft: Draft } | null) => { setEditState(e); setEditKey((k) => k + 1); };
  const [matchTeam, setMatchTeam] = useState('');
  const dugnads = useDugnads(clubId, showPast ? addDays(today, -365) : today);
  const templates = club?.dugnadTemplates ?? [];

  // Hjemmekamper: for lagene som har mal (typisk A-lagene), eller laget som er valgt.
  const templateTeams = useMemo(() => [...new Set(templates.map((t) => t.teamId).filter((x): x is string => !!x))], [templates]);
  const matchTeamIds = matchTeam ? [matchTeam] : templateTeams;
  const teamBookings = useTeamBookings(clubId, matchTeamIds, todayStart);
  const matches = useMemo(() => (teamBookings ?? [])
    .filter((b) => b.data.kind === 'match' && b.data.status !== 'cancelled' && b.data.status !== 'rejected')
    .slice(0, 30), [teamBookings]);
  const dugnadByMatch = useMemo(() => new Map((dugnads ?? []).filter((d) => d.data.matchBookingId).map((d) => [d.data.matchBookingId!, d])), [dugnads]);

  const fromMatch = (m: WithId<Booking>) => {
    const team = m.data.teamId ? teamById.get(m.data.teamId) : undefined;
    const t = templateFor(templates, m.data.teamId);
    const f = fieldById.get(m.data.fieldId);
    setEdit({ draft: { ...emptyDraft('match', m.data.day), ...dugnadFromMatch(m.data, team, t), place: f?.name ?? '', matchBookingId: m.id } });
  };

  const remove = (d: WithId<Dugnad>) => {
    const n = Object.values(d.data.takenByTeam ?? {}).reduce((a, b) => a + b, 0);
    if (!confirm(`Slette «${d.data.title}»? Lagene ser den ikke lenger.${n ? ` ${n} påmeldte slettes også.` : ''}`)) return;
    run(() => deleteDoc(doc(db, 'clubs', clubId, 'dugnads', d.id)), 'Dugnaden er slettet');
  };

  const shown = (dugnads ?? []).filter((d) => showPast || d.data.day >= today);
  const [openSignups, setOpenSignups] = useState<string | null>(null);

  return (
    <div className="cal-layout">
      <div className="cal-main stack" style={{ gap: 18 }}>
        {edit ? <DugnadForm key={editKey} id={edit.id} initial={edit.draft} onDone={() => setEdit(null)} /> : <>
        <div className="card">
          <div className="spread">
            <h2>Dugnader</h2>
            <div className="row">
              {(['sale', 'match', 'other'] as const).map((k) => (
                <button key={k} className={`small${k === 'sale' ? ' primary' : ''}`} onClick={() => setEdit({ draft: emptyDraft(k, addDays(today, 7)) })}>+ {DUGNAD_KIND_LABEL[k]}</button>
              ))}
            </div>
          </div>
          <label className="check small"><input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />Vis også dugnader det siste året</label>
          {dugnads === null ? <Spinner /> : shown.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>{showPast ? 'Ingen dugnader det siste året.' : 'Ingen kommende dugnader. Tidligere dugnader ser du med avkrysningen over.'} Lag en salgsdugnad for alle eller noen lag, eller en kampdugnad fra en hjemmekamp under.</p>
          ) : (
            <ul className="list">
              {shown.map((d) => (
                <li key={d.id} className="spread" style={{ alignItems: 'flex-start', flexWrap: 'wrap', opacity: d.data.day < today ? 0.6 : 1 }}>
                  {openSignups === d.id ? <AdminSignups d={d} /> : <DugnadView d={d.data} showTeams />}
                  <div className="row" style={{ flex: 'none' }}>
                    {hasSignup(d.data) && (
                      <button className="small" aria-expanded={openSignups === d.id} onClick={() => setOpenSignups(openSignups === d.id ? null : d.id)}>
                        Påmeldte ({Object.values(d.data.takenByTeam ?? {}).reduce((a, b) => a + b, 0)})
                      </button>
                    )}
                    <button className="small" onClick={() => setEdit({ id: d.id, draft: toDraft(d.data) })}>Endre</button>
                    <button className="small" onClick={() => setEdit({ draft: { ...toDraft(d.data), matchBookingId: undefined, createdBy: undefined, createdAt: undefined, day: addDays(d.data.day, 7) } })}>Kopier</button>
                    <button className="small danger" disabled={busy} onClick={() => remove(d)}>Slett</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="spread">
            <h2>Kampdugnad fra hjemmekamp</h2>
            <label className="row small muted" style={{ gap: 8 }}>
              Kamper for
              <select value={matchTeam} onChange={(e) => setMatchTeam(e.target.value)} style={{ width: 'auto' }}>
                <option value="">{templateTeams.length ? 'Lag med mal' : 'Velg lag'}</option>
                {teams.filter((t) => t.data.active).map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}
              </select>
            </label>
          </div>
          <p className="small muted" style={{ margin: 0 }}>Hjemmekamper hentes fra fotball.no. Velg en kamp, så fylles tid og oppgaver ut fra malen for laget. Kamper som ikke ligger i kalenderen, legger du inn med «+ Kampdugnad».</p>
          {matchTeamIds.length === 0 ? (
            <p className="small" style={{ margin: 0 }}>Lag en mal for A-lagene til høyre, eller velg et lag over.</p>
          ) : teamBookings === null ? <Spinner /> : matches.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>Ingen kommende hjemmekamper.</p>
          ) : (
            <ul className="list">
              {matches.map((m) => {
                const has = dugnadByMatch.get(m.id);
                return (
                  <li key={m.id} className="spread">
                    <span className="stack" style={{ gap: 0 }}>
                      <strong>{m.data.title}</strong>
                      <span className="small muted">{formatDayShort(m.data.day)} · {formatRange(m.data.start, m.data.end)} · {teamById.get(m.data.teamId ?? '')?.name ?? ''}</span>
                    </span>
                    {has
                      ? <button className="small" onClick={() => setEdit({ id: has.id, draft: toDraft(has.data) })}>Dugnad laget · endre</button>
                      : <button className="small primary" onClick={() => fromMatch(m)}>Lag dugnad</button>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <Report />
        </>}
      </div>
      <aside>
        <Templates />
        <KeepDays />
      </aside>
    </div>
  );
}

/* ---------- Skjema ---------- */

/** Skjema for dugnad. Med ownerTeamId i utkastet er det lagets egen dugnad: laget er fast, og kampdugnad er ikke et valg. */
export function DugnadForm({ id, initial, onDone }: { id?: string; initial: Draft; onDone: () => void }) {
  const { clubId, teams, teamGroupColors } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const [d, setD] = useState<Draft>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const active = teams.filter((t) => t.data.active);
  const groups = groupTeams(active);
  const total = totalNeeded(d.roles);
  const perTeamSum = d.teamIds.reduce((n, t) => n + (d.perTeam[t] ?? 0), 0);

  const setTeams = (ids: string[]) => {
    const keep = new Set(ids);
    setD({ ...d, teamIds: active.map((t) => t.id).filter((x) => keep.has(x)), perTeam: Object.fromEntries(Object.entries(d.perTeam).filter(([k]) => keep.has(k))) });
  };
  const toggle = (tid: string) => setTeams(d.teamIds.includes(tid) ? d.teamIds.filter((x) => x !== tid) : [...d.teamIds, tid]);
  const toggleGroup = (ids: string[]) => {
    const all = ids.every((x) => d.teamIds.includes(x));
    setTeams(all ? d.teamIds.filter((x) => !ids.includes(x)) : [...new Set([...d.teamIds, ...ids])]);
  };

  const today = osloDay(Date.now());
  const validate = () => {
    const perTeam = Object.fromEntries(Object.entries(d.perTeam).filter(([k, v]) => d.teamIds.includes(k) && v > 0));
    const roles = d.roles.map((r) => ({ label: r.label.trim(), count: r.count })).filter((r) => r.label || r.count);
    const shop = d.kind === 'sale' && d.shop ? cleanShop(d.shop) : null;
    return [
      ...validateDugnad({ ...d, title: d.title.trim(), roles, perTeam }, { today, originalDay: id ? initial.day : undefined }),
      ...(shop ? validateShop(shop, { today, originalClosesDay: id ? initial.shop?.closesDay : undefined }) : []),
    ];
  };
  // Når feilene først vises, oppdateres de mens man retter, så gamle meldinger ikke blir stående.
  useEffect(() => { if (errors.length) setErrors(validate()); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const perTeam = Object.fromEntries(Object.entries(d.perTeam).filter(([k, v]) => d.teamIds.includes(k) && v > 0));
    const roles = d.roles.map((r) => ({ label: r.label.trim(), count: r.count })).filter((r) => r.label || r.count);
    const check = { ...d, title: d.title.trim(), roles, perTeam };
    const shop = d.kind === 'sale' && d.shop ? cleanShop(d.shop) : null;
    const e = validate();
    setErrors(e);
    if (e.length) return;
    const now = Date.now();
    const data: Record<string, unknown> = {
      kind: d.kind, title: check.title, day: d.day, teamIds: d.teamIds, updatedAt: now,
      createdBy: d.createdBy ?? user?.uid ?? '', createdAt: d.createdAt ?? now,
    };
    if (d.from) data.from = d.from;
    if (d.to) data.to = d.to;
    if (d.place.trim()) data.place = d.place.trim();
    if (d.note.trim()) data.note = d.note.trim();
    if (Object.keys(perTeam).length) data.perTeam = perTeam;
    if (roles.length) data.roles = roles;
    if (d.matchBookingId) data.matchBookingId = d.matchBookingId;
    if (d.templateId) data.templateId = d.templateId;
    if (d.ownerTeamId) data.ownerTeamId = d.ownerTeamId;
    if (shop) data.shop = shop;
    const ok = await run(async () => {
      if (id) {
        // Tellerne for påmeldte holdes av Cloud Functions; ta med det som står nå.
        const ref = doc(db, 'clubs', clubId, 'dugnads', id);
        await runTransaction(db, async (tx) => {
          const cur = await tx.get(ref);
          if (!cur.exists()) throw new Error('Dugnaden er slettet i mellomtiden.');
          const { taken, takenByTeam, sold, soldTotal } = cur.data() as Dugnad;
          const removed = Object.keys(takenByTeam ?? {}).filter((t) => !d.teamIds.includes(t));
          if (removed.length) throw new Error('Et lag du har tatt bort, har påmeldte. Fjern påmeldingene først (under «Påmeldte»).');
          tx.set(ref, { ...data, ...(taken ? { taken } : {}), ...(takenByTeam ? { takenByTeam } : {}), ...(sold ? { sold } : {}), ...(soldTotal !== undefined ? { soldTotal } : {}) });
        });
      } else {
        await addDoc(collection(db, 'clubs', clubId, 'dugnads'), data);
      }
    }, id ? 'Dugnaden er lagret' : d.ownerTeamId ? 'Dugnaden er lagt inn' : `Dugnaden er sendt til ${d.teamIds.length === 1 ? '1 lag' : `${d.teamIds.length} lag`}`);
    if (ok) onDone();
  };

  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h2>{id ? 'Endre dugnad' : `Ny ${DUGNAD_KIND_LABEL[d.kind].toLowerCase()}`}</h2>
      <div className="segmented" role="group" aria-label="Type dugnad">
        {(d.ownerTeamId ? (['sale', 'other'] as const) : (['sale', 'match', 'other'] as const)).map((k) => <button key={k} type="button" aria-pressed={d.kind === k} onClick={() => setD({ ...d, kind: k })}>{DUGNAD_KIND_LABEL[k]}</button>)}
      </div>
      <label className="field">Navn
        <input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })}
          placeholder={d.kind === 'sale' ? 'Salg av tennbriketter' : d.kind === 'match' ? 'Kampdugnad: A-lag – Nabo IL' : 'Rydding rundt banene'} />
      </label>
      <div className="grid-3">
        <label className="field">{d.kind === 'sale' ? 'Dato / frist' : 'Dato'}<input type="date" value={d.day} onChange={(e) => setD({ ...d, day: e.target.value })} /></label>
        <label className="field">Fra<input type="time" value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} /></label>
        <label className="field">Til<input type="time" value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} /></label>
      </div>
      <label className="field">Sted<input value={d.place} onChange={(e) => setD({ ...d, place: e.target.value })} placeholder="Klubbhuset, kiosken" /></label>

      <fieldset className="fieldset">
        <legend>Oppgaver og antall</legend>
        {d.roles.map((r, i) => (
          <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
            <input aria-label="Oppgave" value={r.label} placeholder="Kiosk" onChange={(e) => setD({ ...d, roles: d.roles.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} />
            <input aria-label={`Antall for ${r.label || 'oppgaven'}`} type="number" min={1} max={500} value={r.count || ''} style={{ width: 90 }}
              onChange={(e) => setD({ ...d, roles: d.roles.map((x, j) => j === i ? { ...x, count: Math.round(Number(e.target.value)) } : x) })} />
            <button type="button" className="small" aria-label={`Fjern ${r.label || 'oppgaven'}`} onClick={() => setD({ ...d, roles: d.roles.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <div className="spread">
          <button type="button" className="small" onClick={() => setD({ ...d, roles: [...d.roles, { label: '', count: 1 }] })}>+ Oppgave</button>
          {total > 0 && <span className="small muted">Totalt {total} personer</span>}
        </div>
      </fieldset>

      {d.kind === 'sale' && <ShopEditor shop={d.shop} day={d.day} today={today} onChange={(shop) => setD({ ...d, shop })} />}

      {!d.ownerTeamId && <fieldset className="fieldset">
        <legend>Lag ({d.teamIds.length} valgt)</legend>
        <div className="row">
          <button type="button" className="small" onClick={() => setTeams(d.teamIds.length === active.length ? [] : active.map((t) => t.id))}>
            {d.teamIds.length === active.length ? 'Fjern alle' : 'Alle lag'}
          </button>
          {groups.filter((g) => g.group).map((g) => {
            const ids = g.teams.map((t) => t.id);
            const all = ids.every((x) => d.teamIds.includes(x));
            return <button key={g.group} type="button" className="small group-btn" aria-pressed={all} style={colorVars(teamGroupColors.get(g.group))} onClick={() => toggleGroup(ids)}>{all ? '✓ ' : ''}{g.group}</button>;
          })}
        </div>
        <div className="team-pick">
          {groups.map((g) => (
            <div key={g.group || '-'} className="team-pick-group" style={colorVars(teamGroupColors.get(g.group))}>
              {g.group && <span className="team-pick-title">{g.group}</span>}
              {g.teams.map((t) => (
                <label key={t.id} className="team-pick-item">
                  <input type="checkbox" checked={d.teamIds.includes(t.id)} onChange={() => toggle(t.id)} />
                  <span className="grow">{t.data.name}</span>
                  {d.teamIds.includes(t.id) && (
                    <input type="number" min={0} max={500} aria-label={`Antall fra ${t.data.name}`} placeholder="Antall" value={d.perTeam[t.id] || ''}
                      onChange={(e) => setD({ ...d, perTeam: { ...d.perTeam, [t.id]: Math.max(0, Math.round(Number(e.target.value))) } })} />
                  )}
                </label>
              ))}
            </div>
          ))}
        </div>
        {d.teamIds.length > 0 && (
          <div className="spread">
            <span className="small muted">Antall per lag er valgfritt.{perTeamSum > 0 && ` Sum: ${perTeamSum}${total ? ` av ${total}` : ''}.`}</span>
            {total > 0 && <button type="button" className="small" onClick={() => setD({ ...d, perTeam: splitCount(total, d.teamIds) })}>Fordel {total} på lagene</button>}
          </div>
        )}
      </fieldset>}

      <label className="field">{d.ownerTeamId ? 'Beskjed' : 'Beskjed til lagene'}
        <textarea rows={4} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Hva skal gjøres, hvem man melder seg til, oppmøtested …" />
        <span className="small muted">Vises på lagsidene, som er åpne for alle. Ikke skriv navn eller telefonnummer her.</span>
      </label>

      {errors.length > 0 && <div className="alert err" role="alert"><div>{errors.map((e) => <div key={e}>{e}</div>)}</div></div>}
      <div className="row">
        <button className="primary" disabled={busy} onClick={save}>{id ? 'Lagre' : d.ownerTeamId ? 'Legg inn dugnaden' : 'Send til lagene'}</button>
        <button onClick={onDone}>Avbryt</button>
      </div>
    </div>
  );
}

const newId = () => Math.random().toString(36).slice(2, 10);

function cleanShop(shop: DugnadShop): DugnadShop {
  const out: DugnadShop = {
    open: shop.open,
    payment: shop.payment.trim(),
    products: shop.products.map((p) => ({ id: p.id, name: p.name.trim(), price: Math.round(p.price) })).filter((p) => p.name || p.price),
  };
  if (shop.delivery?.trim()) out.delivery = shop.delivery.trim();
  if (shop.closesDay) out.closesDay = shop.closesDay;
  return out;
}

/** Produkter, betaling og levering for bestillingssiden til en salgsdugnad. */
function ShopEditor({ shop, day, today, onChange }: { shop: DugnadShop | null; day: string; today: string; onChange: (s: DugnadShop | null) => void }) {
  if (!shop) {
    return (
      <fieldset className="fieldset">
        <legend>Bestillingsside</legend>
        <p className="small muted" style={{ margin: 0 }}>
          Lag en enkel bestillingsside med produkter og pris. Hver selger får sin egen lenke å dele med familie og naboer,
          og salget telles på selgeren. Betaling og levering skjer utenfor Lagtid.
        </p>
        <div><button type="button" className="small" onClick={() => onChange({ open: true, payment: '', products: [{ id: newId(), name: '', price: 0 }] })}>Lag bestillingsside</button></div>
      </fieldset>
    );
  }
  const set = (p: Partial<DugnadShop>) => onChange({ ...shop, ...p });
  return (
    <fieldset className="fieldset">
      <legend>Bestillingsside</legend>
      {shop.products.map((p, i) => (
        <div key={p.id} className="row" style={{ flexWrap: 'nowrap' }}>
          <input aria-label="Produkt" value={p.name} placeholder="Tennbriketter, 10 pk" maxLength={80}
            onChange={(e) => set({ products: shop.products.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
          <input aria-label={`Pris for ${p.name || 'produktet'} i kroner`} type="number" min={1} max={100000} value={p.price || ''} placeholder="kr" style={{ width: 100 }}
            onChange={(e) => set({ products: shop.products.map((x, j) => j === i ? { ...x, price: Math.round(Number(e.target.value)) } : x) })} />
          <button type="button" className="small" aria-label={`Fjern ${p.name || 'produktet'}`} onClick={() => set({ products: shop.products.filter((_, j) => j !== i) })}>✕</button>
        </div>
      ))}
      <div><button type="button" className="small" onClick={() => set({ products: [...shop.products, { id: newId(), name: '', price: 0 }] })}>+ Produkt</button></div>
      <label className="field">Betaling
        <textarea rows={2} maxLength={1000} value={shop.payment} onChange={(e) => set({ payment: e.target.value })} placeholder="Vipps til laget på nummer …, merk med navnet ditt" />
      </label>
      <label className="field">Levering (valgfritt)
        <input maxLength={300} value={shop.delivery ?? ''} onChange={(e) => set({ delivery: e.target.value })} placeholder="Selgeren leverer i uke 12" />
      </label>
      <div className="grid-2">
        <label className="field">Siste dag for bestilling (valgfritt)<input type="date" value={shop.closesDay ?? ''} onChange={(e) => set({ closesDay: e.target.value })} /></label>
        <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={shop.open} onChange={(e) => set({ open: e.target.checked })} />Bestillingssiden er åpen</label>
      </div>
      {shop.open && day && (shop.closesDay || day) < today && (
        <div className="alert warn" role="status">Siste dag for bestilling ({formatDayShort(shop.closesDay || day)}) har passert, så bestillingssiden er stengt for kjøpere. Velg en senere dag for å åpne den igjen.</div>
      )}
      <span className="small muted">Prisene er det kjøperen betaler. Selgerne legges inn etter at dugnaden er lagret.</span>
      <div><button type="button" className="small danger" onClick={() => onChange(null)}>Fjern bestillingssiden</button></div>
    </fieldset>
  );
}

/* ---------- Maler for kampdugnad ---------- */

function Templates() {
  const { clubId, club, teams, teamById } = useClub();
  const { busy, run } = useRun();
  const list = club?.dugnadTemplates ?? [];
  const [edit, setEdit] = useState<DugnadTemplate | null>(null);
  const save = (next: DugnadTemplate[], ok: string) => run(() => updateDoc(doc(db, 'clubs', clubId), { dugnadTemplates: next }), ok);

  if (edit) {
    const valid = edit.name.trim() && edit.roles.every((r) => r.label.trim() && r.count > 0) && edit.arriveMinutes >= 0 && edit.doneMinutes >= 0;
    return (
      <div className="card stack" style={{ gap: 12 }}>
        <h2>{list.some((t) => t.id === edit.id) ? 'Endre mal' : 'Ny mal for kampdugnad'}</h2>
        <label className="field">Navn<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Kamp herrer A-lag" /></label>
        <label className="field">Gjelder kamper for
          <select value={edit.teamId ?? ''} onChange={(e) => setEdit({ ...edit, teamId: e.target.value || undefined })}>
            <option value="">Alle lag uten egen mal</option>
            {teams.filter((t) => t.data.active).map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}
          </select>
        </label>
        <div className="grid-2">
          <label className="field">Oppmøte (min før avspark)<input type="number" min={0} max={600} value={edit.arriveMinutes} onChange={(e) => setEdit({ ...edit, arriveMinutes: Math.max(0, Math.round(Number(e.target.value))) })} /></label>
          <label className="field">Ferdig (min etter avspark)<input type="number" min={0} max={600} value={edit.doneMinutes} onChange={(e) => setEdit({ ...edit, doneMinutes: Math.max(0, Math.round(Number(e.target.value))) })} /></label>
        </div>
        <fieldset className="fieldset">
          <legend>Oppgaver og antall</legend>
          {edit.roles.map((r, i) => (
            <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
              <input aria-label="Oppgave" value={r.label} placeholder="Billettsalg" onChange={(e) => setEdit({ ...edit, roles: edit.roles.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} />
              <input aria-label={`Antall for ${r.label || 'oppgaven'}`} type="number" min={1} max={500} value={r.count || ''} style={{ width: 90 }}
                onChange={(e) => setEdit({ ...edit, roles: edit.roles.map((x, j) => j === i ? { ...x, count: Math.round(Number(e.target.value)) } : x) })} />
              <button type="button" className="small" aria-label={`Fjern ${r.label || 'oppgaven'}`} onClick={() => setEdit({ ...edit, roles: edit.roles.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <div className="spread">
            <button type="button" className="small" onClick={() => setEdit({ ...edit, roles: [...edit.roles, { label: '', count: 1 }] })}>+ Oppgave</button>
            <span className="small muted">Totalt {totalNeeded(edit.roles)} personer</span>
          </div>
        </fieldset>
        <div className="row">
          <button className="primary" disabled={busy || !valid} onClick={async () => {
            const clean = { ...edit, name: edit.name.trim(), roles: edit.roles.map((r) => ({ label: r.label.trim(), count: r.count })) };
            if (!clean.teamId) delete clean.teamId;
            const next = list.some((t) => t.id === edit.id) ? list.map((t) => t.id === edit.id ? clean : t) : [...list, clean];
            if (await save(next, 'Malen er lagret')) setEdit(null);
          }}>Lagre mal</button>
          <button onClick={() => setEdit(null)}>Avbryt</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Maler for kampdugnad</h2>
      <p className="small muted" style={{ margin: 0 }}>Hvor mange som trengs på en hjemmekamp, og til hva. Lag gjerne én mal for herrenes og én for damenes A-lag.</p>
      {list.length === 0 ? <p className="small" style={{ margin: 0 }}>Ingen maler ennå.</p> : (
        <ul className="list">
          {list.map((t) => (
            <li key={t.id} className="spread" style={{ alignItems: 'flex-start' }}>
              <span className="stack" style={{ gap: 2 }}>
                <strong>{t.name}</strong>
                <span className="small muted">{t.teamId ? teamById.get(t.teamId)?.name ?? 'Ukjent lag' : 'Alle lag uten egen mal'} · oppmøte {t.arriveMinutes} min før</span>
                <span className="small">{t.roles.map((r) => `${r.label}: ${r.count}`).join(' · ')} · totalt {totalNeeded(t.roles)}</span>
              </span>
              <span className="row" style={{ flex: 'none' }}>
                <button className="small" onClick={() => setEdit({ ...t, roles: t.roles.map((r) => ({ ...r })) })}>Endre</button>
                <button className="small danger" disabled={busy} onClick={() => confirm(`Slette malen «${t.name}»?`) && save(list.filter((x) => x.id !== t.id), 'Malen er slettet')}>Slett</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.length < DUGNAD_MAX_TEMPLATES && (
        <div><button className="small primary" onClick={() => setEdit({ id: `mal-${Date.now().toString(36)}`, name: '', arriveMinutes: 90, doneMinutes: 120, roles: [{ label: 'Kiosk', count: 3 }, { label: 'Billettsalg', count: 2 }, { label: 'Vakt', count: 4 }] })}>+ Ny mal</button></div>
      )}
    </div>
  );
}

/** Påmeldte til én dugnad, for baneansvarlig. */
function AdminSignups({ d }: { d: WithId<Dugnad> }) {
  const { clubId } = useClub();
  const list = useDugnadSignups(clubId, { dugnadId: d.id });
  return (
    <div className="stack grow" style={{ gap: 6, minWidth: 260 }}>
      <DugnadView d={d.data} id={d.id} showTeams signups={list ?? []} />
      {list === null ? <Spinner /> : list.length === 0 ? <span className="small muted">Ingen har meldt seg på ennå.</span> : null}
    </div>
  );
}

/* ---------- Rapport og lagring ---------- */

/** Oppmøte per lag for et år, med nedlasting av navnelisten (CSV) til rapportering. */
function Report() {
  const { clubId, club, teams, teamById } = useClub();
  const thisYear = Number(osloDay(Date.now()).slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const dugnads = useDugnads(clubId, from, undefined, true, to);
  const signups = useDugnadSignups(clubId, { fromDay: from, toDay: to });
  const days = keepDays(club ?? undefined);
  const order = new Map(teams.map((t, i) => [t.id, i]));
  const rows = useMemo(() => attendanceByTeam((dugnads ?? []).map((d) => d.data), (signups ?? []).map((x) => x.data))
    .sort((a, b) => (order.get(a.teamId) ?? 999) - (order.get(b.teamId) ?? 999)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [dugnads, signups, teams]);
  const sum = rows.reduce((a, r) => ({ dugnads: a.dugnads + r.dugnads, signedUp: a.signedUp + r.signedUp, attended: a.attended + r.attended }), { dugnads: 0, signedUp: 0, attended: 0 });

  const download = () => {
    const byId = new Map((dugnads ?? []).map((d) => [d.id, d.data]));
    const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [['Dato', 'Dugnad', 'Lag', 'Oppgave', 'Navn', 'Møtte'].join(';')];
    for (const x of [...(signups ?? [])].sort((a, b) => a.data.day.localeCompare(b.data.day))) {
      const s = x.data;
      lines.push([s.day, byId.get(s.dugnadId)?.title ?? '', teamById.get(s.teamId)?.name ?? '', s.role, s.name,
        s.attended === true ? 'ja' : s.attended === false ? 'nei' : 'ikke registrert'].map(esc).join(';'));
    }
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dugnad-oppmote-${year}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="card">
      <div className="spread">
        <h2>Oppmøte per lag</h2>
        <label className="row small muted" style={{ gap: 8 }}>År
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} style={{ width: 'auto' }}>
            {[thisYear, thisYear - 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Grunnlag for rapportering, for eksempel til stiftelser. Lagleder krysser av for oppmøte etter dugnaden.
        Påmeldinger lagres i {days === 365 ? 'ett år' : `${days} dager`} etter dugnaden, så eldre dugnader kan mangle her.
      </p>
      {dugnads === null || signups === null ? <Spinner /> : rows.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen dugnader i {year}.</p> : (
        <>
          <div className="table-wrap">
            <table className="report">
              <thead><tr><th scope="col">Lag</th><th scope="col">Dugnader</th><th scope="col">Påmeldt</th><th scope="col">Møtte</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.teamId}><th scope="row">{teamById.get(r.teamId)?.name ?? 'Ukjent lag'}</th><td>{r.dugnads}</td><td>{r.signedUp}</td><td>{r.attended}{r.noShow ? <span className="muted"> ({r.noShow} møtte ikke)</span> : ''}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row">Totalt</th><td /><td>{sum.signedUp}</td><td>{sum.attended}</td></tr></tfoot>
            </table>
          </div>
          <div className="row">
            <button className="small" onClick={download} disabled={!signups.length}>Last ned navneliste (CSV)</button>
            <span className="small muted">Inneholder navn. Del den bare med dem som trenger den.</span>
          </div>
        </>
      )}
    </div>
  );
}

/** Hvor lenge påmeldinger og oppmøte lagres. */
function KeepDays() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const current = keepDays(club ?? undefined);
  const [v, setV] = useState(String(current));
  const n = Number(v);
  const ok = Number.isInteger(n) && n >= 7 && n <= DUGNAD_KEEP_DAYS_MAX;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Lagring av påmeldinger</h2>
      <p className="small muted" style={{ margin: 0 }}>Navn og oppmøte slettes automatisk så mange dager etter dugnaden. Velg 365 dager hvis klubben må rapportere oppmøte for hele året. Endringen gjelder nye påmeldinger.</p>
      <label className="field">Dager etter dugnaden
        <input type="number" min={7} max={DUGNAD_KEEP_DAYS_MAX} value={v} onChange={(e) => setV(e.target.value)} />
      </label>
      {!ok && <span className="small" role="alert">Velg mellom 7 og {DUGNAD_KEEP_DAYS_MAX} dager.</span>}
      <button className="small" disabled={busy || !ok || n === current} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId), { dugnadKeepDays: n }), 'Lagringstiden er endret')}>Lagre</button>
    </div>
  );
}
