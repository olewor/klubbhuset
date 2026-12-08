// Logikk for å importere baner og lag til en klubb: lese filer, sjekke verdier og finne ut
// hva som skal opprettes eller endres. Ingen Firebase her, så alt kan testes uten database.
// Brukes av scripts/import-setup.mjs. Tester: scripts/lib/setup.test.mjs.

const FIELD_KEYS = {
  id: 'id',
  navn: 'name', name: 'name', bane: 'name',
  deler: 'parts', parts: 'parts', seksjoner: 'parts',
  kampnavn: 'matchNames', kampnavnfotballno: 'matchNames', matchnames: 'matchNames', navnifotballno: 'matchNames',
  favoritt: 'favorite', favorite: 'favorite',
  gruppe: 'group', group: 'group', type: 'group', underlag: 'group',
  ibruk: 'active', aktiv: 'active', active: 'active',
  rekkefolge: 'order', order: 'order',
  utleie: 'rental', rental: 'rental',
  eksterne: 'externalBooking', eksternbooking: 'externalBooking', externalbooking: 'externalBooking', eksternelag: 'externalBooking',
};

const TEAM_KEYS = {
  id: 'id',
  navn: 'name', name: 'name', lag: 'name',
  gruppe: 'group', group: 'group',
  fargegruppe: 'colorGroup', colorgroup: 'colorGroup', farge: 'colorGroup',
  kalenderlenke: 'icalUrl', icalurl: 'icalUrl', ical: 'icalUrl',
  holdav: 'matchBlockMinutes', holdavmin: 'matchBlockMinutes', holdavminutter: 'matchBlockMinutes', matchblockminutes: 'matchBlockMinutes', kamplengde: 'matchBlockMinutes',
  foravspark: 'warmupMinutes', foravsparkmin: 'warmupMinutes', foravsparkminutter: 'warmupMinutes', warmupminutes: 'warmupMinutes', oppvarming: 'warmupMinutes',
  kampdeler: 'matchParts', matchparts: 'matchParts', hjemmekamperbruker: 'matchParts',
  aktiv: 'active', active: 'active', ibruk: 'active',
  rekkefolge: 'order', order: 'order',
  ekstern: 'external', external: 'external', eksterntlag: 'external',
  klubb: 'org', org: 'org',
};

/** Lager id av et navn, som i appen: «Kunstgress - HBK Banen» → «kunstgress-hbk-banen». */
export function slug(s) {
  return String(s).toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
}

const headerKey = (h) => slug(h).replace(/-/g, '');

/**
 * Leser CSV fra Excel/Numbers/Google Sheets. Skilletegn (; , eller tab) finnes fra første linje.
 * Gir én rad per linje som objekt med overskriftene som nøkler. Tomme linjer hoppes over.
 */
export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!head) return [];
  return body.map((r, i) => {
    const o = { _line: i + 2 };
    head.forEach((h, j) => { o[h.trim()] = (r[j] ?? '').trim(); });
    return o;
  });
}

/** Gjør om en rad (fra CSV eller JSON) til felter med faste navn. Ukjente kolonner gir feil. */
function mapKeys(row, keys, what) {
  const out = {};
  const errors = [];
  for (const [k, v] of Object.entries(row)) {
    if (k === '_line') continue;
    const key = keys[headerKey(k)];
    if (!key) { errors.push(`ukjent kolonne «${k}» for ${what}`); continue; }
    if (v === '' || v === null || v === undefined) continue; // tom celle = ikke oppgitt
    out[key] = v;
  }
  return { out, errors };
}

function bool(v, name, errors) {
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['ja', 'j', 'x', 'true', '1', 'yes', 'y'].includes(s)) return true;
  if (['nei', 'n', 'false', '0', 'no', '-'].includes(s)) return false;
  errors.push(`${name} må være ja eller nei, ikke «${v}»`);
  return undefined;
}

function int(v, name, min, max, errors) {
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  if (!Number.isInteger(n) || n < min || n > max) { errors.push(`${name} må være et heltall fra ${min} til ${max}, ikke «${v}»`); return undefined; }
  return n;
}

function list(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v).split(/[|,]/).map((x) => x.trim()).filter(Boolean);
}

const PART_WORDS = { hel: [], hele: [], 'halv a': [0, 2], 'halv b': [1, 3], kvart: [0], 'kvart a': [0], 'kvart a øvre': [0] };

function matchParts(v, errors) {
  if (Array.isArray(v)) {
    if (v.every((x) => Number.isInteger(x) && x >= 0 && x <= 3)) return [...new Set(v)].sort();
    errors.push(`kampdeler må være tall fra 0 til 3, ikke «${JSON.stringify(v)}»`);
    return undefined;
  }
  const s = String(v).trim().toLowerCase();
  if (s in PART_WORDS) return PART_WORDS[s];
  const nums = s.split(/[|, ]+/).filter(Boolean).map(Number);
  if (nums.length && nums.every((x) => Number.isInteger(x) && x >= 0 && x <= 3)) return [...new Set(nums)].sort();
  errors.push(`kampdeler må være «hel», «halv a», «halv b», «kvart» eller tall som «0,2», ikke «${v}»`);
  return undefined;
}

/** Sjekker og gjør om én bane-rad. Gir bare feltene som faktisk er oppgitt. */
export function normalizeField(row) {
  const { out, errors } = mapKeys(row, FIELD_KEYS, 'baner');
  const v = {};
  if (out.id !== undefined) v.id = slug(out.id);
  if (out.name !== undefined) v.name = String(out.name).trim();
  if (!v.name) errors.push('mangler navn');
  if (out.parts !== undefined) {
    const p = int(out.parts, 'deler', 1, 4, errors);
    if (p !== undefined && ![1, 2, 4].includes(p)) errors.push(`deler må være 1, 2 eller 4, ikke ${p}`);
    else if (p !== undefined) v.parts = p;
  }
  if (out.matchNames !== undefined) v.matchNames = list(out.matchNames);
  if (out.group !== undefined) v.group = String(out.group).trim();
  if (out.favorite !== undefined) v.favorite = bool(out.favorite, 'favoritt', errors);
  if (out.active !== undefined) v.active = bool(out.active, 'i bruk', errors);
  if (out.externalBooking !== undefined) v.externalBooking = bool(out.externalBooking, 'eksterne', errors);
  // Utleie med prispakker kan bare oppgis i JSON (se LESMEG.md), ikke i CSV.
  if (out.rental !== undefined) {
    if (typeof out.rental !== 'object' || out.rental === null || typeof out.rental.enabled !== 'boolean') errors.push('utleie må være et objekt med «enabled»');
    else v.rental = out.rental;
  }
  if (out.order !== undefined) v.order = int(out.order, 'rekkefølge', -100000, 100000, errors);
  return { value: v, errors, line: row._line };
}

/** Sjekker og gjør om én lag-rad. Gir bare feltene som faktisk er oppgitt. */
export function normalizeTeam(row) {
  const { out, errors } = mapKeys(row, TEAM_KEYS, 'lag');
  const v = {};
  if (out.id !== undefined) v.id = slug(out.id);
  if (out.name !== undefined) v.name = String(out.name).trim();
  if (!v.name) errors.push('mangler navn');
  if (out.group !== undefined) v.group = String(out.group).trim();
  if (out.colorGroup !== undefined) v.colorGroup = String(out.colorGroup).trim();
  if (out.icalUrl !== undefined) {
    v.icalUrl = String(out.icalUrl).trim();
    if (v.icalUrl && !/^(https?|webcal):\/\//i.test(v.icalUrl)) errors.push(`kalenderlenken må starte med https:// eller webcal://, ikke «${v.icalUrl}»`);
  }
  if (out.matchBlockMinutes !== undefined) v.matchBlockMinutes = int(out.matchBlockMinutes, 'hold av (min)', 15, 360, errors);
  if (out.warmupMinutes !== undefined) v.warmupMinutes = int(out.warmupMinutes, 'før avspark (min)', 0, 120, errors);
  if (out.matchParts !== undefined) v.matchParts = matchParts(out.matchParts, errors);
  if (out.active !== undefined) v.active = bool(out.active, 'aktiv', errors);
  if (out.external !== undefined) v.external = bool(out.external, 'ekstern', errors);
  if (out.org !== undefined) {
    v.org = String(out.org).trim();
    if (v.org.length > 120) errors.push('klubbnavnet er for langt (maks 120 tegn)');
  }
  if (out.order !== undefined) v.order = int(out.order, 'rekkefølge', -100000, 100000, errors);
  return { value: v, errors, line: row._line };
}

const FIELD_DEFAULTS = { group: '', matchNames: [], active: true, favorite: false };
const TEAM_DEFAULTS = { group: '', colorGroup: '', icalUrl: '', matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], active: true };

const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Finner ut hva som skal gjøres med hver rad mot det som finnes i klubben.
 * existing: [{ id, data }]. rows: resultat fra normalizeField/normalizeTeam.
 * Rader kobles til det som finnes på id, ellers på navn (uten forskjell på store og små bokstaver).
 * Ingenting slettes. Felter som ikke er oppgitt, beholdes som de er.
 * Gir [{ op: 'create'|'update'|'same'|'error', id, name, data, changes, errors, line }].
 */
export function planCollection(kind, existing, rows) {
  const isField = kind === 'field';
  const defaults = isField ? FIELD_DEFAULTS : TEAM_DEFAULTS;
  const byId = new Map(existing.map((e) => [e.id, e]));
  const byName = new Map(existing.map((e) => [norm(e.data.name), e]));
  const usedIds = new Set(existing.map((e) => e.id));
  const seenNames = new Map();
  let nextOrder = Math.max(0, ...existing.map((e) => Number(e.data.order) || 0));
  const out = [];

  for (const r of rows) {
    const v = r.value;
    const base = { name: v.name ?? '(uten navn)', line: r.line };
    if (r.errors.length) { out.push({ ...base, op: 'error', errors: r.errors }); continue; }
    const key = norm(v.name);
    if (seenNames.has(key)) { out.push({ ...base, op: 'error', errors: [`samme navn som linje ${seenNames.get(key)}`] }); continue; }
    seenNames.set(key, r.line);

    const hit = (v.id && byId.get(v.id)) || byName.get(key);
    const { id: _ignored, ...fields } = v;
    if (!hit) {
      if (isField && fields.parts === undefined) { out.push({ ...base, op: 'error', errors: ['ny bane mangler deler (1, 2 eller 4)'] }); continue; }
      let id = v.id || slug(v.name);
      if (usedIds.has(id)) { let i = 2; while (usedIds.has(`${id}-${i}`)) i++; id = `${id}-${i}`; }
      usedIds.add(id);
      const data = { ...defaults, ...fields, order: fields.order ?? ++nextOrder };
      out.push({ ...base, op: 'create', id, data });
      continue;
    }
    if (isField && fields.parts !== undefined && fields.parts !== hit.data.parts) {
      out.push({ ...base, op: 'error', id: hit.id, errors: [`kan ikke endre deler fra ${hit.data.parts} til ${fields.parts} på en bane som finnes (eksisterende bookinger ville blitt feil). Lag en ny bane i stedet.`] });
      continue;
    }
    // Samme navn med annen skrivemåte (store/små bokstaver, mellomrom) regnes ikke som ny navn.
    if (norm(hit.data.name) === key) delete fields.name;
    const changes = {};
    for (const [k, val] of Object.entries(fields)) {
      if (!same(hit.data[k] ?? defaults[k], val)) changes[k] = { from: hit.data[k], to: val };
    }
    const data = Object.fromEntries(Object.entries(changes).map(([k, c]) => [k, c.to]));
    out.push({ ...base, name: hit.data.name, op: Object.keys(changes).length ? 'update' : 'same', id: hit.id, data, changes });
  }
  return out;
}

/** Leser en oppsettfil i JSON: { fields: [...], teams: [...] } (begge valgfrie). */
export function parseSetupJson(text) {
  const j = JSON.parse(text.replace(/^﻿/, ''));
  const rows = (a, what) => {
    if (a === undefined) return [];
    if (!Array.isArray(a)) throw new Error(`«${what}» må være en liste`);
    return a.map((x, i) => ({ ...x, _line: `${what}[${i}]` }));
  };
  return { fields: rows(j.fields, 'fields'), teams: rows(j.teams, 'teams'), groupColors: groupColorsOf(j.groupColors) };
}

/** «groupColors» i oppsettfilen: { teams: { 'A-lag': 'morkgronn' }, fields: { … } }. Gir null når den mangler. */
function groupColorsOf(g) {
  if (g === undefined) return null;
  if (!g || typeof g !== 'object' || Array.isArray(g)) throw new Error('«groupColors» må være et objekt med «teams» og/eller «fields»');
  const out = {};
  for (const [k, v] of Object.entries(g)) {
    if (k !== 'teams' && k !== 'fields') throw new Error(`ukjent nøkkel «${k}» i «groupColors» (bruk «teams» og «fields»)`);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`«groupColors.${k}» må være et objekt`);
    for (const [name, color] of Object.entries(v)) if (typeof color !== 'string') throw new Error(`fargen for «${name}» må være tekst`);
    out[k] = { ...v };
  }
  return out;
}

/**
 * Hva som endres i klubbens gruppefarger. Valg i filen legges oppå det klubben har fra før.
 * paletteKeys: gyldige fargenøkler. Gir { next, changes, errors }.
 */
export function planGroupColors(current, wanted, paletteKeys) {
  const next = { teams: { ...(current?.teams ?? {}) }, fields: { ...(current?.fields ?? {}) } };
  const changes = [];
  const errors = [];
  for (const kind of ['teams', 'fields']) {
    for (const [name, color] of Object.entries(wanted?.[kind] ?? {})) {
      if (!paletteKeys.includes(color)) { errors.push(`ukjent farge «${color}» for «${name}». Gyldige: ${paletteKeys.join(', ')}`); continue; }
      if (next[kind][name] !== color) changes.push(`${kind === 'teams' ? 'Lag' : 'Baner'}: ${name} → ${color}`);
      next[kind][name] = color;
    }
  }
  return { next, changes, errors };
}

/** Gjør om det som finnes i klubben til samme format som en oppsettfil (til --export). */
export function toSetupJson(fields, teams, groupColors) {
  const sorted = (a) => [...a].sort((x, y) => (x.data.order ?? 0) - (y.data.order ?? 0) || x.data.name.localeCompare(y.data.name, 'nb'));
  return {
    ...(groupColors ? { groupColors } : {}),
    fields: sorted(fields).map(({ id, data: d }) => ({ id, name: d.name, group: d.group ?? '', parts: d.parts, matchNames: d.matchNames ?? [], favorite: !!d.favorite, active: d.active !== false, ...(d.externalBooking ? { externalBooking: true } : {}), ...(d.rental ? { rental: d.rental } : {}) })),
    teams: sorted(teams).map(({ id, data: d }) => ({
      id, name: d.name, group: d.group ?? '', colorGroup: d.colorGroup ?? '', icalUrl: d.icalUrl ?? '', matchBlockMinutes: d.matchBlockMinutes, warmupMinutes: d.warmupMinutes, matchParts: d.matchParts ?? [], active: d.active !== false,
      ...(d.external ? { external: true, ...(d.org ? { org: d.org } : {}) } : {}),
    })),
  };
}

const show = (v) => (Array.isArray(v) ? (v.length ? v.join(', ') : '–') : v === undefined || v === '' ? '–' : String(v));

/** Leselig rapport over planen, én linje per rad. */
export function describePlan(title, plan) {
  const count = (op) => plan.filter((p) => p.op === op).length;
  const lines = [`${title}: ${count('create')} nye, ${count('update')} endres, ${count('same')} uendret, ${count('error')} med feil`];
  for (const p of plan) {
    if (p.op === 'create') lines.push(`  + ${p.name}  (id ${p.id})`);
    if (p.op === 'update') lines.push(`  ~ ${p.name}: ${Object.entries(p.changes).map(([k, c]) => `${k} ${show(c.from)} → ${show(c.to)}`).join('; ')}`);
    if (p.op === 'error') lines.push(`  ! ${p.name} (${typeof p.line === 'number' ? `linje ${p.line}` : p.line}): ${p.errors.join('; ')}`);
  }
  return lines.join('\n');
}
