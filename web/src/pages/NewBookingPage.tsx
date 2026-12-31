import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageIntro } from '../components/PageIntro';
import { TeamOptions } from '../components/TeamOptions';
import { useClub } from '../club';
import { isLockedDay } from '@shared/allocation';
import { useDayBookings, useDayClosures } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { PartPicker } from '../components/PartPicker';
import { Icon, useToast } from '../components/ui';
import { api, OccurrenceResult } from '../api';
import { errorText } from '../firebase';
import { addDays, atLocal, formatDayShort, osloDay, parseDay, formatRange, dayStart } from '@shared/time';
import { normalizeParts, overlaps, partsLabelLower, partsOverlap, SLOT_MS } from '@shared/slots';
import { MAX_SERIES_OCCURRENCES, type PartCount } from '@shared/model';

function timeOptions() {
  const out: string[] = [];
  for (let h = 6; h <= 23; h++) for (let m = 0; m < 60; m += 15) out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  out.push('24:00');
  return out;
}
const TIMES = timeOptions();
/** Største antall ganger i en serie (samme grense som i createBooking). */
const MAX_SERIES = MAX_SERIES_OCCURRENCES;
const toMs = (day: string, hhmm: string) => (hhmm === '24:00' ? atLocal(addDays(day, 1), '00:00') : atLocal(day, hhmm));

export function NewBookingPage() {
  const { clubId, club, fields, myTeams, isAdmin, member, fieldById } = useClub();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const defaultTeam = member?.teamIds.find((id) => myTeams.some((t) => t.id === id)) ?? myTeams[0]?.id ?? '';
  const [teamId, setTeamId] = useState<string>(params.get('team') || defaultTeam);
  // Eksterne lag (andre klubber) kan bare søke om baner som er åpnet for ekstern booking,
  // og søknaden må alltid godkjennes av baneansvarlig.
  const external = !isAdmin && !!myTeams.find((t) => t.id === teamId)?.data.external;
  const pendingMode = !isAdmin && (external || club?.bookingMode === 'approval');
  const activeFields = fields.filter((f) => f.data.active && (!external || f.data.externalBooking));
  // Favorittene vises som knapper, resten i en liste. Uten favoritter: knapper hvis det er få baner.
  const favFields = activeFields.filter((f) => f.data.favorite);
  const quickFields = favFields.length ? favFields : activeFields.length <= 6 ? activeFields : [];
  const otherFields = activeFields.filter((f) => !quickFields.includes(f));

  const [title, setTitle] = useState('');
  const [day, setDay] = useState(params.get('day') || osloDay(Date.now()));
  const [from, setFrom] = useState(params.get('from') || '17:00');
  const [to, setTo] = useState(params.get('to') || '18:30');
  const [fieldId, setFieldId] = useState(params.get('field') || favFields[0]?.id || activeFields[0]?.id || '');
  const field = fieldById.get(fieldId);
  const [rawParts, setParts] = useState<number[]>(() => {
    const p = params.get('parts');
    return p ? p.split(',').map(Number).filter((n) => Number.isInteger(n)) : [];
  });
  const [repeat, setRepeat] = useState(false);
  const [until, setUntil] = useState(() => addDays(day, 7 * 8));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; results: OccurrenceResult[] } | null>(null);
  const replaceId = params.get('replace');
  // «flytt»: endre tid for én booking (også én gang i en serie). Resten av serien røres ikke.
  const moveId = params.get('flytt');
  /** Hele serien fra denne gangen og utover flyttes (moveSeries). */
  const wholeSeries = !!moveId && params.get('serie') === '1';
  const ignoreId = moveId ?? replaceId;

  useEffect(() => {
    const first = favFields[0] ?? activeFields[0];
    if ((!fieldId || !activeFields.some((f) => f.id === fieldId)) && first) setFieldId(first.id);
  }, [activeFields, favFields, fieldId]);
  useEffect(() => {
    if (!teamId && defaultTeam && !isAdmin) setTeamId(defaultTeam);
  }, [defaultTeam, teamId, isAdmin]);
  // Når banen byttes, behold valget bare hvis det fortsatt er gyldig. Regnes ut med en gang,
  // så en bane med færre deler aldri får et valg den ikke har (f.eks. kvart B nedre på en todelt bane).
  const parts = useMemo(() => validParts(field?.parts, rawParts), [field?.parts, rawParts]);

  const bookings = useDayBookings(clubId, day);
  const closures = useDayClosures(clubId, day);
  const start = toMs(day, from);
  const end = toMs(day, to);
  const timeError = end <= start ? 'Slutt må være etter start.' : end <= Date.now() ? 'Den tiden har allerede vært.' : null;

  const conflicts = useMemo(() => {
    if (!field || timeError) return [];
    const list: string[] = [];
    for (const b of bookings ?? []) {
      const d = b.data;
      if (b.id === ignoreId) continue;
      if (d.fieldId !== fieldId || (d.status !== 'confirmed' && d.status !== 'pending')) continue;
      if (overlaps(d.start, d.end, start, end) && partsOverlap(d.parts, parts)) {
        list.push(`${d.title} ${formatRange(d.start, d.end)} (${partsLabelLower(field.parts, d.parts)}${d.status === 'pending' ? ', venter' : ''})`);
      }
    }
    for (const c of closures) {
      const cp = c.data.parts?.length ? c.data.parts : [0, 1, 2, 3];
      if (c.data.fieldId === fieldId && overlaps(c.data.start, c.data.end, start, end) && partsOverlap(cp, parts)) list.push(`Stengt: ${c.data.reason}`);
    }
    return list;
  }, [bookings, closures, field, fieldId, parts, start, end, timeError, ignoreId]);

  const busyParts = useMemo(() => {
    if (!field || timeError) return [];
    const set = new Set<number>();
    for (const b of bookings ?? []) {
      const d = b.data;
      if (b.id === ignoreId || d.fieldId !== fieldId || (d.status !== 'confirmed' && d.status !== 'pending')) continue;
      if (overlaps(d.start, d.end, start, end)) d.parts.forEach((p) => set.add(p));
    }
    // Stengte baner vises også som opptatt på banekartet.
    for (const c of closures) {
      if (c.data.fieldId !== fieldId || !overlaps(c.data.start, c.data.end, start, end)) continue;
      (c.data.parts?.length ? c.data.parts : [0, 1, 2, 3].slice(0, field.parts)).forEach((p) => set.add(p));
    }
    return Array.from(set);
  }, [bookings, closures, field, fieldId, start, end, timeError, ignoreId]);

  // En serie kan ha høyst MAX_SERIES ganger. Sluttdato før neste uke, eller for langt fram, gir feilmelding.
  const rawWeeks = Math.floor((dayStart(until) - dayStart(day)) / (7 * 86400000) + 0.01);
  const repeatError = !repeat || moveId ? null
    : rawWeeks < 1 ? '«Til og med» må være minst én uke etter datoen.'
    : rawWeeks + 1 > MAX_SERIES ? `En serie kan ha høyst ${MAX_SERIES} ganger (til og med ${formatDayShort(addDays(day, 7 * (MAX_SERIES - 1)))} ${addDays(day, 7 * (MAX_SERIES - 1)).slice(0, 4)}). Velg en tidligere dato, og book en ny serie senere.`
    : null;
  const weeks = repeat && !repeatError ? rawWeeks : 0;
  const needsTitle = !teamId && !moveId;
  const canSubmit = !!field && parts.length > 0 && !timeError && !repeatError && conflicts.length === 0 && (!needsTitle || title.trim().length > 0) && !busy;

  async function submit() {
    if (!field) return;
    setBusy(true);
    try {
      if (moveId && wholeSeries) {
        const args = { clubId, bookingId: moveId, fieldId, parts, day, from, to };
        let res = await api.moveSeries(args);
        if (res.clashes.length) {
          const list = res.clashes.slice(0, 8).map((c) => `• ${formatDayShort(c.day)}: ${c.error}`).join('\n');
          const rest = res.total - res.clashes.length;
          if (!rest) { toast(`Ingen av gangene kunne flyttes. ${res.clashes[0].error}`); return; }
          if (!confirm(`${res.clashes.length === 1 ? 'Én gang' : `${res.clashes.length} ganger`} i serien er opptatt på den nye tiden:\n${list}${res.clashes.length > 8 ? `\n… og ${res.clashes.length - 8} til` : ''}\n\nFlytte de andre ${rest} gangene og beholde disse som før?`)) return;
          res = await api.moveSeries({ ...args, skipBusy: true });
        }
        setResult({ status: res.status ?? 'confirmed', results: res.results ?? [] });
        return;
      }
      if (moveId) {
        const res = await api.moveBooking({ clubId, bookingId: moveId, fieldId, parts, start, end });
        setResult({ status: res.status, results: [{ day, bookingId: moveId }] });
        return;
      }
      const res = await api.createBooking({
        clubId, fieldId, parts, start, end,
        teamId: teamId || null,
        title: needsTitle ? title.trim() : undefined,
        kind: teamId ? 'training' : 'event',
        note: note.trim() || undefined,
        repeatWeeks: weeks,
      });
      if (replaceId) {
        try { await api.cancelBooking({ clubId, bookingId: replaceId }); } catch { /* den gamle kan allerede være borte */ }
      }
      setResult(res);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!member) {
    return (
      <ClubLayout narrow>
        <div className="card">
          <h1 style={{ fontSize: 22 }}>Ny booking</h1>
          <p style={{ margin: 0 }}>Du må være registrert som lagleder for å booke. Ta kontakt med baneansvarlig i klubben.</p>
        </div>
      </ClubLayout>
    );
  }

  if (result) {
    const ok = result.results.filter((r) => r.bookingId);
    const failed = result.results.filter((r) => r.error);
    return (
      <ClubLayout narrow>
        <div className="card">
          <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--brand-tint)', display: 'grid', placeItems: 'center', color: 'var(--brand)' }}><Icon.check /></div>
          <h1 style={{ fontSize: 24 }}>{wholeSeries ? (result.status === 'pending' ? 'Endringen av serien er sendt til godkjenning' : 'Serien er flyttet') : moveId ? (result.status === 'pending' ? 'Endringen er sendt til godkjenning' : 'Tiden er endret') : result.status === 'pending' ? 'Forespørselen er sendt' : 'Banen er booket'}</h1>
          <p style={{ margin: 0 }}>
            {field?.name}, {partsLabelLower(field!.parts, parts)}, {formatDayShort(day)} kl. {from}–{to}
            {ok.length > 1 ? `, ${ok.length} ${wholeSeries ? 'ganger' : 'uker'}` : ''}.
            {result.status === 'pending' ? ' Du får beskjed når baneansvarlig har svart.' : ' Du får en påminnelse dagen før.'}
          </p>
          {failed.length > 0 && (
            <div className="alert warn">
              <Icon.warn />
              <div>
                <strong>{wholeSeries ? 'Disse gangene var opptatt og er som før:' : 'Disse ukene var opptatt og ble ikke booket:'}</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {failed.map((f) => <li key={f.day}>{formatDayShort(f.day)}: {f.error}</li>)}
                </ul>
              </div>
            </div>
          )}
          <div className="row">
            <button className="primary" onClick={() => navigate(`/c/${clubId}?dag=${day}`)}>Se i kalenderen</button>
            <button onClick={() => { setResult(null); setNote(''); }}>Book mer</button>
          </div>
        </div>
      </ClubLayout>
    );
  }

  return (
    <ClubLayout narrow>
      <div className="spread">
        <h1 className="display" style={{ fontSize: 32 }}>{wholeSeries ? 'Endre tid for serien' : moveId ? 'Endre tid' : replaceId ? 'Finn ny tid' : 'Ny booking'}</h1>
        <Link to={`/c/${clubId}?dag=${day}`}>Til kalenderen</Link>
      </div>
      <PageIntro id="ny-booking">
        <p>Her booker du bane for laget ditt, én gang eller hver uke. Velg lag, dato, tid, bane og banedel. Mens du velger, sjekker appen om tiden er ledig, så det kan ikke bli dobbeltbooking.</p>
        <p>{external ? 'Som eksternt lag søker du om tid på banene klubben leier ut. Søknaden må godkjennes av baneansvarlig, og du får varsel når den er behandlet. Tider dere ikke bruker likevel, frigir du under Min side.' : club?.bookingMode === 'approval' ? 'Bookingen blir sendt til baneansvarlig og er ikke bekreftet før den er godkjent. Du får varsel når det skjer.' : 'Bookingen blir bekreftet med en gang og vises i kalenderen for alle.'} De mest brukte banene står som knapper. Resten finner du i listen under.</p>
      </PageIntro>
      {wholeSeries && <div className="alert ok"><Icon.check />Denne gangen ({params.get('day') ? `${formatDayShort(params.get('day')!)} kl. ${params.get('from')}–${params.get('to')}` : ''}) og alle senere ganger i serien flyttes. Velger du en annen dag, flyttes alle gangene like mange dager. Er noen ganger opptatt på den nye tiden, får du se hvilke før noe endres.</div>}
      {moveId && !wholeSeries && <div className="alert ok"><Icon.check />Bare denne gangen endres. {params.get('day') ? `Bookingen ${formatDayShort(params.get('day')!)} kl. ${params.get('from')}–${params.get('to')} flyttes til tiden du velger. ` : ''}Resten av serien er som før.</div>}
      {!isAdmin && club?.bookingLock?.from && (!club.bookingLock.to || club.bookingLock.to >= osloDay(Date.now())) && (
        <div className={`alert ${isLockedDay(club.bookingLock, day) ? 'warn' : 'ok'}`} role="status">
          <Icon.warn />
          <span>
            Booking for lagledere er stengt {club.bookingLock.to ? `fra ${formatDayShort(club.bookingLock.from)} til ${formatDayShort(club.bookingLock.to)}` : `fra ${formatDayShort(club.bookingLock.from)}`} mens klubben fordeler faste treningstider.
            {' '}{club.bookingLock.note} <Link to={`/c/${clubId}/mine`}>Send ønsker fra Min side.</Link>
            {isLockedDay(club.bookingLock, day) && <strong> Datoen du har valgt, er i denne perioden.</strong>}
          </span>
        </div>
      )}
      {replaceId && <div className="alert warn"><Icon.warn />Den gamle bookingen frigis automatisk når du har booket ny tid.</div>}
      <div className="card">
        <div className="grid-2">
          <label className="field">
            Lag
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={!!moveId}>
              <TeamOptions teams={myTeams} />
              {isAdmin && <option value="">Annet (arrangement, utleie)</option>}
            </select>
          </label>
          <label className="field">
            Dato
            <input type="date" value={day} min={osloDay(Date.now())} onChange={(e) => e.target.value && setDay(e.target.value)} />
          </label>
        </div>
        {needsTitle && (
          <label className="field">
            Hva gjelder det?
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="F.eks. bedriftslag, cup, dugnad" maxLength={80} />
          </label>
        )}
        <div className="grid-2">
          <label className="field">
            Fra
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              {TIMES.slice(0, -1).map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="field">
            Til
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              {TIMES.filter((t) => t > from).map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Bane</span>
          {quickFields.length > 0 && (
            <div className="segmented wrap">
              {quickFields.map((f) => (
                <button key={f.id} type="button" aria-pressed={f.id === fieldId} onClick={() => setFieldId(f.id)}>{f.data.name}</button>
              ))}
            </div>
          )}
          {otherFields.length > 0 && (
            <select aria-label={quickFields.length ? 'Andre baner' : 'Bane'} value={otherFields.some((f) => f.id === fieldId) ? fieldId : ''} onChange={(e) => e.target.value && setFieldId(e.target.value)}>
              <option value="">{quickFields.length ? `Andre baner og rom (${otherFields.length})…` : 'Velg bane…'}</option>
              {otherFields.map((f) => <option key={f.id} value={f.id}>{f.data.name}</option>)}
            </select>
          )}
        </div>

        {activeFields.length === 0 && (
          <div className="alert warn"><Icon.warn />Klubben har ingen baner åpne for booking fra eksterne lag nå.</div>
        )}
        {isAdmin && field && !field.externalBooking && myTeams.find((t) => t.id === teamId)?.data.external && (
          <div className="alert warn" role="status"><Icon.warn />{field.name} er ikke åpnet for eksterne lag. Som baneansvarlig kan du booke likevel, og bookingen blir bekreftet med en gang.</div>
        )}
        {field && activeFields.some((f) => f.id === fieldId) && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Banedel · trykk for å velge</span>
            <PartPicker count={field.parts} value={parts} busy={busyParts} onChange={setParts} />
          </div>
        )}

        {timeError ? (
          <div className="alert err" role="alert"><Icon.warn />{timeError}</div>
        ) : conflicts.length > 0 ? (
          <div className="alert warn" role="alert">
            <Icon.warn />
            <span>Opptatt: {conflicts.join(' · ')}. Velg en annen banedel, tid eller bane.</span>
          </div>
        ) : parts.length > 0 && bookings ? (
          <div className="alert ok"><Icon.check />Ledig. {pendingMode ? 'Søknaden må godkjennes av baneansvarlig.' : 'Bookingen blir bekreftet med en gang.'}</div>
        ) : null}

        {!moveId && <label className="check" htmlFor="repeat-weekly">
          <input id="repeat-weekly" type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
          Gjenta hver uke
        </label>}
        {repeat && !moveId && (
          <label className="field">
            Til og med
            <input type="date" value={until} min={addDays(day, 7)} max={addDays(day, 7 * (MAX_SERIES - 1))} aria-invalid={!!repeatError} onChange={(e) => e.target.value && setUntil(e.target.value)} />
            {repeatError ? <span className="err-text" role="alert" style={{ fontWeight: 400 }}>{repeatError}</span> : <span className="muted" style={{ fontWeight: 400 }}>
              {weeks + 1} {weeks + 1 === 1 ? 'gang' : 'ganger'}, hver {['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'][(new Date(Date.UTC(parseDay(day).year, parseDay(day).month - 1, parseDay(day).day)).getUTCDay() + 6) % 7]}. Uker som er opptatt hoppes over. Høyst {MAX_SERIES} ganger.
            </span>}
          </label>
        )}
        {!moveId && <label className="field">
          Merknad (valgfritt)
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="F.eks. trenger mål på tvers" />
        </label>}
        <button className="primary big" disabled={!canSubmit} onClick={submit}>
          {busy ? 'Lagrer …' : wholeSeries ? (pendingMode ? 'Send endringen til godkjenning' : 'Flytt serien') : moveId ? (pendingMode ? 'Send endringen til godkjenning' : 'Lagre ny tid') : pendingMode ? 'Send søknad' : 'Book bane'}
        </button>
        <p className="small muted" style={{ margin: 0 }}>Tider bookes i hele kvarter. Maks {Math.round((16 * 3600000) / SLOT_MS / 4)} timer per booking.</p>
      </div>
    </ClubLayout>
  );
}

function validParts(count: PartCount | undefined, p: number[]): number[] {
  if (!count) return p;
  const fallback = count === 4 ? [0, 2] : [0];
  if (!p.length) return fallback;
  try { return normalizeParts(count, p); } catch { return fallback; }
}
