// Logikk for å importere faste treningstider (ukentlige serier) fra regneark.
// Ingen Firebase her. Tid og banedeler regnes med de samme funksjonene som appen (functions/src/shared),
// som sendes inn som `lib`, så filen kan brukes både i Node (importskriptet) og i nettleseren (demoen).
// Tester: scripts/lib/trainings.test.mjs.
import { slug } from './setup.mjs';

const KEYS = {
  dag: 'weekday', ukedag: 'weekday', day: 'weekday', weekday: 'weekday',
  bane: 'field', field: 'field',
  del: 'part', banedel: 'part', part: 'part', parts: 'part',
  fra: 'from', from: 'from', start: 'from',
  til: 'to', to: 'to', slutt: 'to',
  lag: 'team', team: 'team',
  tittel: 'title', title: 'title', navn: 'title',
  fradato: 'fromDay', startdato: 'fromDay', fromday: 'fromDay',
  tildato: 'toDay', sluttdato: 'toDay', today: 'toDay',
  merknad: 'note', note: 'note', kommentar: 'note',
};

const DAYS = [['mandag', 'man', 'ma'], ['tirsdag', 'tir', 'ti'], ['onsdag', 'ons', 'on'], ['torsdag', 'tor', 'to'], ['fredag', 'fre', 'fr'], ['lørdag', 'lør', 'lo', 'lø', 'lordag', 'lor'], ['søndag', 'søn', 'sø', 'sondag', 'son']];
export const WEEKDAYS = DAYS.map((d) => d[0]);

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

function parseWeekday(v) {
  const s = norm(v).replace(/\.$/, '');
  const i = DAYS.findIndex((names) => names.includes(s));
  return i >= 0 ? i : undefined;
}

/** «17:30», «17.30», «1730» eller «17» → «17:30». Må være på et helt kvarter. */
export function parseTime(v) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?$/) ?? s.match(/^(\d{2})(\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 24 || min > 59 || (h === 24 && min > 0) || min % 15) return undefined;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** «2026-10-19» eller «19.10.2026» → «2026-10-19». */
export function parseDate(v) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

/** Banedel som tekst → delnumre, ut fra hvor mange deler banen har. Tom eller «hel» = hele banen. */
export function parseParts(v, count) {
  const s = norm(v).replace(/^bane /, '');
  const all = count === 4 ? [0, 1, 2, 3] : count === 2 ? [0, 1] : [0];
  if (s === '' || s === 'hel' || s === 'hele') return all;
  const half = s.match(/^(?:halv )?([ab])$/) ?? s.match(/^halv ([ab])$/);
  if (half && count === 4) return half[1] === 'a' ? [0, 2] : [1, 3];
  if (half && count === 2) return half[1] === 'a' ? [0] : [1];
  const q = s.match(/^(?:kvart )?([ab]) (øvre|nedre)$/);
  if (q && count === 4) return [(q[1] === 'a' ? 0 : 1) + (q[2] === 'nedre' ? 2 : 0)];
  return undefined;
}

/**
 * Sjekker én rad og kobler den til bane og lag.
 * ctx: { fields: [{id, data}], teams: [{id, data}], defaultFrom?, defaultTo? }
 */
export function normalizeTrainingRow(row, ctx) {
  const errors = [];
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === '_line') continue;
    const key = KEYS[slug(k).replace(/-/g, '')];
    if (!key) { errors.push(`ukjent kolonne «${k}»`); continue; }
    if (v !== '' && v != null) out[key] = String(v).trim();
  }
  const v = { note: out.note ?? '' };

  v.weekday = parseWeekday(out.weekday);
  if (v.weekday === undefined) errors.push(out.weekday ? `ukjent ukedag «${out.weekday}»` : 'mangler ukedag');

  const field = ctx.fields.find((f) => f.id === out.field) ?? ctx.fields.find((f) => norm(f.data.name) === norm(out.field));
  if (!field) errors.push(out.field ? `fant ikke banen «${out.field}»` : 'mangler bane');
  else {
    v.fieldId = field.id;
    v.fieldName = field.data.name;
    v.parts = parseParts(out.part, field.data.parts);
    if (!v.parts) errors.push(`ugyldig banedel «${out.part}» for ${field.data.name} (delt i ${field.data.parts})`);
    if (field.data.active === false) errors.push(`banen ${field.data.name} er ikke i bruk`);
  }

  v.from = parseTime(out.from);
  v.to = parseTime(out.to);
  if (!v.from) errors.push(out.from ? `ugyldig starttid «${out.from}» (bruk hele kvarter, f.eks. 17:30)` : 'mangler starttid');
  if (!v.to) errors.push(out.to ? `ugyldig sluttid «${out.to}» (bruk hele kvarter, f.eks. 19:00)` : 'mangler sluttid');
  if (v.from && v.to && v.to <= v.from) errors.push(`slutter (${v.to}) før den starter (${v.from})`);

  if (out.team) {
    const team = ctx.teams.find((t) => t.id === out.team) ?? ctx.teams.find((t) => norm(t.data.name) === norm(out.team));
    if (!team) errors.push(`fant ikke laget «${out.team}»`);
    else { v.teamId = team.id; v.teamName = team.data.name; }
  } else v.teamId = null;
  v.title = (out.title || v.teamName || '').slice(0, 80);
  if (!v.title) errors.push('mangler lag eller tittel');
  v.kind = v.teamId ? 'training' : 'event';

  v.fromDay = parseDate(out.fromDay) ?? (out.fromDay ? undefined : ctx.defaultFrom);
  v.toDay = parseDate(out.toDay) ?? (out.toDay ? undefined : ctx.defaultTo);
  if (!v.fromDay) errors.push(out.fromDay ? `ugyldig fra-dato «${out.fromDay}» (bruk 2026-10-19 eller 19.10.2026)` : 'mangler fra-dato');
  if (!v.toDay) errors.push(out.toDay ? `ugyldig til-dato «${out.toDay}»` : 'mangler til-dato');
  if (v.fromDay && v.toDay && v.toDay < v.fromDay) errors.push(`til-dato ${v.toDay} er før fra-dato ${v.fromDay}`);
  return { value: v, errors, line: row._line };
}

/** Fast id for serien, så samme rad gir samme serie hver gang skriptet kjøres. */
export function seriesIdFor(v) {
  const key = [v.weekday, v.fieldId, v.parts.join('.'), v.from, v.to, v.teamId ?? '', norm(v.title), v.fromDay, v.toDay].join('|');
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `imp-${(h >>> 0).toString(36)}-${slug(v.title).slice(0, 20)}`;
}

/** Alle datoer i perioden som faller på ukedagen, fra og med `today`. */
export function occurrenceDays(v, today, lib) {
  let day = v.fromDay < today ? today : v.fromDay;
  const shift = (v.weekday - lib.weekdayOf(day) + 7) % 7;
  day = lib.addDays(day, shift);
  const days = [];
  while (day <= v.toDay && days.length < 60) { days.push(day); day = lib.addDays(day, 7); }
  return days;
}

/**
 * Lager planen: hvilke bookinger som skal opprettes, og hvilke som må hoppes over.
 * existing: { slotOwner: Map<slotId, tittel>, seriesDays: Map<seriesId, Set<dag>>, closures: [{fieldId, parts, start, end, reason}] }
 * lib: { atLocal, addDays, weekdayOf, slotIds, overlaps, partsOverlap }
 * Gir én oppføring per rad: { line, value, errors, seriesId, create: [booking], skipped: [{day, reason}], already }
 */
export function planTrainings(normalized, existing, today, lib) {
  const taken = new Map(existing.slotOwner);
  const out = [];
  for (const r of normalized) {
    if (r.errors.length) { out.push({ ...r, create: [], skipped: [], already: 0 }); continue; }
    const v = r.value;
    const seriesId = seriesIdFor(v);
    const done = existing.seriesDays.get(seriesId) ?? new Set();
    const create = [];
    const skipped = [];
    let already = 0;
    for (const day of occurrenceDays(v, today, lib)) {
      if (done.has(day)) { already++; continue; }
      const start = lib.atLocal(day, v.from);
      const end = v.to === '24:00' ? lib.atLocal(lib.addDays(day, 1), '00:00') : lib.atLocal(day, v.to);
      const closed = existing.closures.find((c) => c.fieldId === v.fieldId && lib.overlaps(c.start, c.end, start, end) && lib.partsOverlap(c.parts?.length ? c.parts : v.parts, v.parts));
      if (closed) { skipped.push({ day, reason: `banen er stengt (${closed.reason})` }); continue; }
      const ids = lib.slotIds(v.fieldId, v.parts, start, end);
      const clash = ids.find((id) => taken.has(id));
      if (clash) { skipped.push({ day, reason: `opptatt av ${taken.get(clash)}` }); continue; }
      for (const id of ids) taken.set(id, v.title);
      create.push({
        slotIds: ids,
        booking: {
          fieldId: v.fieldId, parts: v.parts, teamId: v.teamId, title: v.title, kind: v.kind, source: 'manual', status: 'confirmed',
          start, end, day, lockerRooms: [], note: v.note, seriesId, externalId: null, conflictReason: null, createdBy: null,
        },
      });
    }
    out.push({ ...r, seriesId, create, skipped, already });
  }
  return out;
}

const DAY_NAMES = ['Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag', 'Søndag'];

/** Leselig rapport, én linje per rad pluss det som ble hoppet over. */
export function describeTrainings(plan) {
  const n = (f) => plan.reduce((s, p) => s + f(p), 0);
  const lines = [`Treningstider: ${plan.length} rader, ${n((p) => p.create.length)} nye bookinger, ${n((p) => p.already)} finnes fra før, ${n((p) => p.skipped.length)} hoppes over, ${plan.filter((p) => p.errors.length).length} rader med feil`];
  for (const p of plan) {
    const where = typeof p.line === 'number' ? `linje ${p.line}` : p.line;
    if (p.errors.length) { lines.push(`  ! ${where}: ${p.errors.join('; ')}`); continue; }
    const v = p.value;
    const head = `${DAY_NAMES[v.weekday]} ${v.from}–${v.to} ${v.fieldName}: ${v.title}`;
    if (p.create.length) lines.push(`  + ${head} (${p.create.length} ganger, ${p.create[0].booking.day} – ${p.create[p.create.length - 1].booking.day})`);
    else if (!p.skipped.length) lines.push(`  = ${head} (${p.already ? 'finnes fra før' : 'ingen datoer igjen i perioden'})`);
    if (p.skipped.length) {
      const reasons = [...new Set(p.skipped.map((s) => s.reason))];
      lines.push(`  ~ ${head}: hopper over ${p.skipped.length} dato(er): ${reasons.join('; ')}`);
    }
  }
  return lines.join('\n');
}
