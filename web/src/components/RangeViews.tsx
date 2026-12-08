// Uke- og månedsvisning av kalenderen. Viser bookinger som korte brikker med klokkeslett,
// enten fordelt på baner eller på lag. Dagsvisning med tidsakse ligger i DayCalendar.
import type { Booking, Closure } from '@shared/model';
import { formatRange, formatDayShort, parseDay, osloDay, weekdayOf, WEEKDAY_SHORT, dayStart, addDays } from '@shared/time';
import { colorVars, useClub, type WithId } from '../club';
import type { GroupColor } from '@shared/colors';

export interface Row {
  id: string;
  label: string;
  /** Overskrift for en gruppe rader, vises over første rad i gruppen */
  group?: string;
  /** Gruppens farge, vises som stripe ved raden og overskriften */
  color?: GroupColor;
}

export interface Chip {
  main: string;
  sub?: string;
}

const chipClass = (b: Booking) =>
  b.status === 'conflict' ? 'conflict' : b.status === 'pending' ? 'pending' : b.kind === 'match' ? 'match' : b.kind === 'event' ? 'event' : 'training';

const visible = (b: Booking) => b.status === 'confirmed' || b.status === 'pending';

function ChipButton({ b, chip, selected, onSelect, compact }: { b: WithId<Booking>; chip: Chip; selected: boolean; onSelect?: (id: string) => void; compact?: boolean }) {
  const tc = useClub().teamColor(b.data.teamId);
  return (
    <button type="button" className={`chip ${chipClass(b.data)}${tc ? ' grp' : ''}${selected ? ' selected' : ''}`} style={colorVars(tc)} onClick={() => onSelect?.(b.id)}
      aria-label={`${chip.main}${chip.sub ? `, ${chip.sub}` : ''}, ${formatRange(b.data.start, b.data.end)}${b.data.status === 'pending' ? ', venter på godkjenning' : ''}`}>
      <span className="chip-time">{compact ? formatRange(b.data.start, b.data.end).split('–')[0] : formatRange(b.data.start, b.data.end)}</span>
      <span className="chip-text"><strong>{chip.main}</strong>{chip.sub && !compact && <span>{chip.sub}</span>}</span>
    </button>
  );
}

/** Rader (baner eller lag) mot dager. Brukes for uke, og for dag sett etter lag. */
export function WeekMatrix({ days, rows, bookings, closures = [], rowOf, chipOf, selectedId, onSelect, onDay, emptyText }: {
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
}) {
  const today = osloDay(Date.now());
  const cells = new Map<string, WithId<Booking>[]>();
  for (const b of bookings) {
    if (!visible(b.data)) continue;
    const k = `${rowOf(b.data)}|${b.data.day}`;
    const list = cells.get(k) ?? [];
    list.push(b);
    cells.set(k, list);
  }
  for (const l of cells.values()) l.sort((a, b) => a.data.start - b.data.start);
  if (!rows.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{emptyText}</p></div>;
  const single = days.length === 1;
  return (
    <div className="matrix-wrap">
      <table className={`matrix${single ? ' single' : ''}`}>
        <thead>
          <tr>
            <th scope="col" className="matrix-row-head" />
            {days.map((d) => (
              <th scope="col" key={d} className={d === today ? 'today' : ''}>
                {onDay && !single ? <button type="button" className="link-btn" onClick={() => onDay(d)}>{formatDayShort(d)}</button> : formatDayShort(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <MatrixRow key={r.id} r={r} showGroup={!!r.group && r.group !== rows[i - 1]?.group} cols={days.length}>
              {days.map((d) => {
                const list = cells.get(`${r.id}|${d}`) ?? [];
                const ds = dayStart(d);
                const de = dayStart(addDays(d, 1));
                const closed = closures.find((c) => c.data.fieldId === r.id && c.data.start < de && c.data.end > ds && !c.data.parts?.length);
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

function MatrixRow({ r, showGroup, cols, children }: { r: Row; showGroup: boolean; cols: number; children: React.ReactNode }) {
  return (
    <>
      {showGroup && <tr className={`matrix-group${r.color ? ' grp' : ''}`} style={colorVars(r.color)}><th scope="rowgroup" colSpan={cols + 1}>{r.group}</th></tr>}
      <tr>
        <th scope="row" className={`matrix-row-head${r.color ? ' grp' : ''}`} style={colorVars(r.color)}>{r.label}</th>
        {children}
      </tr>
    </>
  );
}

const MAX_PER_DAY = 4;

/** Månedsark: én rute per dag, mandag først. */
export function MonthGrid({ month, days, bookings, chipOf, selectedId, onSelect, onDay }: {
  /** En dag i måneden som vises; dager utenfor måneden tones ned */
  month: string;
  days: string[];
  bookings: WithId<Booking>[];
  chipOf: (b: Booking) => Chip;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onDay: (day: string) => void;
}) {
  const today = osloDay(Date.now());
  const m = parseDay(month).month;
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
            {list.slice(0, MAX_PER_DAY).map((b) => <ChipButton key={b.id} b={b} chip={chipOf(b.data)} selected={selectedId === b.id} onSelect={onSelect} compact />)}
            {list.length > MAX_PER_DAY && <button type="button" className="month-more" onClick={() => onDay(d)}>+{list.length - MAX_PER_DAY} flere</button>}
          </div>
        );
      })}
    </div>
  );
}
