// Bare for den statiske demoen (vite.demo-static.config.ts): appen kjøres inne i en side der
// adresselinjen ikke kan brukes til ruting, så BrowserRouter byttes med en MemoryRouter
// som starter i demoklubben. Viser også en «Demo»-stripe øverst.
import { MemoryRouter } from 'react-router-real';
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
  padding: '6px 12px', textAlign: 'center', background: '#f4d35e', color: '#1d1d1b',
  font: '600 13px/1.4 Inter, system-ui, sans-serif',
};

export function BrowserRouter({ children }) {
  return (
    <MemoryRouter initialEntries={[__DEMO_START__]}>
      <div style={strip} role="note">Demo med testdata. Ingenting du gjør her blir lagret.</div>
      {children}
    </MemoryRouter>
  );
}
