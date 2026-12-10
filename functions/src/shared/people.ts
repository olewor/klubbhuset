// Import av lagledere og baneansvarlige fra regneark (kopiert fra Excel eller CSV).
// Rene funksjoner, brukt av Admin → Personer.
import type { Role } from './model';

export interface PersonRow {
  email: string;
  name: string;
  role: Role;
  teamIds: string[];
  /** Lagnavn i arket som ikke fant noe lag i klubben */
  unknownTeams: string[];
}

export interface PeopleParse {
  rows: PersonRow[];
  errors: string[];
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Gjør et lagnavn sammenlignbart: små bokstaver, uten mellomrom og tegn. «G 14 (HBK)» → «g14hbk». */
export function normTeam(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9æøå]/g, '');
}

/**
 * Finner lag ut fra tekst. Godtar hele navnet, ID-en, eller navnet uten klubbens kortnavn
 * (f.eks. «G14» for «G14 HBK» når kortnavnet er HBK). Flere lag skilles med komma, «/» eller «;»… men
 * bare hvis hele teksten ikke selv er et lagnavn (f.eks. «U13/14»).
 */
export function matchTeams(text: string, teams: { id: string; name: string }[], clubShort = ''): { ids: string[]; unknown: string[] } {
  const short = normTeam(clubShort);
  const keys = new Map<string, string>();
  for (const t of teams) {
    for (const k of [t.name, t.id]) {
      const n = normTeam(k);
      if (!n) continue;
      if (!keys.has(n)) keys.set(n, t.id);
      if (short && n.endsWith(short) && n.length > short.length && !keys.has(n.slice(0, -short.length))) keys.set(n.slice(0, -short.length), t.id);
      if (short && n.startsWith(short) && n.length > short.length && !keys.has(n.slice(short.length))) keys.set(n.slice(short.length), t.id);
    }
  }
  const one = (s: string) => keys.get(normTeam(s));
  const whole = one(text);
  if (whole) return { ids: [whole], unknown: [] };
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const part of text.split(/[,;/+&]|\bog\b/).map((x) => x.trim()).filter(Boolean)) {
    const id = one(part);
    if (id) { if (!ids.includes(id)) ids.push(id); } else unknown.push(part);
  }
  return { ids, unknown };
}

function roleOf(s: string): Role | null {
  const n = s.toLowerCase();
  if (!n.trim()) return null;
  if (/admin|baneansvarlig|styre|daglig|sportslig/.test(n)) return 'admin';
  return 'leader';
}

/**
 * Leser en liste med personer. Første linje kan være overskrifter (Navn, E-post, Lag, Rolle),
 * ellers gjettes kolonnene: e-post er feltet med @, lag er feltet som passer med et lag, navn er resten.
 * Samme e-post på flere linjer slås sammen (en trener med flere lag).
 */
export function parsePeople(text: string, teams: { id: string; name: string }[], clubShort = ''): PeopleParse {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const errors: string[] = [];
  if (lines.length === 0) return { rows: [], errors: ['Lim inn minst én linje.'] };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const split = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
  const norm = (h: string) => h.toLowerCase().replace(/[^a-zæøå]/g, '');
  const head = split(lines[0]).map(norm);
  const find = (...names: string[]) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
  let iEmail = find('epost', 'email', 'mail', 'epostadresse');
  let iName = find('navn', 'name', 'trener', 'lagleder', 'kontaktperson', 'kontakt');
  let iFirst = find('fornavn');
  let iLast = find('etternavn');
  let iTeam = find('lag', 'team');
  let iRole = find('rolle', 'role');
  const hasHeader = iEmail >= 0;
  if (!hasHeader) {
    iFirst = iLast = iRole = -1;
    const first = split(lines[0]);
    iEmail = first.findIndex((c) => c.includes('@'));
    iTeam = first.findIndex((c, i) => i !== iEmail && matchTeams(c, teams, clubShort).ids.length > 0);
    iName = first.findIndex((c, i) => i !== iEmail && i !== iTeam && !!c && !/^[+\d\s-]+$/.test(c));
    if (iEmail < 0) return { rows: [], errors: ['Fant ingen e-postadresse. Ta med en kolonne med e-post, gjerne med overskriften «E-post».'] };
  }
  const byEmail = new Map<string, PersonRow>();
  lines.slice(hasHeader ? 1 : 0).forEach((line, i) => {
    const c = split(line);
    const lineNo = i + (hasHeader ? 2 : 1);
    const email = (c[iEmail] ?? '').toLowerCase();
    if (!email) { if (c.some(Boolean)) errors.push(`Linje ${lineNo}: mangler e-post.`); return; }
    if (!EMAIL.test(email)) { errors.push(`Linje ${lineNo}: «${email}» er ikke en gyldig e-postadresse.`); return; }
    const name = (iName >= 0 ? c[iName] ?? '' : [iFirst >= 0 ? c[iFirst] : '', iLast >= 0 ? c[iLast] : ''].join(' ')).trim().slice(0, 80);
    const t = iTeam >= 0 && c[iTeam] ? matchTeams(c[iTeam], teams, clubShort) : { ids: [], unknown: [] };
    const role = (iRole >= 0 ? roleOf(c[iRole] ?? '') : null) ?? 'leader';
    const prev = byEmail.get(email);
    if (prev) {
      for (const id of t.ids) if (!prev.teamIds.includes(id)) prev.teamIds.push(id);
      prev.unknownTeams.push(...t.unknown.filter((u) => !prev.unknownTeams.includes(u)));
      if (!prev.name && name) prev.name = name;
      if (role === 'admin') prev.role = 'admin';
    } else {
      byEmail.set(email, { email, name, role, teamIds: t.ids, unknownTeams: t.unknown });
    }
  });
  return { rows: [...byEmail.values()], errors };
}
