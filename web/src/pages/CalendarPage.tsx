import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router';
import { useClub } from '../club';
import { useDugnadSignups, useDugnads, useRangeBookings, useRangeClosures } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { DayCalendar } from '../components/DayCalendar';
import { BookingPanel } from '../components/BookingPanel';
import { Icon, Spinner, useToast } from '../components/ui';
import { PageIntro } from '../components/PageIntro';
import { TeamOptions, groupTeams } from '../components/TeamOptions';
import { colorKey } from '@shared/colors';
import { WeekMatrix, MonthGrid, DugnadChip, type Row, type Chip } from '../components/RangeViews';
import { DugnadView } from '../components/DugnadView';
import type { Booking } from '@shared/model';
import { addDays, addMonths, atLocal, formatDayLong, formatDayShort, formatMonth, isoWeek, monthRange, osloDay, osloTime, weekStart } from '@shared/time';
import { partsLabel, overlaps, partsOverlap, displayOrder, SLOT_MS } from '@shared/slots';

type Mode = 'dag' | 'uke' | 'maned';
type By = 'bane' | 'lag';
const MODES: { id: Mode; label: string }[] = [{ id: 'dag', label: 'Dag' }, { id: 'uke', label: 'Uke' }, { id: 'maned', label: 'Måned' }];
const STEP_LABEL: Record<Mode, string> = { dag: 'dag', uke: 'uke', maned: 'måned' };

export function CalendarPage() {
  const { clubId, club, fields, member, teams, teamGroupColors, fieldGroupColors, teamColor } = useClub();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const today = osloDay(Date.now());
  const day = params.get('dag') ?? today;
  const teamFilter = params.get('lag') ?? '';
  const prefKey = `klubbhuset.calendar.${clubId}`;
  // Lagret valg leses bare én gang. Etterpå styrer adressen (visning, etter) alene.
  const [pref] = useState(() => readPref(prefKey));
  const mode: Mode = asMode(params.get('visning')) ?? pref.mode ?? 'dag';
  const by: By = params.get('etter') === 'lag' ? 'lag' : params.get('etter') === 'bane' ? 'bane' : pref.by ?? 'bane';
  const [selected, setSelected] = useState<string | null>(null);
  const activeFields = fields.filter((f) => f.data.active);
  const activeTeams = teams.filter((t) => t.data.active);
  const favCount = activeFields.filter((f) => f.data.favorite).length;
  const hasFav = favCount > 0 && favCount < activeFields.length;
  const viewKey = `klubbhuset.fieldView.${clubId}`;
  const [storedView] = useState(() => readView(viewKey));
  // Hvilke baner som vises: 'fav' (favorittene), 'all' (alle) eller id-en til én bane.
  const view = useMemo<string>(() => {
    const ok = (v: string | null) => v === 'all' || (v === 'fav' && hasFav) || (!!v && activeFields.some((f) => f.id === v));
    const p = params.get('baner');
    const fromUrl = p === 'alle' ? 'all' : p === 'favoritter' ? 'fav' : p;
    if (ok(fromUrl)) return fromUrl!;
    return ok(storedView) ? storedView! : hasFav ? 'fav' : 'all';
  }, [params, activeFields, hasFav, storedView]);
  const single = view !== 'all' && view !== 'fav' ? view : null;
  const update = (fn: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(params);
    fn(p);
    setParams(p, { replace: true });
  };
  const setView = (v: string) => {
    update((p) => p.set('baner', v === 'all' ? 'alle' : v === 'fav' ? 'favoritter' : v));
    try { localStorage.setItem(viewKey, v); } catch { /* bare en bekvemmelighet */ }
  };
  const setPref = (m: Mode, b: By) => {
    update((p) => { p.set('visning', m); p.set('etter', b); });
    setSelected(null);
    try { localStorage.setItem(prefKey, JSON.stringify({ mode: m, by: b })); } catch { /* bare en bekvemmelighet */ }
  };
  const startHour = club?.dayStartHour ?? 15;
  const endHour = club?.dayEndHour ?? 22;

  // Datoområdet som vises: én dag, en uke (man–søn) eller hele uker som dekker måneden.
  const { from, to, days } = useMemo(() => {
    if (mode === 'dag') return { from: day, to: day, days: [day] };
    const first = mode === 'uke' ? weekStart(day) : weekStart(monthRange(day).first);
    const last = mode === 'uke' ? addDays(first, 6) : addDays(weekStart(monthRange(day).last), 6);
    const list: string[] = [];
    for (let d = first; d <= last; d = addDays(d, 1)) list.push(d);
    return { from: first, to: last, days: list };
  }, [mode, day]);

  // Hent bare det som trengs: ett lag, favorittbanene, eller alt i perioden.
  const favIds = useMemo(() => activeFields.filter((f) => f.data.favorite).map((f) => f.id), [activeFields]);
  const rangeFilter = useMemo(() => mode === 'dag' ? {}
    : teamFilter ? { teamId: teamFilter }
    : by === 'bane' && single ? { fieldIds: [single] }
    : by === 'bane' && view === 'fav' ? { fieldIds: favIds } : {},
  [mode, teamFilter, by, view, favIds, single]);
  const bookings = useRangeBookings(clubId, from, to, rangeFilter);
  const closures = useRangeClosures(clubId, from, to);
  // Dugnader i perioden. Med et lag valgt: bare dugnadene det laget har fått.
  const dugnads = useDugnads(clubId, from, teamFilter || undefined, true, to);
  const selDugnad = dugnads?.find((d) => d.id === selected) ?? null;
  const dugTeam = selDugnad && teamFilter && selDugnad.data.teamIds.includes(teamFilter) ? teamFilter : undefined;
  const canSeeNames = !!member && !!selDugnad && (member.role === 'admin' || selDugnad.data.teamIds.some((t) => member.teamIds.includes(t)));
  const dugSignups = useDugnadSignups(clubId, member?.role === 'admin' ? { dugnadId: selDugnad?.id } : { teamIds: (member?.teamIds ?? []).filter((t) => selDugnad?.data.teamIds.includes(t)), fromDay: selDugnad?.data.day }, canSeeNames);

  const shown = useMemo(
    () => (bookings ?? []).filter((b) => !teamFilter || b.data.teamId === teamFilter),
    [bookings, teamFilter],
  );
  // Favorittvisning: favorittbanene, pluss andre baner der det valgte laget har noe.
  // Én bane: bare den.
  const shownFields = useMemo(() => view === 'all' ? activeFields : single ? activeFields.filter((f) => f.id === single) : activeFields.filter((f) =>
    f.data.favorite || (teamFilter && shown.some((b) => b.data.fieldId === f.id))), [view, single, activeFields, teamFilter, shown]);
  // Banene gruppert som i oppsettet, til velgeren.
  const fieldGroups = useMemo(() => {
    const out: { group: string; fields: typeof activeFields }[] = [];
    for (const f of activeFields) {
      const g = f.data.group?.trim() ?? '';
      const hit = out.find((x) => x.group === g);
      if (hit) hit.fields.push(f); else out.push({ group: g, fields: [f] });
    }
    return out;
  }, [activeFields]);
  const shownFieldIds = useMemo(() => new Set(shownFields.map((f) => f.id)), [shownFields]);
  const hiddenCount = useMemo(() => by === 'lag' ? 0
    : shown.filter((b) => !shownFieldIds.has(b.data.fieldId) && b.data.status !== 'cancelled' && b.data.status !== 'rejected').length,
  [shown, shownFieldIds, by]);
  // I banevisning for uke/måned tas bare bookinger på synlige baner med.
  const inView = useMemo(() => by === 'bane' ? shown.filter((b) => shownFieldIds.has(b.data.fieldId)) : shown, [by, shown, shownFieldIds]);
  const sel = bookings?.find((b) => b.id === selected) ?? null;

  const fieldById = useMemo(() => new Map(fields.map((f) => [f.id, f.data])), [fields]);
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t.data])), [teams]);
  const placeOf = (b: Booking) => {
    const f = fieldById.get(b.fieldId);
    if (!f) return 'Ukjent bane';
    const all = f.parts === 1 || b.parts.length === f.parts;
    return all ? f.name : `${f.name} · ${partsLabel(f.parts, b.parts).toLowerCase()}`;
  };
  const teamName = (b: Booking) => (b.teamId && teamById.get(b.teamId)?.name) || b.title;
  const partOf = (b: Booking) => {
    const f = fieldById.get(b.fieldId);
    return f && f.parts > 1 && b.parts.length < f.parts ? partsLabel(f.parts, b.parts) : undefined;
  };

  // Rader i lagvisning: lag med noe i perioden (eller det valgte laget), gruppert som i lagoversikten.
  const NO_TEAM = '__uten_lag';
  const teamRows = useMemo<Row[]>(() => {
    const used = new Set(shown.filter((b) => b.data.status === 'confirmed' || b.data.status === 'pending').map((b) => b.data.teamId || NO_TEAM));
    const rows: Row[] = [];
    for (const g of groupTeams(activeTeams)) {
      for (const t of g.teams) if (used.has(t.id) || t.id === teamFilter) rows.push({ id: t.id, label: t.data.name, group: g.group || 'Lag', color: teamColor(t.id) });
    }
    if (used.has(NO_TEAM)) rows.push({ id: NO_TEAM, label: 'Uten lag', group: 'Annet' });
    return rows;
  }, [shown, activeTeams, teamFilter, teamColor]);
  // Baner gruppert etter banegruppe (Kunstgress, Gress …), ellers i vanlig rekkefølge.
  const fieldRows = useMemo<Row[]>(() => {
    const order = [...fieldGroupColors.keys()];
    const rank = (g?: string) => { const i = order.indexOf(g?.trim() ?? ''); return i < 0 ? order.length : i; };
    return [...shownFields]
      .sort((a, b) => rank(a.data.group) - rank(b.data.group))
      .map((f) => {
        const g = f.data.group?.trim();
        const c = g ? fieldGroupColors.get(g) : undefined;
        return { id: f.id, label: f.data.name, group: order.length ? g || 'Andre' : undefined, color: c, groupColor: c };
      });
  }, [shownFields, fieldGroupColors]);
  // Fargeforklaring: gruppene som faktisk vises.
  const legendTeams = useMemo(() => {
    const used = new Set(shown.map((b) => { const t = b.data.teamId && teams.find((x) => x.id === b.data.teamId); return t ? colorKey(t.data) : ''; }).filter(Boolean));
    return [...teamGroupColors].filter(([g]) => used.has(g));
  }, [shown, teams, teamGroupColors]);
  const legendFields = useMemo(() => [...fieldGroupColors].filter(([g]) => shownFields.some((f) => f.data.group?.trim() === g)), [shownFields, fieldGroupColors]);

  const go = (d: string, m: Mode = mode) => {
    update((p) => {
      if (d === today) p.delete('dag'); else p.set('dag', d);
      if (m !== mode) p.set('visning', m);
    });
    setSelected(null);
  };
  const step = (n: number) => go(mode === 'dag' ? addDays(day, n) : mode === 'uke' ? addDays(day, 7 * n) : addMonths(day, n));
  const openDay = (d: string) => go(d, 'dag');
  const isCurrent = mode === 'dag' ? day === today : mode === 'uke' ? weekStart(day) === weekStart(today) : monthRange(day).first === monthRange(today).first;
  const title = mode === 'dag' ? formatDayLong(day)
    : mode === 'uke' ? `Uke ${isoWeek(from)}`
    : formatMonth(day);
  const subtitle = mode === 'uke' ? `${formatDayShort(from)} – ${formatDayShort(to)}` : undefined;

  // Ledige tider: sammenhengende tidsrom på minst én time der hel- eller halvbane er ledig.
  const free = useMemo(() => {
    if (!bookings || mode !== 'dag') return [];
    const out: { field: string; label: string; from: number; to: number }[] = [];
    const first = atHour(day, startHour);
    const last = atHour(day, endHour);
    for (const f of shownFields) {
      const all = displayOrder(f.data.parts);
      const groups = f.data.parts === 4 ? [[0, 1, 2, 3], [0, 2], [1, 3]] : f.data.parts === 2 ? [[0, 1], [0], [1]] : [[0]];
      for (const g of groups) {
        let runStart: number | null = null;
        for (let t = first; t <= last; t += SLOT_MS) {
          const busy = t === last
            || t + SLOT_MS <= Date.now()
            || bookings.some((b) => (b.data.status === 'confirmed' || b.data.status === 'pending') && b.data.fieldId === f.id && partsOverlap(b.data.parts, g) && overlaps(b.data.start, b.data.end, t, t + SLOT_MS))
            || closures.some((c) => c.data.fieldId === f.id && partsOverlap(c.data.parts?.length ? c.data.parts : all, g) && overlaps(c.data.start, c.data.end, t, t + SLOT_MS));
          if (!busy && runStart === null) runStart = t;
          if (busy && runStart !== null) {
            if (t - runStart >= 3600000) out.push({ field: f.data.name, label: partsLabel(f.data.parts, g), from: runStart, to: t });
            runStart = null;
          }
        }
      }
    }
    // Vis bare den største ledige delen per tidsrom (hel framfor halv).
    return out
      .filter((a, i) => !out.some((b, j) => j < i && b.field === a.field && b.from <= a.from && b.to >= a.to))
      .sort((a, b) => a.from - b.from)
      .slice(0, 8);
  }, [bookings, closures, shownFields, day, startHour, endHour, mode]);

  const fieldChip = (b: Booking): Chip => ({ main: b.teamId ? teamName(b) : b.title, sub: partOf(b) });
  const teamChip = (b: Booking): Chip => ({ main: b.kind === 'match' ? b.title : placeOf(b), sub: b.kind === 'match' ? placeOf(b) : b.title !== teamName(b) ? b.title : undefined });
  const monthChip = (b: Booking): Chip => by === 'lag'
    ? { main: teamFilter ? (b.kind === 'match' ? b.title : placeOf(b)) : teamName(b) }
    : { main: `${b.teamId ? teamName(b) : b.title} · ${fieldById.get(b.fieldId)?.name ?? ''}` };

  let body: React.ReactNode;
  if (bookings === null) body = <div className="card" style={{ alignItems: 'center' }}><Spinner /></div>;
  else if (activeFields.length === 0) body = <div className="card">Ingen baner er satt opp ennå. {member?.role === 'admin' && <Link to={`/c/${clubId}/admin?fane=baner`}>Legg til baner</Link>}</div>;
  else if (mode === 'maned') body = (
    <MonthGrid month={day} days={days} bookings={inView} chipOf={monthChip} selectedId={selected} onSelect={setSelected} onDay={openDay} dugnads={dugnads ?? []} onDugnad={setSelected} />
  );
  else if (mode === 'dag' && by === 'bane') body = (
    <DayCalendar
      day={day}
      fields={shownFields}
      bookings={shown}
      closures={closures}
      startHour={startHour}
      endHour={endHour}
      selectedId={selected}
      myTeamIds={member?.teamIds ?? []}
      onSelect={setSelected}
      draggable={!!member}
      onEmpty={member ? (fieldId, parts, start) => {
        if (start + SLOT_MS <= Date.now()) { toast('Den tiden har allerede vært.'); return; }
        navigate(`/c/${clubId}/book?day=${day}&field=${fieldId}&parts=${parts.join(',')}&from=${osloTime(start)}&to=${osloTime(start + 90 * 60000)}`);
      } : undefined}
    />
  );
  else if (by === 'bane') body = (
    <WeekMatrix days={days} rows={fieldRows} bookings={inView} closures={closures} rowOf={(b) => b.fieldId} chipOf={fieldChip}
      selectedId={selected} onSelect={setSelected} onDay={openDay} emptyText="Ingen baner å vise." hours={[startHour, endHour]} dugnads={dugnads ?? []} onDugnad={setSelected} draggable={!!member} />
  );
  else body = (
    <WeekMatrix days={days} rows={teamRows} bookings={shown} rowOf={(b) => b.teamId || NO_TEAM} chipOf={teamChip}
      selectedId={selected} onSelect={setSelected} onDay={openDay} hours={teamFilter ? [startHour, endHour] : undefined} dugnads={dugnads ?? []} onDugnad={setSelected} draggable={!!member}
      emptyText={mode === 'dag' ? 'Ingen lag har trening eller kamp denne dagen.' : 'Ingen lag har trening eller kamp denne uken.'} />
  );

  const showAside = mode === 'dag' || !!sel || !!selDugnad;
  // I dagsvisning etter bane står dagens dugnader over kalenderen.
  const dayDugnads = mode === 'dag' && by === 'bane' ? (dugnads ?? []).filter((d) => d.data.day === day) : [];

  return (
    <ClubLayout>
      <PageIntro id="kalender">
        <p>Banekalenderen viser bookinger og kamper. Velg om du vil se én <strong>dag</strong>, en <strong>uke</strong> eller en <strong>måned</strong>, og om oversikten skal fordeles på <strong>baner</strong> eller på <strong>lag</strong>. Bytt periode med pilene eller datoen, og trykk på en dag i uke- eller månedsvisningen for å se den dagen i detalj.</p>
        <p>Fargene viser lagets fargegruppe (for eksempel aldersgruppe eller A-lag), og banene har en stripe i fargen til banegruppen. I uke etter bane, og etter lag når du har valgt ett lag, står øktene på riktig klokkeslett. Under «Baner» velger du favorittene, alle baner eller én bane av gangen. Velg et lag for å se bare det lagets tider. {member ? 'I dagsvisning etter bane kan du trykke på en ledig plass for å booke. Trykk på en booking for å se detaljer, frigi tiden eller finne ny tid. Er du innlogget, kan du dra dine egne økter med musa: midt på flytter økta, toppen eller bunnen endrer start eller slutt, og i ukevisningen kan du dra den til en annen dag. Bare denne gangen endres, også i en serie.' : 'Trykk på en booking for å se detaljer. Lagledere logger inn for å booke.'}</p>
      </PageIntro>
      <div className="cal-controls">
        <div className="segmented" role="group" aria-label="Periode">
          {MODES.map((m) => <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setPref(m.id, by)}>{m.label}</button>)}
        </div>
        <div className="segmented" role="group" aria-label="Fordel på">
          <button type="button" aria-pressed={by === 'bane'} onClick={() => setPref(mode, 'bane')}>Bane</button>
          <button type="button" aria-pressed={by === 'lag'} onClick={() => setPref(mode, 'lag')}>Lag</button>
        </div>
      </div>
      <div className="spread">
        <div className="row">
          <button className="icon-btn" aria-label={`Forrige ${STEP_LABEL[mode]}`} onClick={() => step(-1)}><Icon.left /></button>
          <h1 className="display cal-title">{title}{subtitle && <span className="cal-sub">{subtitle}</span>}</h1>
          <button className="icon-btn" aria-label={`Neste ${STEP_LABEL[mode]}`} onClick={() => step(1)}><Icon.right /></button>
          {!isCurrent && <button className="small" onClick={() => go(today)}>{mode === 'dag' ? 'I dag' : mode === 'uke' ? 'Denne uken' : 'Denne måneden'}</button>}
          <label className="sr-only" htmlFor="dag">Velg dato</label>
          <input id="dag" type="date" value={day} onChange={(e) => e.target.value && go(e.target.value)} style={{ width: 'auto' }} />
        </div>
        <div className="row">
          <label className="row small muted" style={{ gap: 8 }}>
            Lag
            <select value={teamFilter} onChange={(e) => update((p) => { if (e.target.value) p.set('lag', e.target.value); else p.delete('lag'); })} style={{ width: 'auto' }}>
              <option value="">Alle lag</option>
              <TeamOptions teams={activeTeams} />
            </select>
          </label>
          {by === 'bane' && (
            <label className="row small muted" style={{ gap: 8 }}>
              Baner
              <select aria-label="Hvilke baner som vises" value={view} onChange={(e) => setView(e.target.value)} style={{ width: "auto" }}>
                {hasFav && <option value="fav">★ Favoritter ({favCount})</option>}
                <option value="all">Alle baner ({activeFields.length})</option>
                {fieldGroups.map((g) => (
                  <optgroup key={g.group || '-'} label={g.group || 'Andre'}>
                    {g.fields.map((f) => <option key={f.id} value={f.id}>{f.data.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
          {member && (
            <Link className="btn primary" to={`/c/${clubId}/book?day=${day}`}><Icon.plus />Ny booking</Link>
          )}
        </div>
      </div>

      <div className="legend">
        {legendTeams.length > 0
          ? legendTeams.map(([g, c]) => <span key={g}><i className="swatch" style={{ background: c.bg, boxShadow: `inset 3px 0 0 ${c.line}` }} />{g}</span>)
          : <span><i className="swatch" style={{ background: 'var(--training)' }} />Trening</span>}
        <span><i className="swatch" style={{ background: 'var(--ink)' }} />Kamp (fra fotball.no)</span>
        <span><i className="swatch" style={{ background: '#fff', boxShadow: 'inset 0 0 0 2px #b5651d' }} />Venter på godkjenning</span>
        <span><i className="swatch" style={{ background: 'repeating-linear-gradient(45deg,#e2e4df 0 4px,#cdd0c9 4px 8px)' }} />Stengt</span>
        {member && mode === 'dag' && by === 'bane' && day >= today && <span className="muted">Trykk på en ledig plass for å booke.</span>}
      </div>
      {by === 'bane' && legendFields.length > 1 && (
        <div className="legend">
          <span className="muted">Baner:</span>
          {legendFields.map(([g, c]) => <span key={g}><i className="swatch" style={{ background: c.line }} />{g}</span>)}
        </div>
      )}

      <div className={`cal-layout${showAside ? '' : ' wide'}`}>
        <div className="cal-main">
          {dayDugnads.length > 0 && (
            <div className="dugnad-strip" role="group" aria-label="Dugnader denne dagen">
              <span className="small muted">Dugnad:</span>
              {dayDugnads.map((d) => <DugnadChip key={d.id} d={d} selected={selected === d.id} onSelect={setSelected} />)}
            </div>
          )}
          {body}
          {view !== 'all' && hiddenCount > 0 && (
            <p className="hidden-hint">
              {hiddenCount === 1 ? '1 booking' : `${hiddenCount} bookinger`} på andre baner {mode === 'dag' ? 'denne dagen' : mode === 'uke' ? 'denne uken' : 'i perioden'}.{' '}
              <button type="button" onClick={() => setView('all')}>Vis alle baner</button>
            </p>
          )}
        </div>
        <aside>
          {sel ? (
            <BookingPanel key={sel.id} id={sel.id} booking={sel.data} onClose={() => setSelected(null)} />
          ) : selDugnad ? (
            <div className="card">
              <div className="spread">
                <h2>Dugnad</h2>
                <button className="small ghost" onClick={() => setSelected(null)}>Lukk</button>
              </div>
              <DugnadView key={selDugnad.id} d={selDugnad.data} id={selDugnad.id} teamId={dugTeam} showTeams={!dugTeam} signup
                signups={canSeeNames ? (dugSignups ?? []).filter((x) => x.data.dugnadId === selDugnad.id) : undefined} />
            </div>
          ) : mode === 'dag' ? (
            <div className="card">
              <h2>Ledige tider</h2>
              {day < today ? <p className="muted small" style={{ margin: 0 }}>Dagen har passert.</p> : free.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen ledige tider på minst én time.</p> : (
                <ul className="list">
                  {free.map((f, i) => (
                    <li key={i} className="spread" style={{ fontSize: 14 }}>
                      <span>{f.field} · {f.label.toLowerCase()}</span>
                      <strong>{osloTime(f.from)}–{osloTime(f.to)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          {mode === 'dag' && (
            <div className="card">
              <h2>Kalender på mobilen</h2>
              <p className="small muted" style={{ margin: 0 }}>Abonner på et lag eller en bane i Google-, Outlook- eller iPhone-kalenderen.</p>
              <CalendarLinks />
            </div>
          )}
        </aside>
      </div>
    </ClubLayout>
  );
}

function asMode(v: string | null): Mode | null {
  return v === 'dag' || v === 'uke' || v === 'maned' ? v : null;
}

function readPref(key: string): { mode?: Mode; by?: By } {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}');
    return { mode: asMode(v.mode) ?? undefined, by: v.by === 'lag' ? 'lag' : v.by === 'bane' ? 'bane' : undefined };
  } catch { return {}; }
}

function readView(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function atHour(day: string, hour: number) {
  return hour >= 24 ? atLocal(addDays(day, 1), '00:00') : atLocal(day, `${String(hour).padStart(2, '0')}:00`);
}

export function CalendarLinks() {
  const { clubId, teams, fields, myTeams } = useClub();
  const toast = useToast();
  const [sel, setSel] = useState(myTeams[0] ? `team/${myTeams[0].id}` : 'all');
  const url = `${location.origin}/ical/${clubId}/${sel === 'all' ? 'all' : sel}.ics`;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Velg kalender">
        <option value="all">Hele klubben</option>
        {groupTeams(teams.filter((t) => t.data.active)).map((g) => (
          <optgroup key={g.group || '-'} label={g.group ? `Lag – ${g.group}` : 'Lag'}>
            {g.teams.map((t) => <option key={t.id} value={`team/${t.id}`}>{t.data.name}</option>)}
          </optgroup>
        ))}
        <optgroup label="Baner">
          {fields.filter((f) => f.data.active).map((f) => <option key={f.id} value={`field/${f.id}`}>{f.data.name}</option>)}
        </optgroup>
      </select>
      <div className="row">
        <button className="small" onClick={async () => { await navigator.clipboard.writeText(url); toast('Kalenderlenken er kopiert'); }}>Kopier lenke</button>
        <a className="btn small" href={url.replace(/^https?:/, 'webcal:')}>Åpne i kalender</a>
      </div>
    </div>
  );
}
