// Dommere og spillerlister: rene hjelpefunksjoner, brukt av webappen (og testet her).
import type { RefereePayout } from './model';

/** Bare sifrene i et kontonummer. */
export const accountDigits = (s: string) => s.replace(/[\s.]/g, '');

/** Norsk kontonummer: 11 siffer med kontrollsiffer (modulus 11). */
export function validAccountNo(s: string): boolean {
  const d = accountDigits(s);
  if (!/^\d{11}$/.test(d)) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((a, x, i) => a + x * Number(d[i]), 0);
  const r = 11 - (sum % 11);
  const check = r === 11 ? 0 : r;
  return check !== 10 && check === Number(d[10]);
}

/** «12345678903» → «1234 56 78903» */
export function formatAccountNo(s: string): string {
  const d = accountDigits(s);
  return d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4, 6)} ${d.slice(6)}` : s;
}

export interface PayoutGroup {
  key: string;
  name: string;
  accountNo: string;
  items: { id: string; p: RefereePayout }[];
  total: number;
}

/** Samler utbetalinger per dommer (registrert dommer på id, ellers navn + kontonummer). */
export function groupPayouts(list: { id: string; p: RefereePayout }[], accountOf: (refereeId: string) => string | undefined): PayoutGroup[] {
  const groups = new Map<string, PayoutGroup>();
  for (const x of list) {
    const acc = x.p.refereeId ? accountOf(x.p.refereeId) ?? '' : x.p.accountNo ?? '';
    const key = x.p.refereeId ?? `${x.p.name.trim().toLowerCase()}|${accountDigits(acc)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, name: x.p.name, accountNo: acc, items: [], total: 0 }));
    g.items.push(x);
    g.total += x.p.amount;
  }
  for (const g of groups.values()) g.items.sort((a, b) => a.p.day.localeCompare(b.p.day));
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

/**
 * Leser en spillerliste limt inn fra Excel (tabulator) eller CSV (; eller ,).
 * Kjenner igjen kolonnene Navn (eller Fornavn + Etternavn), Fødselsår/Fødselsdato og Lag.
 * Uten overskrift: første kolonne er navn. Gir bare fødselsåret, aldri hele datoen.
 */
type PlayerRow = { name: string; birthYear?: number; team?: string; position?: string };

export function parsePlayerList(text: string, thisYear = new Date().getFullYear()): { rows: PlayerRow[]; errors: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { rows: [], errors: [] };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const split = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
  const norm = (h: string) => h.toLowerCase().replace(/[^a-zæøå]/g, '');
  const head = split(lines[0]).map(norm);
  const find = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iName = find('navn', 'name', 'spiller', 'fulltnavn');
  const iFirst = find('fornavn', 'firstname');
  const iLast = find('etternavn', 'lastname');
  const iYear = find('fødselsår', 'fodselsar', 'år', 'fødselsdato', 'fodselsdato', 'født', 'fodt');
  const iTeam = find('lag', 'team');
  const iPos = find('posisjon', 'plass', 'position');
  const hasHead = iName >= 0 || iFirst >= 0;
  const rows: PlayerRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  (hasHead ? lines.slice(1) : lines).forEach((l, i) => {
    const line = `Linje ${i + (hasHead ? 2 : 1)}`;
    const c = split(l);
    const name = (hasHead ? (iName >= 0 ? c[iName] : [c[iFirst], c[iLast]].filter(Boolean).join(' ')) : c[0])?.replace(/\s+/g, ' ').trim() ?? '';
    if (!name) return;
    if (name.length > 80) { errors.push(`${line}: navnet er for langt.`); return; }
    const raw = iYear >= 0 ? c[iYear] ?? '' : '';
    const row: PlayerRow = { name };
    if (raw) {
      const y = parseBirth(raw);
      if (y === null) { errors.push(`${line} (${name}): «${raw}» er ikke en gyldig dato eller et gyldig år.`); return; }
      const bad = birthYearError(y, thisYear);
      if (bad) { errors.push(`${line} (${name}): ${bad}`); return; }
      row.birthYear = y;
    }
    if (iTeam >= 0 && c[iTeam]) row.team = c[iTeam];
    if (iPos >= 0 && c[iPos]) row.position = c[iPos].slice(0, 30);
    const k = `${(row.team ?? '').toLowerCase()}|${name.toLowerCase()}`;
    if (seen.has(k)) { errors.push(`${line}: ${name} står flere ganger i listen. Bare den første tas med.`); return; }
    seen.add(k);
    rows.push(row);
  });
  return { rows, errors };
}

/** Leser fødselsår fra «2014», «12.03.2014», «2014-03-12» o.l. null = ugyldig (f.eks. 31.02.2016). */
export function parseBirth(raw: string): number | null {
  const v = raw.trim().split(/\s+/)[0]; // «12.03.2014 00:00» fra Excel
  if (/^\d{4}$/.test(v)) return Number(v);
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(v);
  let d: number, mo: number, y: number;
  if (m) { d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]); } else {
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
    if (!m) return null;
    y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]);
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y;
}

/** Feilmelding for et urimelig fødselsår, eller null når det er greit. */
export function birthYearError(y: number, thisYear = new Date().getFullYear()): string | null {
  if (!Number.isInteger(y) || y < thisYear - 100 || y > thisYear) return `Fødselsåret må være mellom ${thisYear - 100} og ${thisYear}.`;
  return null;
}
