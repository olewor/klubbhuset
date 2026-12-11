// Enkel Firestore-etterligning i minnet, bare for visuell forhåndsvisning (npm run preview:demo).
// Hvilken demoklubb som brukes, velges i vite.demo.config.ts (DEMO_CLUB=hbk gir HBK-demoen).
import { seed } from '@demo-seed';

const store = new Map(Object.entries(seed()));
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());
let autoId = 0;

const join = (segs) => segs.filter(Boolean).join('/');
export const getFirestore = () => ({});
export const connectFirestoreEmulator = () => {};
export function collection(_db, ...segs) { return { type: 'col', path: join(segs) }; }
export function doc(a, ...segs) {
  if (a && a.type === 'col') return { type: 'doc', path: `${a.path}/${segs[0] ?? `auto${++autoId}`}`, id: segs[0] };
  const path = join(segs);
  return { type: 'doc', path, id: path.split('/').pop() };
}
export const where = (field, op, value) => ({ kind: 'where', field, op, value });
export const orderBy = (field, dir = 'asc') => ({ kind: 'order', field, dir });
export const limit = (n) => ({ kind: 'limit', n });
export const query = (col, ...cs) => ({ type: 'query', path: col.path, cs });

const snapDoc = (path) => {
  const data = store.get(path);
  return { id: path.split('/').pop(), exists: () => data !== undefined, data: () => (data ? structuredClone(data) : undefined), get: (k) => data?.[k], ref: { path } };
};
function runQuery(q) {
  const depth = q.path.split('/').length + 1;
  let rows = [...store.keys()].filter((k) => k.startsWith(q.path + '/') && k.split('/').length === depth).map((k) => ({ k, d: store.get(k) }));
  for (const c of q.cs ?? []) {
    if (c.kind !== 'where') continue;
    rows = rows.filter(({ d }) => {
      const v = d[c.field];
      switch (c.op) {
        case '==': return v === c.value;
        case '>': return v > c.value;
        case '>=': return v >= c.value;
        case '<': return v < c.value;
        case '<=': return v <= c.value;
        case 'in': return c.value.includes(v);
        case 'array-contains': return Array.isArray(v) && v.includes(c.value);
        case 'array-contains-any': return Array.isArray(v) && v.some((x) => c.value.includes(x));
        default: return true;
      }
    });
  }
  for (const c of q.cs ?? []) if (c.kind === 'order') rows.sort((a, b) => (a.d[c.field] > b.d[c.field] ? 1 : -1) * (c.dir === 'desc' ? -1 : 1));
  const lim = (q.cs ?? []).find((c) => c.kind === 'limit');
  if (lim) rows = rows.slice(0, lim.n);
  return { docs: rows.map(({ k }) => snapDoc(k)) };
}
export function onSnapshot(ref, next) {
  const fire = () => next(ref.type === 'doc' ? snapDoc(ref.path) : runQuery(ref.type === 'col' ? { path: ref.path, cs: [] } : ref));
  listeners.add(fire);
  const t = setTimeout(fire, 30);
  return () => { clearTimeout(t); listeners.delete(fire); };
}
export const getDoc = async (ref) => snapDoc(ref.path);
export const getDocs = async (ref) => runQuery(ref.type === 'col' ? { path: ref.path, cs: [] } : ref);
const DEL = Symbol('deleteField');
export const deleteField = () => DEL;
// Som updateDoc i Firestore: «a.b» oppdaterer et felt inne i et kart.
const merged = (old, data) => {
  const o = structuredClone(old ?? {});
  for (const [k, v] of Object.entries(data)) {
    const path = k.split('.');
    let t = o;
    for (const seg of path.slice(0, -1)) t = t[seg] = typeof t[seg] === 'object' && t[seg] ? t[seg] : {};
    if (v === DEL) delete t[path.at(-1)]; else t[path.at(-1)] = v;
  }
  return o;
};
export const setDoc = async (ref, data) => { store.set(ref.path, structuredClone(data)); notify(); };
export const updateDoc = async (ref, data) => { store.set(ref.path, merged(store.get(ref.path), data)); notify(); };
export const deleteDoc = async (ref) => { store.delete(ref.path); notify(); };
export const runTransaction = async (_db, fn) => fn({
  get: async (ref) => snapDoc(ref.path),
  set: (ref, data) => { store.set(ref.path, structuredClone(data)); notify(); },
  update: (ref, data) => { store.set(ref.path, merged(store.get(ref.path), data)); notify(); },
  delete: (ref) => { store.delete(ref.path); notify(); },
});
export const addDoc = async (col, data) => { const r = doc(col); store.set(r.path, structuredClone(data)); notify(); return r; };
export function writeBatch() {
  const ops = [];
  return { update: (r, d) => ops.push(() => store.set(r.path, merged(store.get(r.path), d))), set: (r, d) => ops.push(() => store.set(r.path, structuredClone(d))), delete: (r) => ops.push(() => store.delete(r.path)), commit: async () => { ops.forEach((o) => o()); notify(); } };
}
export const __store = store;
export const __notify = notify;
