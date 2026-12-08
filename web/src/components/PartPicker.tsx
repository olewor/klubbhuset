import type { PartCount } from '@shared/model';
import { partsLabel } from '@shared/slots';

const QUARTER = ['A · øvre', 'B · øvre', 'A · nedre', 'B · nedre'];

interface Props {
  count: PartCount;
  value: number[];
  busy?: number[];
  onChange: (parts: number[]) => void;
}

/** Tegnet bane der man trykker på de delene man vil ha. */
export function PartPicker({ count, value, busy = [], onChange }: Props) {
  const toggle = (p: number) => onChange(value.includes(p) ? value.filter((x) => x !== p) : [...value, p].sort());
  const names = count === 4 ? QUARTER : count === 2 ? ['Halv A', 'Halv B'] : ['Hele banen'];
  const quick =
    count === 4
      ? [
          { label: 'Hel', parts: [0, 1, 2, 3] },
          { label: 'Halv A', parts: [0, 2] },
          { label: 'Halv B', parts: [1, 3] },
        ]
      : count === 2
        ? [
            { label: 'Hel', parts: [0, 1] },
            { label: 'Halv A', parts: [0] },
            { label: 'Halv B', parts: [1] },
          ]
        : [];

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="pitch">
        <div className="pitch-grid" style={{ gridTemplateColumns: `repeat(${count === 1 ? 1 : 2}, minmax(0, 1fr))` }}>
          {names.map((n, p) => (
            <button
              key={p}
              type="button"
              aria-pressed={value.includes(p)}
              className={busy.includes(p) ? 'busy' : ''}
              onClick={() => toggle(p)}
              style={count === 2 ? { minHeight: 120 } : count === 1 ? { minHeight: 120 } : undefined}
            >
              {n}
              {busy.includes(p) ? ' · opptatt' : value.includes(p) ? ' ✓' : ''}
            </button>
          ))}
        </div>
        {count > 1 && <div className="midline" />}
      </div>
      <div className="spread">
        <strong>{value.length ? partsLabel(count, value) : 'Velg banedel'}</strong>
        {quick.length > 0 && (
          <div className="row" style={{ gap: 6 }}>
            {quick.map((q) => (
              <button key={q.label} type="button" className="small" onClick={() => onChange(q.parts)}>
                {q.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
