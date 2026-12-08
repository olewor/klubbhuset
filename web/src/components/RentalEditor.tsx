// Redigering av utleie for én bane eller ett rom: om det leies ut, antall personer og prispakker.
// Brukes i baneskjemaet under Admin → Baner og rom.
import type { FieldRental, RentalOption } from '@shared/model';
import { describeOption, formatKr, WEEKDAY_NAMES } from '@shared/rental';

const num = (v: string) => { const n = Math.round(Number(v)); return v.trim() && Number.isFinite(n) && n >= 0 ? n : undefined; };
const TIME = /^([01]\d|2[0-3]):(00|15|30|45)$|^24:00$/;

/** Fjerner tomme verdier, så Firestore ikke får undefined og dokumentet holdes ryddig. */
export function cleanRental(r: FieldRental): FieldRental {
  const strip = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))) as T;
  const out = strip(r);
  if (r.options?.length) out.options = r.options.map((o) => strip(o));
  return out;
}

/** Feil i prispakkene som må rettes før banen kan lagres. */
export function rentalErrors(r: FieldRental | undefined): string[] {
  const e: string[] = [];
  for (const o of r?.options ?? []) {
    const name = o.label.trim() || 'En prispakke';
    if (!o.label.trim()) e.push('Alle prispakker må ha navn.');
    if (!(o.amount >= 0)) e.push(`${name}: skriv pris.`);
    if ((o.from && !TIME.test(o.from)) || (o.to && !TIME.test(o.to))) e.push(`${name}: tider skrives som TT:MM i hele kvarter.`);
  }
  return [...new Set(e)];
}

export function RentalEditor({ value, onChange }: { value: FieldRental | undefined; onChange: (r: FieldRental) => void }) {
  const r = value ?? { enabled: false };
  const options = r.options ?? [];
  const set = (patch: Partial<FieldRental>) => onChange({ ...r, ...patch });
  const setOpt = (i: number, patch: Partial<RentalOption>) => set({ options: options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const addOpt = () => set({ options: [...options, { id: Math.random().toString(36).slice(2, 8), label: '', amount: 0 }] });
  const removeOpt = (i: number) => set({ options: options.filter((_, j) => j !== i) });
  const move = (i: number, d: -1 | 1) => {
    const next = [...options];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set({ options: next });
  };

  return (
    <fieldset className="fieldset stack" style={{ gap: 10 }}>
      <legend>Utleie</legend>
      <label className="check" style={{ margin: 0 }}>
        <input type="checkbox" checked={r.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Kan leies av hvem som helst fra utleiesiden
      </label>
      {r.enabled && (
        <>
          <div className="grid-2">
            <label className="field small">Antall personer<input type="number" min={0} value={r.capacity ?? ''} onChange={(e) => set({ capacity: num(e.target.value) })} /></label>
            {options.length === 0 && <label className="field small">Per time (kr)<input type="number" min={0} value={r.pricePerHour ?? ''} onChange={(e) => set({ pricePerHour: num(e.target.value) })} /></label>}
          </div>
          {options.length === 0 && (
            <label className="field small">Per dag, maks (kr)<input type="number" min={0} value={r.pricePerDay ?? ''} onChange={(e) => set({ pricePerDay: num(e.target.value) })} /></label>
          )}
          <label className="field small">Hva er inkludert (valgfritt)
            <input value={r.priceNote ?? ''} maxLength={200} onChange={(e) => set({ priceNote: e.target.value })} placeholder="For eksempel kjøkken, bord, stoler og servise" />
          </label>

          <div className="stack" style={{ gap: 8 }}>
            <strong className="small">Prispakker</strong>
            <span className="small muted">Leietaker velger én pakke, for eksempel «Hel helg» eller «Ukedag per time». Uten pakker brukes time- og dagspris over. Tom pris betyr pris etter avtale.</span>
            {options.map((o, i) => (
              <div key={o.id} className="rental-opt-edit">
                <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <input aria-label="Navn på pakken" style={{ flex: 1, minWidth: 0, width: 'auto' }} value={o.label} maxLength={60} placeholder="Hel helg" onChange={(e) => setOpt(i, { label: e.target.value })} />
                  <button type="button" className="small ghost" aria-label="Flytt opp" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="small ghost" aria-label="Flytt ned" disabled={i === options.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="small danger" aria-label={`Fjern ${o.label || 'pakken'}`} onClick={() => removeOpt(i)}>✕</button>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <label className="field small">Pris (kr)<input type="number" min={0} value={o.amount} onChange={(e) => setOpt(i, { amount: num(e.target.value) ?? 0 })} style={{ width: 90 }} /></label>
                  <label className="check small" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!o.perHour} onChange={(e) => setOpt(i, { perHour: e.target.checked || undefined, minAmount: e.target.checked ? o.minAmount : undefined })} />per time</label>
                  {o.perHour && <label className="field small">Minst (kr)<input type="number" min={0} value={o.minAmount ?? ''} onChange={(e) => setOpt(i, { minAmount: num(e.target.value) })} style={{ width: 90 }} /></label>}
                </div>
                <div className="weekday-picker" role="group" aria-label="Kan starte på">
                  {WEEKDAY_NAMES.map((n, d) => {
                    const on = o.weekdays?.includes(d) ?? false;
                    return (
                      <button key={n} type="button" aria-pressed={on} title={n} onClick={() => {
                        const next = on ? (o.weekdays ?? []).filter((x) => x !== d) : [...(o.weekdays ?? []), d].sort();
                        setOpt(i, { weekdays: next.length ? next : undefined });
                      }}>{n.slice(0, 2)}</button>
                    );
                  })}
                  <span className="small muted">{o.weekdays?.length ? 'kan starte disse dagene' : 'alle dager'}</span>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <label className="field small">Fra<input value={o.from ?? ''} placeholder="fritt" maxLength={5} onChange={(e) => setOpt(i, { from: e.target.value.trim() || undefined })} style={{ width: 70 }} /></label>
                  <label className="field small">Til<input value={o.to ?? ''} placeholder="fritt" maxLength={5} onChange={(e) => setOpt(i, { to: e.target.value.trim() || undefined })} style={{ width: 70 }} /></label>
                  <label className="field small">Dager<input type="number" min={1} max={3} value={o.days ?? 1} onChange={(e) => { const n = num(e.target.value); setOpt(i, { days: n && n > 1 ? Math.min(n, 3) : undefined }); }} style={{ width: 60 }} /></label>
                  <label className="field small">Tidligst (dager før)<input type="number" min={0} value={o.maxDaysAhead ?? ''} placeholder="–" onChange={(e) => setOpt(i, { maxDaysAhead: num(e.target.value) || undefined })} style={{ width: 80 }} /></label>
                </div>
                <span className="small muted">{o.label || 'Pakken'}: {[describeOption(o) || 'alle dager, fri tid', o.perHour ? `${formatKr(o.amount)} per time${o.minAmount ? `, minst ${formatKr(o.minAmount)}` : ''}` : formatKr(o.amount)].join(' · ')}</span>
              </div>
            ))}
            <button type="button" className="small" style={{ alignSelf: 'flex-start' }} onClick={addOpt}>+ Legg til prispakke</button>
          </div>
        </>
      )}
    </fieldset>
  );
}
