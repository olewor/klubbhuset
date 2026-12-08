// Bare for den statiske demoen (vite.demo-static.config.ts): appen kjøres inne i en side der
// adresselinjen ikke kan brukes til ruting, så BrowserRouter byttes med en MemoryRouter
// som starter i demoklubben. Viser også et fast «Demo»-merke.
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

const badge = {
  position: 'fixed', right: 12, bottom: 12, zIndex: 9999, padding: '6px 12px', borderRadius: 999,
  background: '#111', color: '#fff', font: '600 13px/1.3 Inter, system-ui, sans-serif',
  boxShadow: '0 2px 10px rgba(0,0,0,.25)', pointerEvents: 'none', opacity: 0.9,
};

export function BrowserRouter({ children }) {
  return (
    <MemoryRouter initialEntries={[__DEMO_START__]}>
      {children}
      <div style={badge}>Demo – testdata, ingen endringer lagres</div>
    </MemoryRouter>
  );
}
