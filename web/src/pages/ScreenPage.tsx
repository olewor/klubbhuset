import { useEffect, useState } from 'react';
import { useClub } from '../club';
import { useDayBookings, useDayClosures } from '../hooks';
import { osloDay, osloTime, formatDayLong, formatRange } from '@shared/time';
import { partsLabel } from '@shared/slots';
import { ScreenSponsors } from '../components/Sponsors';

/** Infoskjerm for TV i klubbhuset: dagens baneoppsett, oppdateres av seg selv. */
export function ScreenPage() {
  const { clubId, club, fields, teamById } = useClub();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);
  const day = osloDay(now);
  const bookings = useDayBookings(clubId, day) ?? [];
  const closures = useDayClosures(clubId, day);
  // Med favoritter: vis favorittene, pluss andre baner som har noe i dag. Ellers alle.
  const all = fields.filter((f) => f.data.active && !f.data.resource);
  const hasFav = all.some((f) => f.data.favorite);
  const active = hasFav
    ? all.filter((f) => f.data.favorite || bookings.some((b) => b.data.fieldId === f.id && b.data.status === 'confirmed'))
    : all;

  return (
    <div className="screen">
      <div className="spread">
        <div className="row" style={{ gap: 20 }}>
          {club?.logoUrl && <img src={club.logoUrl} alt="" style={{ width: 80, height: 80, objectFit: 'contain' }} />}
          <div>
            <h1 className="display">{club?.name ?? ''}</h1>
            <span style={{ fontSize: 24, color: '#cfd6cc' }}>{formatDayLong(day).replace(/^./, (c) => c.toUpperCase())}</span>
          </div>
        </div>
        <div className="clock">{osloTime(now)}</div>
      </div>
      <div className="screen-grid">
        {active.map((f) => {
          const list = bookings
            .filter((b) => b.data.fieldId === f.id && b.data.status === 'confirmed')
            .sort((a, b) => a.data.start - b.data.start);
          const closed = closures.filter((c) => c.data.fieldId === f.id && c.data.start <= now && c.data.end > now);
          return (
            <section className="screen-field" key={f.id}>
              <h2>{f.data.name}</h2>
              {closed.length > 0 && <div className="screen-item" style={{ background: '#5a2a1a' }}><span className="t">Stengt</span><span>{closed[0].data.reason}</span></div>}
              {list.length === 0 && closed.length === 0 && <div style={{ fontSize: 22, color: '#cfd6cc' }}>Ingen bookinger i dag</div>}
              {list.map((b) => {
                const d = b.data;
                const state = d.end <= now ? 'past' : d.start <= now ? 'now' : '';
                return (
                  <div key={b.id} className={`screen-item ${state} ${d.kind === 'match' ? 'match' : ''}`}>
                    <span className="t">{formatRange(d.start, d.end)}</span>
                    <span className="title">
                      {/* Lagnavnet, ikke notatet, for treninger. Kamper har «Hjemme – Borte» som tittel. */}
                      {(d.kind !== 'match' && d.teamId && teamById.get(d.teamId)?.name) || d.title}
                      <span className="lr" style={{ display: 'block' }}>
                        {f.data.parts > 1 ? partsLabel(f.data.parts, d.parts) : ''}
                        {d.lockerRooms?.length ? `${f.data.parts > 1 ? ' · ' : ''}Garderobe ${d.lockerRooms.join(', ')}` : ''}
                      </span>
                    </span>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <ScreenSponsors clubId={clubId} teamName={(id) => teamById.get(id)?.name} />
    </div>
  );
}
