import { useEffect, useState } from 'react';
import type { Booking, Closure, Field } from '@shared/model';
import { displayOrder, partColumnLabel, partsLabel, partsLabelLower, normalizeParts } from '@shared/slots';
import { dayStart, osloDay, formatRange } from '@shared/time';
import { colorVars, useClub, type WithId } from '../club';
import { useBookingDrag } from './useBookingDrag';

interface Props {
  day: string;
  fields: WithId<Field>[];
  bookings: WithId<Booking>[];
  closures: WithId<Closure>[];
  startHour: number;
  endHour: number;
  selectedId?: string | null;
  myTeamIds?: string[];
  onSelect?: (id: string) => void;
  onEmpty?: (fieldId: string, parts: number[], start: number) => void;
  /** Bookinger kan dras for å endre tid (bare med mus) */
  draggable?: boolean;
}

const HOUR_PX = 64;

/** Deler banedelene i sammenhengende kolonner slik de vises, f.eks. [0,2] på 4-delt bane = én blokk. */
function runs(order: number[], parts: number[]): Array<{ from: number; len: number }> {
  const idx = order.map((p, i) => (parts.includes(p) ? i : -1)).filter((i) => i >= 0);
  const out: Array<{ from: number; len: number }> = [];
  for (const i of idx) {
    const last = out[out.length - 1];
    if (last && last.from + last.len === i) last.len++;
    else out.push({ from: i, len: 1 });
  }
  return out;
}

function halfFor(field: Field, part: number): number[] {
  if (field.parts === 4) return part % 2 === 0 ? [0, 2] : [1, 3];
  return [part];
}

export function DayCalendar({ day, fields, bookings, closures, startHour: clubStart, endHour: clubEnd, selectedId, myTeamIds = [], onSelect, onEmpty, draggable = false }: Props) {
  // Klubbens tidsrom, utvidet så bookinger og stengninger utenfor det også vises på riktig klokkeslett.
  const ds = dayStart(day);
  const fieldIds = new Set(fields.map((f) => f.id));
  let startHour = clubStart, endHour = clubEnd;
  for (const x of [...bookings.filter((b) => b.data.status === 'confirmed' || b.data.status === 'pending'), ...closures]) {
    if (!fieldIds.has(x.data.fieldId)) continue;
    const s = Math.max(x.data.start, ds), e = Math.min(x.data.end, ds + 24 * 3600000);
    if (e <= s) continue;
    startHour = Math.min(startHour, Math.floor((s - ds) / 3600000));
    endHour = Math.max(endHour, Math.ceil((e - ds) / 3600000));
  }
  const base = ds + startHour * 3600000;
  const hours = Math.max(1, endHour - startHour);
  const height = hours * HOUR_PX;
  const y = (ms: number) => Math.max(0, Math.min(height, ((ms - base) / 3600000) * HOUR_PX));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(t);
  }, []);
  const isToday = osloDay(now) === day;
  const { teamColor, fieldColor, teamById } = useClub();
  // Samme navn som i uke- og månedsvisningen: lagets navn for treninger, kampens tittel for kamper.
  const label = (d: Booking) => (d.kind !== 'match' && d.teamId && teamById.get(d.teamId)?.name) || d.title;
  const dnd = useBookingDrag({ pxPerHour: HOUR_PX, enabled: draggable });

  const visible = bookings.filter((b) => b.data.status === 'confirmed' || b.data.status === 'pending');
  // Hver bane får en minstebredde, så mange baner gir sidelengs rulling i stedet for smale kolonner.
  const cols = fields.map((f) => (f.data.parts === 4 ? 'minmax(220px, 1.7fr)' : f.data.parts === 2 ? 'minmax(160px, 1.25fr)' : 'minmax(130px, 1fr)')).join(' ');

  return (
    <div className="cal-wrap">
      <div className="cal" style={{ gridTemplateColumns: `56px ${cols}` }}>
        <div className="cal-head" style={{ borderLeft: 0 }} />
        {fields.map((f) => {
          const order = displayOrder(f.data.parts);
          return (
            <div className={`cal-head${fieldColor(f.id) ? ' grp' : ''}`} key={f.id} style={colorVars(fieldColor(f.id))}>
              {f.data.group && <span className="cal-group">{f.data.group}</span>}
              <strong>{f.data.name}</strong>
              <div className="parts" style={{ gridTemplateColumns: `repeat(${order.length}, minmax(0, 1fr))` }}>
                {order.map((p) => <span key={p}>{partColumnLabel(f.data.parts, p)}</span>)}
              </div>
            </div>
          );
        })}

        <div className="cal-time" style={{ height }}>
          {Array.from({ length: hours + 1 }, (_, i) => (
            <span key={i} style={{ top: Math.min(height - 8, Math.max(8, i * HOUR_PX)) }}>
              {String(startHour + i).padStart(2, '0')}:00
            </span>
          ))}
        </div>

        {fields.map((f) => {
          const order = displayOrder(f.data.parts);
          const w = 100 / order.length;
          const fb = visible.filter((b) => b.data.fieldId === f.id);
          const fc = closures.filter((c) => c.data.fieldId === f.id);
          return (
            <div className="cal-col" key={f.id} style={{ height }}>
              {order.map((p, i) => (
                <div key={`s${p}`}>
                  {i > 0 && <div className="sub" style={{ left: `${i * w}%` }} />}
                  {onEmpty && (
                    <button
                      className="cal-empty"
                      style={{ left: `${i * w}%`, width: `${w}%`, top: 0, height }}
                      aria-label={`Book ${f.data.name} ${partsLabelLower(f.data.parts, halfFor(f.data, p))}`}
                      onClick={(e) => {
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        const offset = e.clientY - rect.top;
                        const minutes = Math.floor((offset / HOUR_PX) * 4) * 15;
                        onEmpty(f.id, halfFor(f.data, p), base + minutes * 60000);
                      }}
                    />
                  )}
                </div>
              ))}

              {fc.map((c) => {
                const parts = c.data.parts?.length ? c.data.parts : normalizeParts(f.data.parts, []);
                return runs(order, parts).map((r, ri) => (
                  <div
                    key={`${c.id}-${ri}`}
                    className="blk closed"
                    style={{ top: y(c.data.start) + 2, height: Math.max(18, y(c.data.end) - y(c.data.start) - 4), left: `calc(${r.from * w}% + 3px)`, width: `calc(${r.len * w}% - 6px)` }}
                  >
                    <strong>Stengt</strong>
                    <span>{c.data.reason}</span>
                  </div>
                ));
              })}

              {fb.map((orig) => {
                const b = dnd.view(orig);
                const d = b.data;
                const cls = d.status === 'pending' ? 'pending' : d.kind === 'match' ? 'match' : d.kind === 'event' ? 'event' : 'training';
                const mine = d.teamId && myTeamIds.includes(d.teamId) && cls === 'training';
                const top = y(d.start) + 2;
                const h = Math.max(20, y(d.end) - y(d.start) - 4);
                const tc = teamColor(d.teamId);
                return runs(order, d.parts).map((r, ri) => (
                  <button
                    key={`${b.id}-${ri}`}
                    className={`blk ${cls}${tc ? ' grp' : ''}${mine ? ' mine' : ''}${selectedId === b.id ? ' selected' : ''}${dnd.draggingId === b.id ? ' dragging' : ''}`}
                    style={{ ...colorVars(tc), top, height: h, left: `calc(${r.from * w}% + 3px)`, width: `calc(${r.len * w}% - 6px)` }}
                    {...dnd.bind(orig)}
                    onClick={() => { if (!dnd.consumeClick()) onSelect?.(b.id); }}
                    aria-label={`${label(d)}, ${formatRange(d.start, d.end)}, ${partsLabel(f.data.parts, d.parts)}`}
                  >
                    {d.kind === 'match' && h > 50 && <span className="kicker">Kamp</span>}
                    <strong>{label(d)}</strong>
                    {h > 34 && <span>{formatRange(d.start, d.end)}{d.lockerRooms?.length ? ` · G${d.lockerRooms.join('/')}` : ''}</span>}
                    {d.status === 'pending' && h > 50 && <span>Venter</span>}
                  </button>
                ));
              })}

              {isToday && now > base && now < base + hours * 3600000 && <div className="now-line" style={{ top: y(now) }} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
