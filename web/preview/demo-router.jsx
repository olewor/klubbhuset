// Bare for den statiske demoen (vite.demo-static.config.ts): appen kjøres inne i en side der
// adresselinjen ikke kan brukes til ruting, så BrowserRouter byttes med en MemoryRouter
// som starter i demoklubben. Viser også en «Demo»-stripe øverst.
import { useEffect, useState } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-real';
import { setDemoUser, demoUserKey, onAuthStateChanged } from './fake-auth.js';
export * from 'react-router-real';

// localStorage kan mangle der demoen vises (sandkasse). Fall tilbake til minne.
try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); } catch {
  const m = new Map();
  Object.defineProperty(window, 'localStorage', { configurable: true, value: {
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  } });
}

// Sandkassen der demoen vises blokkerer confirm(); svar «ja» så knappene virker.
try { window.confirm = () => true; } catch { /* ignorer */ }

const strip = {
  padding: '6px 12px', background: '#f4d35e', color: '#1d1d1b', display: 'flex', flexWrap: 'wrap',
  alignItems: 'center', justifyContent: 'center', gap: '6px 14px', font: '600 13px/1.4 Inter, system-ui, sans-serif',
};
const group = { display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' };
const btn = (on) => ({
  minHeight: 30, padding: '3px 10px', borderRadius: 999, border: '1.5px solid #1d1d1b', cursor: 'pointer',
  background: on ? '#1d1d1b' : 'transparent', color: on ? '#f4d35e' : '#1d1d1b', font: '600 13px/1.2 Inter, system-ui, sans-serif',
});

const ROLES = [
  ['admin', 'Baneansvarlig', 'Kari Nordmann: baneansvarlig, og lagleder for ett lag'],
  ['leder', 'Lagleder', 'Ola Hansen: lagleder for to lag'],
  ['ekstern', 'Ekstern klubb', 'Eva Berg: kontaktperson for to lag fra en annen klubb, som leier tid'],
  [null, 'Ikke innlogget', 'Spiller, forelder eller publikum'],
];

/** Demostripe med rollevelger, så man kan se appen som baneansvarlig, lagleder eller uten innlogging. */
function DemoStrip() {
  const [role, setRole] = useState(demoUserKey());
  const navigate = useNavigate();
  // Følg med når man logger inn eller ut inne i appen.
  useEffect(() => onAuthStateChanged(null, () => setRole(demoUserKey())), []);
  return (
    <div style={strip} role="region" aria-label="Demo">
      <span>Demo med testdata. Ingenting du gjør her blir lagret.</span>
      <span style={group} role="group" aria-label="Se demoen som">
        <span>Se som:</span>
        {ROLES.map(([key, label, title]) => (
          <button key={label} type="button" style={btn(role === key)} aria-pressed={role === key} title={title}
            onClick={() => { setDemoUser(key); navigate(key === 'leder' || key === 'ekstern' ? `/c/${__DEMO_CLUB__}/mine` : `/c/${__DEMO_CLUB__}`); }}>{label}</button>
        ))}
      </span>
    </div>
  );
}

/**
 * Appen har noen vanlige lenker (<a href="/c/…">), f.eks. til infoskjermen. De ville åpnet en
 * adresse som ikke finnes der demoen ligger, så her åpnes de inne i demoen i stedet.
 */
function InternalLinks() {
  const navigate = useNavigate();
  useEffect(() => {
    const onClick = (e) => {
      const a = e.target.closest?.('a[href^="/c/"]');
      if (!a || e.defaultPrevented || e.button !== 0) return;
      e.preventDefault();
      navigate(a.getAttribute('href'));
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [navigate]);
  return null;
}

// Startside: #/c/<klubb>/skjerm i adressen åpner en bestemt side, ellers kalenderen.
const start = location.hash.startsWith('#/c/') ? location.hash.slice(1) : __DEMO_START__;

export function BrowserRouter({ children }) {
  return (
    <MemoryRouter initialEntries={[start]}>
      <InternalLinks />
      <DemoStrip />
      {children}
    </MemoryRouter>
  );
}
