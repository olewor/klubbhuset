import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router';
import { useClub } from '../club';
import { useDayBookings, useDayClosures } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { DayCalendar } from '../components/DayCalendar';
import { BookingPanel } from '../components/BookingPanel';
import { Icon, Spinner, useToast } from '../components/ui';
import { PageIntro } from '../components/PageIntro';
import { TeamOptions, groupTeams } from '../components/TeamOptions';
import { addDays, atLocal, formatDayLong, osloDay, osloTime } from '@shared/time';
import { partsLabel, overlaps, partsOverlap, displayOrder, SLOT_MS } from '@shared/slots';

export function CalendarPage() {
  const { clubId, club, fields, member, teams } = useClub();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const today = osloDay(Date.now());
  const day = params.get('dag') ?? today;
  const teamFilter = params.get('lag') ?? '';
  const [selected, setSelected] = useState<string | null>(null);
  const bookings = useDayBookings(clubId, day);
  const closures = useDayClosures(clubId, day);
  const activeFields = fields.filter((f) => f.data.active);
  const favCount = activeFields.filter((f) => f.data.favorite).length;
  const canFilter = favCount > 0 && favCount < activeFields.length;
  const viewKey = `klubbhuset.fieldView.${clubId}`;
  const view: 'fav' | 'all' = !canFilter ? 'all'
    : params.get('baner') === 'alle' ? 'all' : params.get('baner') === 'favoritter' ? 'fav'
    : readView(viewKey);
  const setView = (v: 'fav' | 'all') => {
    const p = new URLSearchParams(params);
    p.set('baner', v === 'all' ? 'alle' : 'favoritter');
    setParams(p, { replace: true });
    try { localStorage.setItem(viewKey, v); } catch { /* bare en bekvemmelighet */ }
  };
  const startHour = club?.dayStartHour ?? 15;
  const endHour = club?.dayEndHour ?? 22;

  const shown = useMemo(
    () => (bookings ?? []).filter((b) => !teamFilter || b.data.teamId === teamFilter),
    [bookings, teamFilter],
  );
  // Favorittvisning: favorittbanene, pluss andre baner der det valgte laget har noe.
  const shownFields = useMemo(() => view === 'all' ? activeFields : activeFields.filter((f) =>
    f.data.favorite || (teamFilter && shown.some((b) => b.data.fieldId === f.id))), [view, activeFields, teamFilter, shown]);
  const hiddenCount = useMemo(() => {
    const ids = new Set(shownFields.map((f) => f.id));
    return shown.filter((b) => !ids.has(b.data.fieldId) && b.data.status !== 'cancelled' && b.data.status !== 'rejected').length;
  }, [shown, shownFields]);
  const sel = bookings?.find((b) => b.id === selected) ?? null;

  const setDay = (d: string) => {
    const p = new URLSearchParams(params);
    if (d === today) p.delete('dag'); else p.set('dag', d);
    setParams(p, { replace: true });
    setSelected(null);
  };

  // Ledige tider: sammenhengende tidsrom på minst én time der hel- eller halvbane er ledig.
  const free = useMemo(() => {
    if (!bookings) return [];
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
  }, [bookings, closures, shownFields, day, startHour, endHour]);

  return (
    <ClubLayout>
      <PageIntro id="kalender">
        <p>Banekalenderen viser alle bookinger og kamper for én dag, fordelt på baner og banedeler. Bytt dag med pilene eller datoen. Med «Favoritter» ser du bare de mest brukte banene, og med «Alle baner» ser du alle.</p>
        <p>{member ? 'Trykk på en ledig plass for å booke, eller på en booking for å se detaljer, frigi tiden eller finne ny tid.' : 'Trykk på en booking for å se detaljer. Lagledere logger inn for å booke.'}</p>
      </PageIntro>
      <div className="spread">
        <div className="row">
          <button className="icon-btn" aria-label="Forrige dag" onClick={() => setDay(addDays(day, -1))}><Icon.left /></button>
          <h1 className="display" style={{ fontSize: 32, minWidth: 0 }}>{formatDayLong(day)}</h1>
          <button className="icon-btn" aria-label="Neste dag" onClick={() => setDay(addDays(day, 1))}><Icon.right /></button>
          {day !== today && <button className="small" onClick={() => setDay(today)}>I dag</button>}
          <label className="sr-only" htmlFor="dag">Velg dato</label>
          <input id="dag" type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ width: 'auto' }} />
        </div>
        <div className="row">
          <label className="row small muted" style={{ gap: 8 }}>
            Lag
            <select value={teamFilter} onChange={(e) => { const p = new URLSearchParams(params); if (e.target.value) p.set('lag', e.target.value); else p.delete('lag'); setParams(p, { replace: true }); }} style={{ width: 'auto' }}>
              <option value="">Alle lag</option>
              <TeamOptions teams={teams.filter((t) => t.data.active)} />
            </select>
          </label>
          {canFilter && (
            <div className="segmented" role="group" aria-label="Hvilke baner som vises" style={{ width: 'auto' }}>
              <button type="button" aria-pressed={view === 'fav'} onClick={() => setView('fav')}>★ Favoritter</button>
              <button type="button" aria-pressed={view === 'all'} onClick={() => setView('all')}>Alle baner ({activeFields.length})</button>
            </div>
          )}
          {member && (
            <Link className="btn primary" to={`/c/${clubId}/book?day=${day}`}><Icon.plus />Ny booking</Link>
          )}
        </div>
      </div>

      <div className="legend">
        <span><i className="swatch" style={{ background: 'var(--training)' }} />Trening</span>
        <span><i className="swatch" style={{ background: 'var(--ink)' }} />Kamp (fra fotball.no)</span>
        <span><i className="swatch" style={{ background: '#fff', boxShadow: 'inset 0 0 0 2px #b5651d' }} />Venter på godkjenning</span>
        <span><i className="swatch" style={{ background: 'repeating-linear-gradient(45deg,#e2e4df 0 4px,#cdd0c9 4px 8px)' }} />Stengt</span>
        {member && <span className="muted">Trykk på en ledig plass for å booke.</span>}
      </div>

      <div className="cal-layout">
        <div className="cal-main">
          {bookings === null ? (
            <div className="card" style={{ alignItems: 'center' }}><Spinner /></div>
          ) : activeFields.length === 0 ? (
            <div className="card">Ingen baner er satt opp ennå. {member?.role === 'admin' && <Link to={`/c/${clubId}/admin?fane=baner`}>Legg til baner</Link>}</div>
          ) : (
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
              onEmpty={member ? (fieldId, parts, start) => {
                if (start + SLOT_MS <= Date.now()) { toast('Den tiden har allerede vært.'); return; }
                navigate(`/c/${clubId}/book?day=${day}&field=${fieldId}&parts=${parts.join(',')}&from=${osloTime(start)}&to=${osloTime(start + 90 * 60000)}`);
              } : undefined}
            />
          )}
          {view === 'fav' && hiddenCount > 0 && (
            <p className="hidden-hint">
              {hiddenCount === 1 ? '1 booking' : `${hiddenCount} bookinger`} på andre baner denne dagen.{' '}
              <button type="button" onClick={() => setView('all')}>Vis alle baner</button>
            </p>
          )}
        </div>
        <aside>
          {sel ? (
            <BookingPanel key={sel.id} id={sel.id} booking={sel.data} onClose={() => setSelected(null)} />
          ) : (
            <div className="card">
              <h2>Ledige tider</h2>
              {free.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen ledige tider på minst én time.</p> : (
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
          )}
          <div className="card">
            <h2>Kalender på mobilen</h2>
            <p className="small muted" style={{ margin: 0 }}>Abonner på et lag eller en bane i Google-, Outlook- eller iPhone-kalenderen.</p>
            <CalendarLinks />
          </div>
        </aside>
      </div>
    </ClubLayout>
  );
}

function readView(key: string): 'fav' | 'all' {
  try { return localStorage.getItem(key) === 'all' ? 'all' : 'fav'; } catch { return 'fav'; }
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
