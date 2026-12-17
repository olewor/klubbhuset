// Admin → Banebruk: treninger per lag på utvalgte baner, fordelt på perioder (f.eks. høst og vinter).
// Grunnlag for å fakturere eksterne lag. Hentes én gang (ikke live) for å holde lesingene nede.
import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { useClub } from '../club';
import { useRun } from '../useRun';
import { db, errorText } from '../firebase';
import { Spinner } from '../components/ui';
import type { Booking, UsageReportSettings } from '@shared/model';
import { usageByTeam, usageRange, formatHours, type UsageCell } from '@shared/usage';
import { formatDayShort, osloDay, WEEKDAY_SHORT } from '@shared/time';
import { occupancy, usageSummaryInput } from '@shared/aiTools';
import { api } from '../api';

function defaultSettings(fieldIds: string[]): UsageReportSettings {
  const y = osloDay(Date.now()).slice(0, 4);
  return { fieldIds, periods: [{ label: y, from: `${y}-01-01`, to: `${y}-12-31` }] };
}

export function UsageReport() {
  const { clubId, club, fields, teams, teamById } = useClub();
  const saved = club?.usageReport;
  const settings = useMemo(
    () => saved ?? defaultSettings(fields.filter((f) => f.data.externalBooking).map((f) => f.id)),
    [saved, fields],
  );
  const hasExternal = teams.some((t) => t.data.external);
  const [onlyExternal, setOnlyExternal] = useState(hasExternal);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(settings);

  useEffect(() => {
    const range = usageRange(settings);
    const ids = settings.fieldIds.slice(0, 30);
    if (!range || !ids.length) { setBookings([]); return; }
    let live = true;
    setBookings(null);
    setError('');
    getDocs(query(collection(db, 'clubs', clubId, 'bookings'), where('fieldId', 'in', ids), where('start', '>=', range.start), where('start', '<', range.end)))
      .then((s) => { if (live) setBookings(s.docs.map((d) => d.data() as Booking)); })
      .catch((e) => { if (live) { setError(errorText(e)); setBookings([]); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubId, key]);

  const order = new Map(teams.map((t, i) => [t.id, i]));
  const partsOf = (id: string) => fields.find((f) => f.id === id)?.data.parts;
  const rows = useMemo(() => usageByTeam(bookings ?? [], settings, partsOf)
    .filter((r) => !onlyExternal || teamById.get(r.teamId)?.external)
    .sort((a, b) => (order.get(a.teamId) ?? 999) - (order.get(b.teamId) ?? 999)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [bookings, key, onlyExternal, teams]);
  const sum = (pick: (r: (typeof rows)[number]) => UsageCell) => rows.reduce((a, r) => { const c = pick(r); return { sessions: a.sessions + c.sessions, hours: a.hours + c.hours, fieldHours: a.fieldHours + c.fieldHours }; }, { sessions: 0, hours: 0, fieldHours: 0 });
  const fieldNames = settings.fieldIds.map((id) => fields.find((f) => f.id === id)?.data.name).filter(Boolean).join(', ');
  const today = osloDay(Date.now());
  const future = settings.periods.some((p) => p.to >= today);

  const download = () => {
    const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const head = ['Lag', 'Klubb', ...settings.periods.flatMap((p) => [`${p.label}: økter`, `${p.label}: timer`, `${p.label}: banetimer`]), 'Totalt: økter', 'Totalt: timer', 'Totalt: banetimer'];
    const cell = (c: UsageCell) => [String(c.sessions), formatHours(c.hours), formatHours(c.fieldHours)];
    const lines = [head.join(';')];
    for (const r of rows) {
      const t = teamById.get(r.teamId);
      lines.push([t?.name ?? 'Ukjent lag', t?.org ?? '', ...r.periods.flatMap(cell), ...cell(r.total)].map(esc).join(';'));
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `banebruk-${settings.periods[0]?.from ?? ''}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="cal-layout">
      <div className="cal-main card stack" style={{ gap: 12 }}>
        <div className="spread">
          <h2>Treninger per lag</h2>
          {hasExternal && (
            <label className="check small" style={{ margin: 0 }}>
              <input type="checkbox" checked={onlyExternal} onChange={(e) => setOnlyExternal(e.target.checked)} />
              Bare eksterne lag
            </label>
          )}
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {fieldNames ? <>På {fieldNames}. </> : null}
          Bekreftede treninger og arrangementer med lag. Kamper og frigitte tider telles ikke.
          Banetimer er timer omregnet til hel bane, så halv bane i to timer er én banetime.
          {future ? ' Perioden er ikke over, så kommende bookinger er med som planlagt.' : ''}
        </p>
        {error && <div className="alert err" role="alert">{error}</div>}
        {!settings.fieldIds.length ? <p className="small muted" style={{ margin: 0 }}>Velg hvilke baner som skal telles.</p>
          : bookings === null ? <Spinner /> : rows.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen treninger i perioden.</p> : (
            <>
              <div className="table-wrap">
                <table className="report">
                  <thead>
                    <tr>
                      <th scope="col" rowSpan={2}>Lag</th>
                      {settings.periods.map((p) => <th key={p.label + p.from} scope="colgroup" colSpan={2}>{p.label}<div className="small muted" style={{ fontWeight: 400 }}>{formatDayShort(p.from)} – {formatDayShort(p.to)}</div></th>)}
                      <th scope="colgroup" colSpan={2}>Totalt</th>
                    </tr>
                    <tr>
                      {[...settings.periods, null].map((p, i) => [
                        <th key={`s${i}`} scope="col" className="small">Økter</th>,
                        <th key={`h${i}`} scope="col" className="small">Banetimer</th>,
                      ])}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const t = teamById.get(r.teamId);
                      return (
                        <tr key={r.teamId}>
                          <th scope="row">{t?.name ?? 'Ukjent lag'}{t?.org && <div className="small muted" style={{ fontWeight: 400 }}>{t.org}</div>}</th>
                          {[...r.periods, r.total].map((c, i) => [
                            <td key={`s${i}`}>{c.sessions}</td>,
                            <td key={`h${i}`} title={`${formatHours(c.hours)} timer på banen`}>{formatHours(c.fieldHours)}</td>,
                          ])}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Totalt</th>
                      {[...settings.periods.map((_, i) => sum((r) => r.periods[i])), sum((r) => r.total)].map((c, i) => [
                        <td key={`s${i}`}>{c.sessions}</td>,
                        <td key={`h${i}`}>{formatHours(c.fieldHours)}</td>,
                      ])}
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div className="row">
                <button className="small" onClick={download}>Last ned (CSV)</button>
                <span className="small muted">Med timer, banetimer og klubb for hvert lag.</span>
              </div>
            </>
          )}
        {bookings && settings.fieldIds.length > 0 && (
          <Occupancy bookings={bookings} settings={settings} teamRows={rows.map((r) => ({ name: teamById.get(r.teamId)?.name ?? 'Ukjent lag', sessions: r.total.sessions, fieldHours: r.total.fieldHours }))} />
        )}
      </div>
      <aside>
        <UsageSettings key={key} initial={settings} />
      </aside>
    </div>
  );
}

function UsageSettings({ initial }: { initial: UsageReportSettings }) {
  const { clubId, fields } = useClub();
  const { busy, run } = useRun();
  const [s, setS] = useState(initial);
  const valid = s.periods.length > 0 && s.periods.every((p) => p.label.trim() && p.from && p.to && p.from <= p.to);
  const save = () => run(() => updateDoc(doc(db, 'clubs', clubId), {
    usageReport: { fieldIds: s.fieldIds, periods: s.periods.map((p) => ({ label: p.label.trim(), from: p.from, to: p.to })) },
  }), 'Oppsettet er lagret');
  const setP = (i: number, patch: Partial<UsageReportSettings['periods'][number]>) => setS({ ...s, periods: s.periods.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Oppsett</h2>
      <fieldset className="fieldset">
        <legend>Baner som telles</legend>
        {fields.filter((f) => (f.data.active && !f.data.resource) || s.fieldIds.includes(f.id)).map((f) => (
          <label key={f.id} className="check" style={{ margin: 0 }}>
            <input type="checkbox" checked={s.fieldIds.includes(f.id)} onChange={(e) => setS({ ...s, fieldIds: e.target.checked ? [...s.fieldIds, f.id] : s.fieldIds.filter((x) => x !== f.id) })} />
            {f.data.name}
          </label>
        ))}
      </fieldset>
      <fieldset className="fieldset stack" style={{ gap: 8 }}>
        <legend>Perioder</legend>
        {s.periods.map((p, i) => (
          <div key={i} className="stack" style={{ gap: 4 }}>
            <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              <input aria-label="Navn på perioden" style={{ flex: 1, minWidth: 0, width: 'auto' }} value={p.label} maxLength={40} onChange={(e) => setP(i, { label: e.target.value })} placeholder="Høst" />
              <button type="button" className="small danger" aria-label={`Fjern ${p.label || 'perioden'}`} onClick={() => setS({ ...s, periods: s.periods.filter((_, j) => j !== i) })}>✕</button>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <label className="field small">Fra og med<input type="date" value={p.from} onChange={(e) => setP(i, { from: e.target.value })} /></label>
              <label className="field small">Til og med<input type="date" value={p.to} min={p.from} onChange={(e) => setP(i, { to: e.target.value })} /></label>
            </div>
          </div>
        ))}
        {s.periods.length < 12 && (
          <button type="button" className="small" style={{ alignSelf: 'flex-start' }} onClick={() => {
            const last = s.periods.at(-1);
            setS({ ...s, periods: [...s.periods, { label: '', from: last?.to ?? osloDay(Date.now()), to: last?.to ?? osloDay(Date.now()) }] });
          }}>+ Legg til periode</button>
        )}
      </fieldset>
      <button className="small primary" disabled={busy || !valid || !s.fieldIds.length} onClick={save}>Lagre oppsett</button>
    </div>
  );
}

/** Belegg per bane og ukedag i åpningstiden, og en kort oppsummering fra klubbens AI. */
function Occupancy({ bookings, settings, teamRows }: { bookings: Booking[]; settings: UsageReportSettings; teamRows: { name: string; sessions: number; fieldHours: number }[] }) {
  const { clubId, club, fields } = useClub();
  const { busy, run } = useRun();
  const [ai, setAi] = useState<{ summary: string; points: string[] } | null>(null);
  const startHour = club?.dayStartHour ?? 15;
  const endHour = club?.dayEndHour ?? 22;
  const from = settings.periods.map((p) => p.from).sort()[0];
  const to = settings.periods.map((p) => p.to).sort().at(-1)!;
  const occ = useMemo(() => occupancy({
    bookings,
    fields: settings.fieldIds.map((id) => fields.find((f) => f.id === id)).filter((f) => !!f).map((f) => ({ id: f.id, name: f.data.name, parts: f.data.parts })),
    from, to, startHour, endHour,
  }), [bookings, settings, fields, from, to, startHour, endHour]);
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const heat = (x: number) => ({ background: `color-mix(in srgb, var(--accent, #2b6e1f) ${Math.round(x * 70)}%, transparent)` });
  const summarize = () => run(async () => {
    setAi(await api.aiUsageSummary({ clubId, data: usageSummaryInput(occ, teamRows, startHour, endHour, from, to) }));
  });

  return (
    <section className="stack" style={{ gap: 10, marginTop: 8 }}>
      <h2>Belegg</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Hvor stor del av banene som er booket kl. {startHour}–{endHour} ({formatDayShort(from)} – {formatDayShort(to)}). Trening, kamp og arrangement telles, regnet i banedeler.
      </p>
      <div className="table-wrap">
        <table className="report">
          <thead>
            <tr><th scope="col">Bane</th><th scope="col">Totalt</th>{WEEKDAY_SHORT.map((d) => <th key={d} scope="col">{d}</th>)}</tr>
          </thead>
          <tbody>
            {occ.map((o) => (
              <tr key={o.fieldId}>
                <th scope="row">{o.name}</th>
                <td><strong>{pct(o.share)}</strong></td>
                {o.byWeekday.map((v, i) => <td key={i} style={heat(v)}>{pct(v)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="small" disabled={busy || occ.length === 0} onClick={summarize}>{busy ? 'AI tenker …' : 'Oppsummer med AI'}</button>
        <span className="small muted">Sender bare banenavn, lagnavn og tallene over til klubbens AI (Admin → Innstillinger).</span>
      </div>
      {ai && (
        <div className="alert stack" style={{ gap: 6 }} role="status">
          <p style={{ margin: 0 }}>{ai.summary}</p>
          {ai.points.length > 0 && <ul style={{ margin: 0, paddingLeft: 20 }}>{ai.points.map((p) => <li key={p}>{p}</li>)}</ul>}
          <span className="small muted">Laget av AI ut fra tallene over. Sjekk før du handler på det.</span>
        </div>
      )}
    </section>
  );
}
