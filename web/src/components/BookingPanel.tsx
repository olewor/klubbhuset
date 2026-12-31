import { useState } from 'react';
import { Link } from 'react-router';
import type { Booking } from '@shared/model';
import { partsLabelLower } from '@shared/slots';
import { formatDayLong, formatRange, osloTime } from '@shared/time';
import { useClub } from '../club';
import { api } from '../api';
import { errorText } from '../firebase';
import { Spinner, useToast } from './ui';

const STATUS: Record<Booking['status'], string> = {
  confirmed: 'Bekreftet',
  pending: 'Venter på godkjenning',
  conflict: 'Må flyttes',
  cancelled: 'Frigitt',
  rejected: 'Avslått',
};

export function BookingPanel({ id, booking, onClose }: { id: string; booking: Booking; onClose?: () => void }) {
  const { clubId, club, fieldById, member, isAdmin } = useClub();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [lockers, setLockers] = useState<string[]>(booking.lockerRooms ?? []);
  const field = fieldById.get(booking.fieldId);
  const canManage = !!member && (isAdmin || (!!booking.teamId && member.teamIds.includes(booking.teamId)));
  const isMatch = booking.source === 'fiks';
  const kickoff = (booking as Booking & { kickoff?: number }).kickoff;
  const active = booking.status === 'confirmed' || booking.status === 'pending' || booking.status === 'conflict';

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast(ok);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="spread">
        <span className={`pill ${isMatch ? 'match' : booking.status === 'pending' ? 'pending' : booking.status === 'conflict' ? 'conflict' : ''}`}>
          {isMatch ? 'Kamp · fotball.no' : booking.kind === 'event' ? 'Arrangement' : 'Trening'}
        </span>
        {onClose && <button className="small ghost" onClick={onClose} aria-label="Lukk">Lukk</button>}
      </div>
      <h2 style={{ fontSize: 22 }}>{booking.title}</h2>
      {busy && <p className="row small muted" role="status" style={{ margin: 0, gap: 8 }}><Spinner /> Lagrer …</p>}
      <dl className="kv">
        <dt>Bane</dt>
        <dd>{field ? `${field.name}, ${partsLabelLower(field.parts, booking.parts)}` : '–'}</dd>
        <dt>Tid</dt>
        <dd>
          {formatDayLong(booking.day)}, {formatRange(booking.start, booking.end)}
          {kickoff ? ` (avspark ${osloTime(kickoff)})` : ''}
        </dd>
        <dt>Status</dt>
        <dd>{STATUS[booking.status]}</dd>
        {booking.lockerRooms?.length > 0 && (<><dt>Garderobe</dt><dd>{booking.lockerRooms.join(', ')}</dd></>)}
        {booking.note && (<><dt>Merknad</dt><dd>{booking.note}</dd></>)}
        {booking.seriesId && (<><dt>Gjentas</dt><dd>Hver uke{booking.seriesDay ? ` (denne gangen flyttet fra ${formatDayLong(booking.seriesDay)})` : ''}</dd></>)}
      </dl>
      {booking.status === 'conflict' && booking.conflictReason && <div className="alert warn">{booking.conflictReason}</div>}

      {isAdmin && active && booking.status !== 'conflict' && (club?.lockerRooms?.length ?? 0) > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small muted">Garderober</span>
          <div className="row" style={{ gap: 6 }}>
            {club!.lockerRooms.map((lr) => (
              <button
                key={lr}
                className="small"
                aria-pressed={lockers.includes(lr)}
                style={lockers.includes(lr) ? { background: 'var(--brand)', color: '#fff', borderColor: 'var(--brand)' } : undefined}
                onClick={() => setLockers((l) => (l.includes(lr) ? l.filter((x) => x !== lr) : [...l, lr]))}
              >
                {lr}
              </button>
            ))}
            <button className="small primary" disabled={busy} onClick={() => run(() => api.updateBookingInfo({ clubId, bookingId: id, lockerRooms: lockers }), 'Garderober lagret')}>
              Lagre
            </button>
          </div>
        </div>
      )}

      {isAdmin && booking.status === 'pending' && (
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => run(() => api.reviewBooking({ clubId, bookingId: id, approve: true, series: !!booking.seriesId }), 'Godkjent')}>
            Godkjenn{booking.seriesId ? ' serien' : ''}
          </button>
          <button disabled={busy} onClick={() => {
            const reason = prompt('Begrunnelse (valgfritt):') ?? undefined;
            run(() => api.reviewBooking({ clubId, bookingId: id, approve: false, reason, series: !!booking.seriesId }), 'Avslått');
          }}>
            Avslå
          </button>
        </div>
      )}

      {canManage && active && !(isAdmin && booking.status === 'pending' && !(booking.teamId && member?.teamIds.includes(booking.teamId))) && (!isMatch || booking.status === 'conflict' || isAdmin) && (
        <div className="row">
          {(() => {
            const to = osloTime(booking.end) === '00:00' ? '24:00' : osloTime(booking.end);
            // Kamper fra fotball.no flyttes ikke (synken ville skrevet over). Lagleder finner ny tid til en egen booking.
            const key = isMatch && !isAdmin ? 'replace' : 'flytt';
            const href = `/c/${clubId}/book?${key}=${id}${booking.teamId ? `&team=${booking.teamId}` : ''}&day=${booking.day}&from=${osloTime(booking.start)}&to=${to}&field=${booking.fieldId}&parts=${booking.parts.join(',')}`;
            if (booking.end <= Date.now() || (isMatch && booking.status !== 'conflict')) return null;
            if (booking.status === 'conflict') return <Link className="btn primary small" to={href}>Finn ny tid</Link>;
            return (
              <>
                <Link className="btn small" to={href}>{booking.seriesId ? 'Endre tid for denne gangen' : 'Endre tid'}</Link>
                {booking.seriesId && !isMatch && <Link className="btn small" to={`${href}&serie=1`}>Endre tid for hele serien</Link>}
              </>
            );
          })()}
          <button className="small danger" disabled={busy} onClick={() => {
            const past = booking.end <= Date.now();
            const one = booking.seriesId ? ' Resten av serien beholdes.' : '';
            if (!confirm(past ? 'Melde fra om at laget ikke brukte denne tiden? Den telles da ikke med i banebruken.' : `Frigi denne tiden? Andre lag kan da booke den.${one}`)) return;
            run(() => api.cancelBooking({ clubId, bookingId: id }), past ? 'Takk, tiden er registrert som ikke brukt' : 'Tiden er frigitt');
          }}>
            {booking.status === 'conflict' ? 'Fjern' : booking.status === 'pending' ? 'Trekk forespørsel' : booking.end <= Date.now() ? 'Vi brukte ikke tiden' : booking.seriesId ? 'Frigi bare denne gangen' : 'Vi bruker ikke banen'}
          </button>
          {booking.seriesId && booking.status !== 'conflict' && (
            <button className="small danger" disabled={busy} onClick={() => {
              if (!confirm('Frigi denne og alle senere ganger i serien?')) return;
              run(() => api.cancelBooking({ clubId, bookingId: id, series: true }), 'Serien er frigitt');
            }}>
              Frigi resten av serien
            </button>
          )}
        </div>
      )}
      {isMatch && !isAdmin && booking.status !== 'conflict' && (
        <p className="small muted" style={{ margin: 0 }}>Kampen hentes fra fotball.no. Endringer gjøres i FIKS og kommer inn automatisk i løpet av natten.</p>
      )}
    </div>
  );
}
