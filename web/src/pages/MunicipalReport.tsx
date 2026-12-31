// Admin → Rapport: tall til kommunen og søknader om anleggsmidler, hentet fra det som ligger i Lagtid.
// Hentes bare når man trykker «Lag rapport», så det ikke blir unødvendige lesinger.
import { useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { useClub } from '../club';
import { db, errorText } from '../firebase';
import type { Booking, Player } from '@shared/model';
import { AGE_GROUPS, activityReport, playerStats, round1, type ActivityReport, type PlayerStats } from '@shared/report';
import { addDays, dayStart, formatDayShort, osloDay } from '@shared/time';
import { formatHours } from '@shared/usage';

export function MunicipalReport() {
  const { clubId, club, fields, teams, teamById } = useClub();
  const thisYear = Number(osloDay(Date.now()).slice(0, 4));
  const [from, setFrom] = useState(`${thisYear - 1}-01-01`);
  const [to, setTo] = useState(`${thisYear - 1}-12-31`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [res, setRes] = useState<{ act: ActivityReport; players: PlayerStats; from: string; to: string } | null>(null);

  const ownTeams = teams.filter((t) => t.data.active && !t.data.external);
  const external = new Set(teams.filter((t) => t.data.external).map((t) => t.id));
  const reportFields = fields.filter((f) => !f.data.resource && (f.data.active || res));
  const groups = new Map<string, number>();
  for (const t of ownTeams) { const g = t.data.group?.trim() || 'Uten gruppe'; groups.set(g, (groups.get(g) ?? 0) + 1); }
  const genders = { gutt: ownTeams.filter((t) => t.data.gender === 'gutt').length, jente: ownTeams.filter((t) => t.data.gender === 'jente').length };

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const [b, p] = await Promise.all([
        getDocs(query(collection(db, 'clubs', clubId, 'bookings'), where('start', '>=', dayStart(from)), where('start', '<', dayStart(addDays(to, 1))))),
        getDocs(collection(db, 'clubs', clubId, 'players')),
      ]);
      const act = activityReport(b.docs.map((d) => d.data() as Booking), reportFields.map((f) => ({ id: f.id, name: f.data.name, parts: f.data.parts })), external, from, to);
      setRes({ act, players: playerStats(p.docs.map((d) => d.data() as Player), Number(to.slice(0, 4))), from, to });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const csv = () => {
    if (!res) return;
    const { act, players } = res;
    const esc = (v: string | number) => { const s = String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const n = (x: number) => formatHours(x);
    const lines: (string | number)[][] = [
      [`${club?.name ?? ''}: rapport ${res.from} til ${res.to}`],
      [],
      ['Lag og spillere'],
      ['Aktive lag', ownTeams.length], ['Lag med aktivitet i perioden', act.activeTeams], ['Spillere i spillerlistene', players.total],
      ...[...groups].map(([g, c]) => [`Lag: ${g}`, c]),
      ...AGE_GROUPS.map((g) => [`Spillere ${g} år`, players.byAge[g]]), ['Spillere uten fødselsår', players.unknownAge],
      [],
      ['Bane', 'Treninger', 'Trening banetimer', 'Kamper', 'Kamp banetimer', 'Arrangementer', 'Arrangement banetimer', 'Eksterne lag banetimer'],
      ...act.byField.map((r) => [r.name, r.training.count, n(r.training.fieldHours), r.match.count, n(r.match.fieldHours), r.event.count, n(r.event.fieldHours), n(r.external.fieldHours)]),
      ['Totalt', act.total.training.count, n(act.total.training.fieldHours), act.total.match.count, n(act.total.match.fieldHours), act.total.event.count, n(act.total.event.fieldHours), n(act.total.external.fieldHours)],
      [],
      ['Lag', 'Spillere'],
      ...players.byTeam.map((t) => [teamById.get(t.teamId)?.name ?? 'Ukjent lag', t.count]),
    ];
    const blob = new Blob(['\ufeff' + lines.map((l) => l.map(esc).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rapport-${res.from}-${res.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const t = res?.act.total;
  const sumHours = t ? t.training.fieldHours + t.match.fieldHours + t.event.fieldHours : 0;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="card stack" style={{ gap: 10 }}>
        <h2>Periode</h2>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="small" onClick={() => { setFrom(`${thisYear - 1}-01-01`); setTo(`${thisYear - 1}-12-31`); }}>I fjor ({thisYear - 1})</button>
          <button className="small" onClick={() => { setFrom(`${thisYear}-01-01`); setTo(osloDay(Date.now())); }}>I år hittil</button>
          <label className="field small">Fra og med<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field small">Til og med<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <div className="row">
          <button className="primary" disabled={busy || !from || !to || to < from} onClick={make}>{busy ? 'Regner …' : 'Lag rapport'}</button>
          {res && <button onClick={csv}>Last ned (CSV)</button>}
          {res && <button onClick={() => window.print()}>Skriv ut</button>}
        </div>
        {error && <div className="alert err" role="alert">{error}</div>}
      </div>

      {res && t && (
        <div className="print-area on-screen stack" style={{ gap: 18 }}>
          <div className="card stack" style={{ gap: 10 }}>
            <h2>{club?.name}: {formatDayShort(res.from)} – {formatDayShort(res.to)}</h2>
            <div className="stats">
              <div className="stat"><span className="muted small">Aktive lag</span><strong>{ownTeams.length}</strong><span className="muted small">{res.act.activeTeams} med aktivitet i perioden</span></div>
              <div className="stat"><span className="muted small">Spillere</span><strong>{res.players.total}</strong><span className="muted small">fra spillerlistene</span></div>
              <div className="stat"><span className="muted small">Treninger</span><strong>{t.training.count}</strong><span className="muted small">{formatHours(t.training.fieldHours)} banetimer</span></div>
              <div className="stat"><span className="muted small">Kamper</span><strong>{t.match.count}</strong><span className="muted small">{formatHours(t.match.fieldHours)} banetimer</span></div>
              <div className="stat"><span className="muted small">Banetimer i alt</span><strong>{formatHours(round1(sumHours))}</strong><span className="muted small">egne lag{t.external.count ? `, + ${formatHours(t.external.fieldHours)} for eksterne` : ''}</span></div>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Bekreftede bookinger på baner (ikke utstyr). Banetimer er omregnet til hel bane: halv bane i to timer er én banetime.
              Kamper hentes fra fotball.no. Eksterne lag er telt for seg.
            </p>
          </div>

          <div className="grid-2">
            <div className="card">
              <h2>Lag</h2>
              <table className="report"><tbody>
                {[...groups].map(([g, c]) => <tr key={g}><th scope="row">{g}</th><td>{c}</td></tr>)}
                {(genders.gutt > 0 || genders.jente > 0) && <tr><th scope="row">Gutter / jenter</th><td>{genders.gutt} / {genders.jente}</td></tr>}
              </tbody></table>
            </div>
            <div className="card">
              <h2>Spillere etter alder</h2>
              <table className="report"><tbody>
                {AGE_GROUPS.map((g) => <tr key={g}><th scope="row">{g} år</th><td>{res.players.byAge[g]}</td></tr>)}
                {res.players.unknownAge > 0 && <tr><th scope="row">Uten fødselsår</th><td>{res.players.unknownAge}</td></tr>}
              </tbody></table>
              <p className="small muted" style={{ margin: 0 }}>Alder ved utgangen av {res.to.slice(0, 4)}. Tallene er så gode som spillerlistene.</p>
            </div>
          </div>

          <div className="card">
            <h2>Per bane</h2>
            <div className="table-wrap">
              <table className="report">
                <thead><tr><th scope="col">Bane</th><th scope="col">Treninger</th><th scope="col">Kamper</th><th scope="col">Arrangementer</th><th scope="col">Banetimer</th><th scope="col">Eksterne</th></tr></thead>
                <tbody>
                  {res.act.byField.map((r) => (
                    <tr key={r.fieldId}>
                      <th scope="row">{r.name}</th>
                      <td>{r.training.count}</td><td>{r.match.count}</td><td>{r.event.count}</td>
                      <td>{formatHours(r.training.fieldHours + r.match.fieldHours + r.event.fieldHours)}</td>
                      <td>{formatHours(r.external.fieldHours)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
