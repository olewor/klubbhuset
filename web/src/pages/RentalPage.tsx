// Utleie: åpen side der hvem som helst kan be om å leie et lokale (klubbhus, møterom o.l.).
// Viser pris, ledige tider og leievilkår. Tiden er ikke booket før klubben har godkjent.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useClub } from '../club';
import { useRangeBookings } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { Spinner } from '../components/ui';
import { api } from '../api';
import { useRun } from '../useRun';
import { rentalPrice, validateRental, formatKr, optionPrice, optionErrors, rentalTimes, describeOption, withDiscount, rentalWhen } from '@shared/rental';
import { addDays, formatDayLong, formatDayShort, osloDay, formatRange } from '@shared/time';
import type { FieldRental } from '@shared/model';

export function RentalPage() {
  const { clubId, club, fields } = useClub();
  const [params, setParams] = useSearchParams();
  const rooms = fields.filter((f) => f.data.active && f.data.rental?.enabled);
  const roomId = rooms.some((r) => r.id === params.get('rom')) ? params.get('rom')! : rooms[0]?.id ?? '';
  const room = rooms.find((r) => r.id === roomId);
  const today = osloDay(Date.now());
  const tomorrow = addDays(today, 1);
  const [day, setDay] = useState(tomorrow);
  const [from, setFrom] = useState('17:00');
  const [to, setTo] = useState('20:00');
  const [optionId, setOptionId] = useState('');
  const [isMember, setIsMember] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '', organization: '', purpose: '', acceptTerms: false });
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  const { busy, run } = useRun();

  // Prispakker: velg den første som passer datoen når valget ikke lenger gjelder.
  const options = room?.data.rental?.options ?? [];
  const optionOk = (id: string) => { const o = options.find((x) => x.id === id); return !!o && optionErrors(o, day, today).length === 0; };
  useEffect(() => {
    if (options.length && !optionOk(optionId)) setOptionId(options.find((o) => optionErrors(o, day, today).length === 0)?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, day, options.length]);
  const option = options.find((o) => o.id === optionId);
  const days = option?.days ?? 1;
  const lastDay = addDays(day, days - 1);

  const quarter = (t: string) => /^([01]\d|2[0-3]):(00|15|30|45)$/.test(t) || t === '24:00';
  const timesValid = (option?.from || quarter(from)) && (option?.to || quarter(to));
  const { start, end } = timesValid ? rentalTimes(day, from, to, option) : { start: NaN, end: NaN };
  const timeOk = Number.isFinite(start) && Number.isFinite(end) && end > start;

  const bookings = useRangeBookings(clubId, day, lastDay, { fieldIds: roomId ? [roomId] : [] }, !!roomId);
  const busyTimes = useMemo(() => (bookings ?? [])
    .filter((b) => b.data.fieldId === roomId && (b.data.status === 'confirmed' || b.data.status === 'pending'))
    .sort((a, b) => a.data.start - b.data.start), [bookings, roomId]);
  const clash = timeOk && busyTimes.some((b) => b.data.start < end && b.data.end > start);
  const discount = club?.rental?.memberDiscount ?? 0;
  const base = room && timeOk ? (option ? optionPrice(option, start, end) : rentalPrice(room.data.rental, start, end)) : null;
  const price = base === null ? null : withDiscount(base, isMember ? discount : 0);
  const terms = club?.rental?.terms ?? '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateRental(form);
    if (options.length && !option) err.unshift('Velg en prispakke som passer datoen.');
    else if (option) err.unshift(...optionErrors(option, day, today));
    if (!timeOk) err.unshift('Velg tid i hele kvarter, og slutt etter start.');
    else if (start < Date.now()) err.unshift('Tidspunktet har allerede vært.');
    if (clash) err.unshift('Lokalet er opptatt på denne tiden.');
    setErrors(err);
    if (err.length || !room) return;
    const ok = await run(() => api.rentalRequest({
      clubId, fieldId: room.id, start, end, name: form.name.trim(), email: form.email.trim(),
      phone: form.phone.trim() || undefined, organization: form.organization.trim() || undefined, purpose: form.purpose.trim(), acceptTerms: true,
      optionId: option?.id, member: isMember || undefined,
    }));
    if (ok) setSent(`${room.data.name}, ${rentalWhen(start, end)}`);
  };

  if (!club) return <ClubLayout><Spinner /></ClubLayout>;
  return (
    <ClubLayout>
      <h1 className="display" style={{ fontSize: 32 }}>Leie lokaler</h1>
      {rooms.length === 0 || !terms ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>{club.name} leier ikke ut lokaler her ennå.</p></div>
      ) : sent ? (
        <div className="card stack" style={{ gap: 10 }}>
          <div className="alert ok" role="status"><strong>Takk! Forespørselen er sendt.</strong> {sent}.</div>
          <p style={{ margin: 0 }}>Tiden er ikke bekreftet før du får svar fra klubben på e-post.</p>
          <button className="small" style={{ alignSelf: 'flex-start' }} onClick={() => { setSent(null); setForm({ ...form, purpose: '', acceptTerms: false }); }}>Send en ny forespørsel</button>
        </div>
      ) : (
        <div className="cal-layout">
          <form className="cal-main card stack" style={{ gap: 14 }} onSubmit={submit} noValidate>
            {club.rental?.intro && <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{club.rental.intro}</p>}
            <fieldset className="fieldset">
              <legend>Lokale</legend>
              <div className="rental-rooms">
                {rooms.map((r) => {
                  const rr = r.data.rental!;
                  return (
                    <label key={r.id} className={`rental-room${r.id === roomId ? ' on' : ''}`}>
                      <input type="radio" name="rom" checked={r.id === roomId} onChange={() => setParams({ rom: r.id }, { replace: true })} />
                      <strong>{r.data.name}</strong>
                      <span className="small muted">{roomSummary(rr)}</span>
                      {rr.priceNote && <span className="small">{rr.priceNote}</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <label className="field" style={{ maxWidth: 220 }}>{days > 1 ? 'Første dag' : 'Dato'}<input type="date" min={tomorrow} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
            {options.length > 0 && (
              <fieldset className="fieldset">
                <legend>Leieperiode og pris</legend>
                <div className="rental-options">
                  {options.map((o) => {
                    const why = optionErrors(o, day, today);
                    return (
                      <label key={o.id} className={`rental-option${o.id === optionId ? ' on' : ''}${why.length ? ' off' : ''}`}>
                        <input type="radio" name="pakke" checked={o.id === optionId} disabled={why.length > 0} onChange={() => setOptionId(o.id)} />
                        <span className="grow">
                          <strong>{o.label}</strong>
                          <span className="small muted">{[describeOption(o), o.maxDaysAhead ? `tidligst ${o.maxDaysAhead} dager før` : ''].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="rental-option-price">{o.perHour ? `${formatKr(o.amount)}/time` : formatKr(o.amount)}{o.perHour && o.minAmount ? <span className="small muted" style={{ display: 'block', fontWeight: 400 }}>min. {formatKr(o.minAmount)}</span> : null}</span>
                      </label>
                    );
                  })}
                </div>
                {!option && <p className="small muted" style={{ margin: 0 }}>Ingen av prisene passer {formatDayLong(day)}. Velg en annen dato.</p>}
              </fieldset>
            )}
            {(!option?.from || !option?.to) && (
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {!option?.from && <label className="field">Fra{days > 1 ? ` (${formatDayShort(day)})` : ''}<input type="time" step={900} value={from} onChange={(e) => setFrom(e.target.value)} /></label>}
                {!option?.to && <label className="field">Til{days > 1 ? ` (${formatDayShort(lastDay)})` : ''}<input type="time" step={900} value={to} onChange={(e) => setTo(e.target.value)} /></label>}
              </div>
            )}
            {timeOk && <p className="small" style={{ margin: 0 }}>Leietid: <strong>{rentalWhen(start, end)}</strong>. Rigging og rydding skjer innenfor leietiden.</p>}
            <div className="small" aria-live="polite">
              {bookings === null ? <Spinner /> : busyTimes.length === 0 ? <span className="muted">Ingen er booket i {room?.data.name} {days > 1 ? 'disse dagene' : 'denne dagen'}.</span> : (
                <span>Opptatt: {busyTimes.map((b) => `${days > 1 ? `${formatDayShort(b.data.day)} ` : ''}${formatRange(b.data.start, b.data.end)}`).join(', ')}</span>
              )}
              {clash && <div className="alert err" style={{ marginTop: 6 }}>Tiden du har valgt, overlapper med en annen booking.</div>}
            </div>
            {discount > 0 && (
              <label className="check">
                <input type="checkbox" checked={isMember} onChange={(e) => setIsMember(e.target.checked)} />
                Jeg er medlem i {club.shortName ?? club.name} ({discount} % rabatt)
              </label>
            )}
            {price !== null && <div className="rental-price">Pris: <strong>{formatKr(price)}</strong>{isMember && base !== price ? <span className="small muted"> (ordinær {formatKr(base!)})</span> : null}</div>}

            <fieldset className="fieldset">
              <legend>Om deg</legend>
              <label className="field">Navn<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" maxLength={80} required /></label>
              <label className="field">E-post<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" maxLength={120} required /></label>
              <label className="field">Mobil (valgfritt)<input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" maxLength={20} /></label>
              <label className="field">Lag, firma eller forening (valgfritt)<input value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} autoComplete="organization" maxLength={120} /></label>
              <label className="field">Hva skal lokalet brukes til?<textarea rows={3} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} maxLength={1000} placeholder="For eksempel bursdag for 15 barn, eller styremøte" required /></label>
            </fieldset>

            <label className="check">
              <input type="checkbox" checked={form.acceptTerms} onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })} />
              Jeg har lest og godtar leievilkårene
            </label>
            {errors.length > 0 && <div className="alert err" role="alert">{errors.map((x) => <div key={x}>{x}</div>)}</div>}
            <p className="small muted" style={{ margin: 0 }}>Vi bruker kontaktinformasjonen bare til å svare på forespørselen og følge opp leien. Den slettes 90 dager etter leiedatoen.</p>
            <button type="submit" className="primary big" disabled={busy}>Send forespørsel</button>
          </form>
          <aside>
            <div className="card">
              <h2>Leievilkår</h2>
              <div className="small" style={{ whiteSpace: 'pre-line' }}>{terms}</div>
              {club.rental?.paymentInfo && <><h3 style={{ fontSize: 15, margin: '12px 0 4px' }}>Betaling</h3><div className="small" style={{ whiteSpace: 'pre-line' }}>{club.rental.paymentInfo}</div></>}
              {club.rental?.contractUrl && <a className="btn small" href={club.rental.contractUrl} target="_blank" rel="noreferrer">Les kontrakten</a>}
            </div>
          </aside>
        </div>
      )}
    </ClubLayout>
  );
}

function roomSummary(r: FieldRental): string {
  const opts = r.options ?? [];
  const cheapest = opts.length ? Math.min(...opts.map((o) => (o.perHour ? Math.max(o.minAmount ?? 0, o.amount) : o.amount))) : null;
  return [
    cheapest !== null ? `Fra ${formatKr(cheapest)}` : '',
    !opts.length && r.pricePerHour ? `${formatKr(r.pricePerHour)} per time` : '',
    !opts.length && r.pricePerDay ? `${formatKr(r.pricePerDay)} per dag` : '',
    r.capacity ? `${r.capacity} personer` : '',
  ].filter(Boolean).join(' · ') || 'Pris etter avtale';
}

