import { ReactNode, useState } from 'react';

const KEY = 'klubbhuset.hiddenIntros';

function hidden(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

/**
 * Kort forklaring av hva siden er til, øverst på siden.
 * Kan skjules; da står det bare en liten «Hva er denne siden?»-knapp igjen.
 */
export function PageIntro({ id, children }: { id: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => !hidden().includes(id));
  const set = (v: boolean) => {
    setOpen(v);
    try {
      const list = hidden().filter((x) => x !== id);
      localStorage.setItem(KEY, JSON.stringify(v ? list : [...list, id]));
    } catch { /* lagring er bare en bekvemmelighet */ }
  };
  if (!open) {
    return <button type="button" className="intro-show" onClick={() => set(true)}>Hva er denne siden?</button>;
  }
  return (
    <div className="intro" role="note">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
      <div className="grow">{children}</div>
      <button type="button" className="intro-hide" onClick={() => set(false)} aria-label="Skjul forklaringen">Skjul</button>
    </div>
  );
}
