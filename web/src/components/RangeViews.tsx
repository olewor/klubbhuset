// Uke- og månedsvisning av kalenderen. Viser bookinger som korte brikker med klokkeslett,
// enten fordelt på baner eller på lag. Dagsvisning med tidsakse ligger i DayCalendar.
import type { Booking, Closure, Dugnad } from '@shared/model';
import { formatRange, formatDayShort, parseDay, osloDay, weekdayOf, WEEKDAY_SHORT, dayStart, addDays } from '@shared/time';
import { colorVars, useClub, type WithId } from '../club';
import type { GroupColor } from '@shared/colors';
import { useBookingDrag } from './useBookingDrag';

export interface Row {
  id: string;
  label: string;
  /** Overskrift for en gruppe rader, vises over første rad i gruppen */
  group?: string;
  /** Radens farge, vises som stripe ved raden */
  color?: GroupColor;
  /** Fargen på gruppeoverskriften (f.eks. banegruppen) */
  groupColor?: GroupColor;
}

export interface Chip {
  main: string;
  sub?: string;
}

const chipClass = (b: Booking) =>
  b.status === 'conflict' ? 'conflict' : b.status === 'pending' ? 'pending' : b.kind === 'match' ? 'match' : b.kind === 'event' ? 'event' : 'training';

const visible = (b: Booking) => b.status === 'confirmed' || b.status === 'pending';

type Dnd = ReturnType<typeof useBookingDrag>;

function ChipButton({ b, chip, selected, onSelect, compact, timed, dnd, row, orig }: { b: WithId<Booking>; chip: Chip; selected: boolean; onSelect?: (id: string) => void; compact?: boolean; timed?: React.CSSProperties; dnd?: Dnd; row?: string; orig?: WithId<Booking> }) {
  const tc = useClub().teamColor(b.data.teamId);
  return (
    <button type="button" className={`chip ${chipClass(b.data)}${tc ? ' grp' : ''}${selected ? ' selected' : ''}${timed ? ' timed' : ''}${dnd?.draggingId === b.id ? ' dragging' : ''}`} style={{ ...colorVars(tc), ...timed }}
      {...(dnd && orig ? dnd.bind(orig, row) : {})}
      onClick={() => { if (!dnd?.consumeClick()) onSelect?.(b.id); }}
      aria-label={`${chip.main}${chip.sub ? `, ${chip.sub}` : ''}, ${formatRange(b.data.start, b.data.end)}${b.data.status === 'pending' ? ', venter på godkjenning' : ''}`}>
      <span className="chip-time">{compact ? formatRange(b.data.start, b.data.end).split('–')[0] : formatRange(b.data.start, b.data.end)}</span>
      <span className="chip-text"><strong>{chip.main}</strong>{chip.sub && !compact && <span>{chip.sub}</span>}</span>
    </button>
  );
}

/** En dugnad som brikke i kalenderen. */
export function DugnadChip({ d, selected, onSelect, compact }: { d: WithId<Dugnad>; selected?: boolean; onSelect?: (id: string) => void; compact?: boolean }) {
  const time = d.data.from ? (d.data.to && !compact ? `${d.data.from}–${d.data.to}` : d.data.from) : 'Dugnad';
  const title = d.data.title.replace(/^Kampdugnad:\s*/, '');
  return (
    <button type="button" className={`chip dugnad-chip${selected ? ' selected' : ''}`} onClick={() => onSelect?.(d.id)}
      aria-label={`Dugnad: ${d.data.title}${d.data.from ? `, ${time}` : ''}`}>
      <span className="chip-time">{time}</span>
      <span className="chip-text"><strong>{compact ? title : d.data.title}</strong>{!compact && d.data.place && <span>{d.data.place}</span>}</span>
    </button>
  );
}

function dugnadsByDay(list: WithId<Dugnad>[] | undefined) {
  const m = new Map<string, WithId<Dugnad>[]>();
  for (const d of list ?? []) m.set(d.data.day, [...(m.get(d.data.day) ?? []), d]);
  for (const l of m.values()) l.sort((a, b) => (a.data.from ?? '').localeCompare(b.data.from ?? ''));
  return m;
}

const HOUR_PX = 30;

/** Plasserer bookinger som overlapper i tid, side om side: gir kolonne og antall kolonner per booking. */
export function lanes<T extends { start: number; end: number }>(items: T[]): Map<T, { lane: number; of: number }> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<T, { lane: number; of: number }>();
  let cluster: T[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;
  const flush = () => { for (const x of cluster) out.get(x)!.of = laneEnds.length; cluster = []; laneEnds = []; };
  for (const x of sorted) {
    if (x.start >= clusterEnd) { flush(); clusterEnd = -Infinity; }
    let lane = laneEnds.findIndex((e) => e <= x.start);
    if (lane < 0) { lane = laneEnds.length; laneEnds.push(x.end); } else laneEnds[lane] = x.end;
    out.set(x, { lane, of: 1 });
    cluster.push(x);
    clusterEnd = Math.max(clusterEnd, x.end);
  }
  flush();
  return out;
}

/** Rader (baner eller lag) mot dager. Brukes for uke, og for dag sett etter lag.
 * Med «hours» plasseres bookingene etter klokkeslett i hver rute, som i dagsvisningen. */
export function WeekMatrix({ days, rows, bookings, closures = [], rowOf, chipOf, selectedId, onSelect, onDay, emptyText, hours, dugnads, onDugnad, draggable = false }: {
  days: string[];
  rows: Row[];
  bookings: WithId<Booking>[];
  closures?: WithId<Closure>[];
  rowOf: (b: Booking) => string;
  chipOf: (b: Booking) => Chip;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onDay?: (day: string) => void;
  emptyText: string;
  /** Tidsrommet som vises (hele timer), f.eks. [8, 23]. Uten: bookingene listes etter hverandre. */
  hours?: [number, number];
  /** Dugnader i perioden: vises i en egen rad øverst */
  dugnads?: WithId<Dugnad>[];
  onDugnad?: (id: string) => void;
  /** Bookinger kan dras til ny tid eller dag (bare med mus, og bare med tidsakse) */
  draggable?: boolean;
}) {
  const dnd = useBookingDrag({ pxPerHour: HOUR_PX, enabled: draggable && !!hours });
  const originals = new Map(bookings.map((b) => [b.id, b]));
  const dugByDay = dugnadsByDay(dugnads);
  const today = osloDay(Date.now());
  const cells = new Map<string, WithId<Booking>[]>();
  for (const b of bookings.map((x) => dnd.view(x))) {
    if (!visible(b.data)) continue;
    const k = `${rowOf(b.data)}|${b.data.day}`;
    const list = cells.get(k) ?? [];
    list.push(b);
    cells.set(k, list);
  }
  for (const l of cells.values()) l.sort((a, b) => a.data.start - b.data.start);
  if (!rows.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{emptyText}</p></div>;
  const single = days.length === 1;
  // Vis bare timene som er i bruk i perioden (minst tre timer). Uten bookinger: klubbens tidsrom.
  let range: [number, number] | null = null;
  if (hours) {
    let lo = 24, hi = 0;
    for (const b of bookings) {
      if (!visible(b.data)) continue;
      const ds = dayStart(b.data.day);
      lo = Math.min(lo, Math.floor((b.data.start - ds) / 3600e3));
      hi = Math.max(hi, Math.ceil((b.data.end - ds) / 3600e3));
    }
    range = lo < hi ? [Math.max(0, lo), Math.min(24, Math.max(hi, lo + 3))] : hours;
  }
  return (
    <div className="matrix-wrap">
      <table className={`matrix${single ? ' single' : ''}${range ? ' timed' : ''}`}>
        <thead>
          <tr>
            <th scope="col" className="matrix-row-head" />
            {days.map((d) => (
              <th scope="col" key={d} className={d === today ? 'today' : ''}>
                {onDay && !single ? <button type="button" className="link-btn" onClick={() => onDay(d)}>{cap(formatDayShort(d))}</button> : cap(formatDayShort(d))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dugByDay.size > 0 && (
            <tr className="dugnad-row">
              <th scope="row" className="matrix-row-head">Dugnad</th>
              {days.map((d) => (
                <td key={d} className={d === today ? 'today' : ''}>
                  {(dugByDay.get(d) ?? []).map((x) => <DugnadChip key={x.id} d={x} selected={selectedId === x.id} onSelect={onDugnad} compact={!single} />)}
                </td>
              ))}
            </tr>
          )}
          {rows.map((r, i) => (
            <MatrixRow key={r.id} r={r} showGroup={!!r.group && r.group !== rows[i - 1]?.group} cols={days.length} range={range}>
              {days.map((d) => {
                const list = cells.get(`${r.id}|${d}`) ?? [];
                const ds = dayStart(d);
                const de = dayStart(addDays(d, 1));
                const closed = closures.find((c) => c.data.fieldId === r.id && c.data.start < de && c.data.end > ds && !c.data.parts?.length);
                if (range) return (
                  <td key={d} className={d === today ? 'today' : ''}>
                    <TimedCell day={d} row={r.id} range={range} list={list} closed={closed?.data} chipOf={chipOf} selectedId={selectedId} onSelect={onSelect} dnd={dnd} originals={originals} />
                  </td>
                );
                return (
                  <td key={d} className={d === today ? 'today' : ''}>
                    {closed && <div className="chip closed"><span className="chip-text"><strong>Stengt</strong><span>{closed.data.reason}</span></span></div>}
                    {list.map((b) => <ChipButton key={b.id} b={b} chip={chipOf(b.data)} selected={selectedId === b.id} onSelect={onSelect} />)}
                  </td>
                );
              })}
            </MatrixRow>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TimedCell({ day, row, range, list, closed, chipOf, selectedId, onSelect, dnd, originals }: {
  day: string; row: string; range: [number, number]; list: WithId<Booking>[]; closed?: Closure;
  chipOf: (b: Booking) => Chip; selectedId?: string | null; onSelect?: (id: string) => void;
  dnd: Dnd; originals: Map<string, WithId<Booking>>;
}) {
  const base = dayStart(day) + range[0] * 3600e3;
  const height = (range[1] - range[0]) * HOUR_PX;
  const y = (ms: number) => Math.max(0, Math.min(height, ((ms - base) / 3600e3) * HOUR_PX));
  const lane = lanes(list.map((b) => b.data));
  return (
    <div className="timed-cell" data-day={day} data-row={row} style={{ height, backgroundSize: `100% ${HOUR_PX}px` }}>
      {closed && (
        <div className="chip closed timed" style={{ top: y(closed.start), height: Math.max(18, y(closed.end) - y(closed.start)), left: 0, right: 0 }}>
          <span className="chip-text"><strong>Stengt</strong><span>{closed.reason}</span></span>
        </div>
      )}
      {list.map((b) => {
        const l = lane.get(b.data)!;
        const top = y(b.data.start);
        const h = Math.max(16, y(b.data.end) - top - 2);
        return (
          <ChipButton key={b.id} b={b} chip={chipOf(b.data)} selected={selectedId === b.id} onSelect={onSelect} dnd={dnd} row={row} orig={originals.get(b.id)}
            timed={{ top, height: h, left: `${(l.lane / l.of) * 100}%`, width: `calc(${100 / l.of}% - 2px)` }} compact={h < 30 || l.of > 1} />
        );
      })}
    </div>
  );
}

function MatrixRow({ r, showGroup, cols, children, range }: { r: Row; showGroup: boolean; cols: number; children: React.ReactNode; range?: [number, number] | null }) {
  return (
    <>
      {showGroup && <tr className={`matrix-group${r.groupColor ? ' grp' : ''}`} style={colorVars(r.groupColor)}><th scope="rowgroup" colSpan={cols + 1}>{r.group}</th></tr>}
      <tr>
        <th scope="row" className={`matrix-row-head${r.color ? ' grp' : ''}`} style={colorVars(r.color)}>
          {r.label}
          {range && (
            <span className="ruler" aria-hidden="true" style={{ height: (range[1] - range[0]) * HOUR_PX }}>
              {Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i).filter((h) => h % 2 === 0 && h < range[1]).map((h) => (
                <span key={h} style={{ top: (h - range[0]) * HOUR_PX, transform: h === range[0] ? 'none' : undefined }}>{String(h).padStart(2, '0')}</span>
              ))}
            </span>
          )}</th>
        {children}
      </tr>
    </>
  );
}

const MAX_PER_DAY = 4;

/** Månedsark: én rute per dag, mandag først. */
export function MonthGrid({ month, days, bookings, chipOf, selectedId, onSelect, onDay, dugnads, onDugnad }: {
  /** En dag i måneden som vises; dager utenfor måneden tones ned */
  month: string;
  days: string[];
  bookings: WithId<Booking>[];
  chipOf: (b: Booking) => Chip;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onDay: (day: string) => void;
  dugnads?: WithId<Dugnad>[];
  onDugnad?: (id: string) => void;
}) {
  const today = osloDay(Date.now());
  const m = parseDay(month).month;
  const dugByDay = dugnadsByDay(dugnads);
  const byDay = new Map<string, WithId<Booking>[]>();
  for (const b of bookings) {
    if (!visible(b.data)) continue;
    const list = byDay.get(b.data.day) ?? [];
    list.push(b);
    byDay.set(b.data.day, list);
  }
  for (const l of byDay.values()) l.sort((a, b) => a.data.start - b.data.start);
  return (
    <div className="month">
      {WEEKDAY_SHORT.map((w) => <div key={w} className="month-head" aria-hidden="true">{w}</div>)}
      {days.map((d) => {
        const list = byDay.get(d) ?? [];
        const other = parseDay(d).month !== m;
        return (
          <div key={d} className={`month-day${other ? ' other' : ''}${d === today ? ' today' : ''}${weekdayOf(d) >= 5 ? ' weekend' : ''}`}>
            <button type="button" className="month-date" onClick={() => onDay(d)} aria-label={`Vis ${formatDayShort(d)}`}>
              {parseDay(d).day}{list.length > 0 && <span className="month-count">{list.length}</span>}
            </button>
            {(dugByDay.get(d) ?? []).map((x) => <DugnadChip key={x.id} d={x} selected={selectedId === x.id} onSelect={onDugnad} compact />)}
            {list.slice(0, MAX_PER_DAY).map((b) => <ChipButton key={b.id} b={b} chip={chipOf(b.data)} selected={selectedId === b.id} onSelect={onSelect} compact />)}
            {list.length > MAX_PER_DAY && <button type="button" className="month-more" onClick={() => onDay(d)}>+{list.length - MAX_PER_DAY} flere</button>}
          </div>
        );
      })}
    </div>
  );
}

/** Stor forbokstav bare på første ord: «Man 22. des», ikke «Man 22. Des». */
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
