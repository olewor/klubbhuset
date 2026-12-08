// Utleie: åpen side der hvem som helst kan be om å leie et lokale (klubbhus, møterom o.l.).
// Viser pris, ledige tider og leievilkår. Tiden er ikke booket før klubben har godkjent.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useClub } from '../club';
import { useDayBookings } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { Spinner } from '../components/ui';
import { api } from '../api';
import { useRun } from '../useRun';
import { rentalPrice, validateRental, formatKr } from '@shared/rental';
import { addDays, atLocal, formatDayLong, osloDay, formatRange } from '@shared/time';

export function RentalPage() {
  const { clubId, club, fields } = useClub();
  const [params, setParams] = useSearchParams();
  const rooms = fields.filter((f) => f.data.active && f.data.rental?.enabled);
  const roomId = rooms.some((r) => r.id === params.get('rom')) ? params.get('rom')! : rooms[0]?.id ?? '';
  const room = rooms.find((r) => r.id === roomId);
  const tomorrow = addDays(osloDay(Date.now()), 1);
  const [day, setDay] = useState(tomorrow);
  const [from, setFrom] = useState('17:00');
  const [to, setTo] = useState('20:00');
  const [form, setForm] = useState({ name: '', email: '', phone: '', organization: '', purpose: '', acceptTerms: false });
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  const { busy, run } = useRun();
  const bookings = useDayBookings(clubId, day);
  const busyTimes = useMemo(() => (bookings ?? [])
    .filter((b) => b.data.fieldId === roomId && (b.data.status === 'confirmed' || b.data.status === 'pending'))
    .sort((a, b) => a.data.start - b.data.start), [bookings, roomId]);

  const quarter = (t: string) => /^([01]\d|2[0-3]):(00|15|30|45)$/.test(t);
  const start = quarter(from) ? atLocal(day, from) : NaN;
  const end = to === '24:00' ? atLocal(addDays(day, 1), '00:00') : quarter(to) ? atLocal(day, to) : NaN;
  const timeOk = Number.isFinite(start) && Number.isFinite(end) && end > start;
  const clash = timeOk && busyTimes.some((b) => b.data.start < end && b.data.end > start);
  const price = room && timeOk ? rentalPrice(room.data.rental, start, end) : null;
  const terms = club?.rental?.terms ?? '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateRental(form);
    if (!timeOk) err.unshift('Velg tid i hele kvarter, og slutt etter start.');
    else if (start < Date.now()) err.unshift('Tidspunktet har allerede vært.');
    if (clash) err.unshift('Lokalet er opptatt på denne tiden.');
    setErrors(err);
    if (err.length || !room) return;
    const ok = await run(() => api.rentalRequest({
      clubId, fieldId: room.id, start, end, name: form.name.trim(), email: form.email.trim(),
      phone: form.phone.trim() || undefined, organization: form.organization.trim() || undefined, purpose: form.purpose.trim(), acceptTerms: true,
    }));
    if (ok) setSent(`${room.data.name}, ${formatDayLong(day)} ${formatRange(start, end)}`);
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
                      <span className="small muted">
                        {[rr.pricePerHour ? `${formatKr(rr.pricePerHour)} per time` : '', rr.pricePerDay ? `${formatKr(rr.pricePerDay)} per dag` : '', rr.capacity ? `${rr.capacity} personer` : ''].filter(Boolean).join(' · ') || 'Pris etter avtale'}
                      </span>
                      {rr.priceNote && <span className="small">{rr.priceNote}</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <label className="field">Dato<input type="date" min={tomorrow} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
              <label className="field">Fra<input type="time" step={900} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="field">Til<input type="time" step={900} value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>
            <div className="small" aria-live="polite">
              {bookings === null ? <Spinner /> : busyTimes.length === 0 ? <span className="muted">Ingen er booket i {room?.data.name} denne dagen.</span> : (
                <span>Opptatt denne dagen: {busyTimes.map((b) => formatRange(b.data.start, b.data.end)).join(', ')}</span>
              )}
              {clash && <div className="alert err" style={{ marginTop: 6 }}>Tiden du har valgt, overlapper med en annen booking.</div>}
            </div>
            {price !== null && <div className="rental-price">Prisoverslag: <strong>{formatKr(price)}</strong></div>}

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
              {club.rental?.contractUrl && <a className="btn small" href={club.rental.contractUrl} target="_blank" rel="noreferrer">Les kontrakten</a>}
            </div>
          </aside>
        </div>
      )}
    </ClubLayout>
  );
}
