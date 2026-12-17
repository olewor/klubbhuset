// AI-verktøy for baneansvarlig: import av lag og baner fra rotete tekst, og oppsummering av banebruk.
// Ren logikk uten Firebase. AI-svarene kontrolleres her før noe vises eller lagres.
import type { Booking, PartCount } from './model';
import { addDays, osloParts, weekdayOf, WEEKDAY_NAMES } from './time';

export const AI_IMPORT_MAX_CHARS = 20000;
export const AI_IMPORT_MAX_ROWS = 300;
/** Daglig grense for AI-verktøy når klubben bruker Lagtids nøkkel. Med egen nøkkel betaler klubben selv. */
export const AI_TOOLS_DAILY_LIMIT_PLATFORM = 20;
export const AI_TOOLS_DAILY_LIMIT_OWN = 200;

/**
 * Fjerner e-postadresser og telefonnumre før teksten sendes til AI.
 * Import av lag og baner trenger ikke personopplysninger, og de skal ikke ut av Lagtid.
 */
export function redactPersonal(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => { removed++; return '[fjernet]'; })
    .replace(/(?<![\d])(?:\+|00)?(?:47[\s.-]?)?(?:\d[\s.-]?){7}\d(?![\d])/g, (m) => {
      // Årstall og klokkeslett er ikke telefonnumre: krev minst 8 sifre.
      if (m.replace(/\D/g, '').length < 8) return m;
      removed++;
      return '[fjernet]';
    });
  return { text: out, removed };
}

// ---------------- Import ----------------

export type ImportKind = 'teams' | 'fields';

export interface ImportTeam {
  name: string;
  group: string;
  external: boolean;
  org: string;
}

export interface ImportField {
  name: string;
  group: string;
  parts: PartCount;
}

export const IMPORT_SCHEMA: Record<ImportKind, Record<string, unknown>> = {
  teams: {
    type: 'object',
    additionalProperties: false,
    required: ['rows', 'note'],
    properties: {
      note: { type: 'string', description: 'Kort merknad på norsk om noe var uklart eller ble hoppet over. Tom hvis alt var greit.' },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'group', 'external', 'org'],
          properties: {
            name: { type: 'string', description: 'Lagnavn slik klubben bruker det, f.eks. «G14» eller «Damer A». Ikke personnavn.' },
            group: { type: 'string', description: '«Barn», «Ungdom», «Voksen» eller tom' },
            external: { type: 'boolean', description: 'true hvis laget hører til en annen klubb' },
            org: { type: 'string', description: 'Klubben et eksternt lag hører til, ellers tom' },
          },
        },
      },
    },
  },
  fields: {
    type: 'object',
    additionalProperties: false,
    required: ['rows', 'note'],
    properties: {
      note: { type: 'string', description: 'Kort merknad på norsk om noe var uklart eller ble hoppet over. Tom hvis alt var greit.' },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'group', 'parts'],
          properties: {
            name: { type: 'string', description: 'Navn på bane eller rom, f.eks. «Kunstgress 1» eller «Klubbhuset»' },
            group: { type: 'string', description: '«Kunstgress», «Gress», «Hall», «Rom» eller tom' },
            parts: { type: 'integer', description: '4 hvis banen kan deles i kvarte, 2 i halve, 1 hvis bare hel (rom og små baner)' },
          },
        },
      },
    },
  },
};

export const IMPORT_SYSTEM: Record<ImportKind, string> = {
  teams: `Du hjelper en idrettsklubb å legge inn lagene sine i bookingsystemet Lagtid.
Du får tekst klippet fra et regneark, en e-post eller en nettside. Finn lagene og gi én rad per lag.
- Bruk lagnavnet slik det står (f.eks. «G2012», «J14», «Damer A»). Lag ingen nye lag som ikke står i teksten.
- Slå sammen dubletter. Hopp over overskrifter, summer og personer.
- Gruppe: «Barn» (til og med 12 år), «Ungdom» (13–19 år), «Voksen», eller tom hvis du ikke kan se det.
- Eksternt lag er et lag fra en annen klubb som leier tid. Sett org til klubben.
- Ignorer navn på personer, e-post og telefonnumre.`,
  fields: `Du hjelper en idrettsklubb å legge inn banene og rommene sine i bookingsystemet Lagtid.
Du får tekst klippet fra et regneark, en e-post eller en nettside. Finn banene og rommene og gi én rad per bane eller rom.
- Bruk navnet slik det står. Lag ingen baner som ikke står i teksten. Slå sammen dubletter.
- Deler: 4 for fullstore fotballbaner (hel, halv, kvart), 2 for baner som deles i to, 1 for små baner, haller uten deling og rom. Er du usikker, bruk 4 for 11er-baner og 1 for resten.
- Gruppe: «Kunstgress», «Gress», «Hall», «Rom» eller tom.
- Ignorer navn på personer, e-post og telefonnumre.`,
};

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const key = (s: string) => s.toLocaleLowerCase('nb').replace(/[\s–—-]+/g, ' ').trim();

export interface ImportResult<T> {
  rows: (T & { exists: boolean })[];
  note: string;
}

/** Kontrollerer AI-svaret for lag: rydder felter, fjerner dubletter og merker lag som finnes fra før. */
export function cleanTeamImport(raw: unknown, existing: string[]): ImportResult<ImportTeam> {
  const r = (raw ?? {}) as { rows?: unknown[]; note?: unknown };
  const have = new Set(existing.map(key));
  const seen = new Set<string>();
  const rows: ImportResult<ImportTeam>['rows'] = [];
  for (const x of (Array.isArray(r.rows) ? r.rows : []).slice(0, AI_IMPORT_MAX_ROWS)) {
    const o = (x ?? {}) as Record<string, unknown>;
    const name = clean(o.name, 60);
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    const group = ['Barn', 'Ungdom', 'Voksen'].includes(clean(o.group, 20)) ? clean(o.group, 20) : '';
    const external = o.external === true;
    rows.push({ name, group, external, org: external ? clean(o.org, 120) : '', exists: have.has(key(name)) });
  }
  return { rows, note: clean(r.note, 500) };
}

/** Kontrollerer AI-svaret for baner. */
export function cleanFieldImport(raw: unknown, existing: string[]): ImportResult<ImportField> {
  const r = (raw ?? {}) as { rows?: unknown[]; note?: unknown };
  const have = new Set(existing.map(key));
  const seen = new Set<string>();
  const rows: ImportResult<ImportField>['rows'] = [];
  for (const x of (Array.isArray(r.rows) ? r.rows : []).slice(0, AI_IMPORT_MAX_ROWS)) {
    const o = (x ?? {}) as Record<string, unknown>;
    const name = clean(o.name, 60);
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    const parts = ([1, 2, 4] as const).includes(o.parts as PartCount) ? (o.parts as PartCount) : 1;
    rows.push({ name, group: clean(o.group, 30), parts, exists: have.has(key(name)) });
  }
  return { rows, note: clean(r.note, 500) };
}

// ---------------- Belegg (banebruk) ----------------

export interface FieldOccupancy {
  fieldId: string;
  name: string;
  /** Andel av tilgjengelig banetid som er booket, 0–1 */
  share: number;
  bookedHours: number;
  availableHours: number;
  /** Andel per ukedag (0 = mandag) */
  byWeekday: number[];
  /** Andel per time på døgnet (indeks = time), bare innenfor åpningstiden */
  byHour: number[];
}

export interface OccupancyInput {
  bookings: Pick<Booking, 'fieldId' | 'parts' | 'start' | 'end' | 'day' | 'status'>[];
  fields: { id: string; name: string; parts: PartCount }[];
  from: string;
  to: string;
  /** Åpningstid i kalenderen, f.eks. 15–22 */
  startHour: number;
  endHour: number;
}

/**
 * Belegg per bane: hvor stor del av banen er booket innenfor åpningstiden, per ukedag og per time.
 * Teller bekreftede bookinger (trening, kamp, arrangement), regnet i banedeler per time.
 */
export function occupancy(inp: OccupancyInput): FieldOccupancy[] {
  const days: string[] = [];
  for (let d = inp.from; d <= inp.to && days.length < 400; d = addDays(d, 1)) days.push(d);
  const daysPerWeekday = Array(7).fill(0) as number[];
  for (const d of days) daysPerWeekday[weekdayOf(d)]++;
  const hours = Math.max(0, inp.endHour - inp.startHour);
  const res: FieldOccupancy[] = [];
  for (const f of inp.fields) {
    // booked[weekday][hour] = banedel-timer
    const booked = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    for (const b of inp.bookings) {
      if (b.fieldId !== f.id || b.status !== 'confirmed' || b.day < inp.from || b.day > inp.to) continue;
      const share = Math.min(1, (b.parts.length || f.parts) / f.parts);
      // Gå gjennom bookingen i kvarter, så tider som 17:30–19:00 telles riktig.
      for (let t = b.start; t < b.end; t += 15 * 60e3) {
        const p = osloParts(t);
        if (p.hour < inp.startHour || p.hour >= inp.endHour) continue;
        const wd = weekdayOf(`${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`);
        booked[wd][p.hour] += share * Math.min(15 * 60e3, b.end - t) / 3600e3;
      }
    }
    const availWd = daysPerWeekday.map((n) => n * hours);
    const bookedWd = booked.map((h) => h.reduce((a, b) => a + b, 0));
    const byHour = Array(24).fill(0) as number[];
    const totalDays = days.length;
    for (let h = inp.startHour; h < inp.endHour; h++) {
      const sum = booked.reduce((a, row) => a + row[h], 0);
      byHour[h] = totalDays ? Math.min(1, sum / totalDays) : 0;
    }
    const bookedHours = bookedWd.reduce((a, b) => a + b, 0);
    const availableHours = availWd.reduce((a, b) => a + b, 0);
    res.push({
      fieldId: f.id,
      name: f.name,
      share: availableHours ? Math.min(1, bookedHours / availableHours) : 0,
      bookedHours: Math.round(bookedHours * 10) / 10,
      availableHours,
      byWeekday: availWd.map((a, i) => (a ? Math.min(1, bookedWd[i] / a) : 0)),
      byHour,
    });
  }
  return res;
}

const pct = (x: number) => Math.round(x * 100);

/** Kompakt grunnlag til AI-oppsummeringen. Bare banenavn, lagnavn og tall, ingen personer. */
export function usageSummaryInput(occ: FieldOccupancy[], teams: { name: string; sessions: number; fieldHours: number }[], startHour: number, endHour: number, from: string, to: string) {
  return {
    periode: { fra: from, til: to, åpningstid: `${startHour}–${endHour}` },
    baner: occ.map((o) => ({
      bane: o.name,
      belegg_prosent: pct(o.share),
      bookede_banetimer: o.bookedHours,
      per_ukedag_prosent: Object.fromEntries(o.byWeekday.map((v, i) => [WEEKDAY_NAMES[i], pct(v)])),
      per_time_prosent: Object.fromEntries(o.byHour.map((v, h) => [h, v]).filter(([h]) => (h as number) >= startHour && (h as number) < endHour).map(([h, v]) => [`${h}`, pct(v as number)])),
    })),
    lag: teams.slice(0, 150).map((t) => ({ lag: t.name, økter: t.sessions, banetimer: Math.round(t.fieldHours * 10) / 10 })),
  };
}

export const USAGE_SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'points'],
  properties: {
    summary: { type: 'string', description: 'To til tre setninger på norsk (bokmål) med det viktigste.' },
    points: {
      type: 'array',
      description: '3–6 korte punkter: hvilke baner som står tomme og når, når det er trangest, og konkrete forslag.',
      items: { type: 'string' },
    },
  },
};

export const USAGE_SUMMARY_SYSTEM = `Du hjelper baneansvarlig i en idrettsklubb å forstå hvordan banene brukes.
Du får belegg i prosent per bane, per ukedag og per time i åpningstiden, og antall økter per lag.
Skriv kort og konkret på norsk (bokmål), uten fagord. Si hvilke baner og tider som står mest tomme,
når det er trangest, og gi ett eller to konkrete forslag (f.eks. flytte lag til en ledig bane eller tid).
Bruk bare tallene du får. Ikke finn på årsaker eller lag.`;

export function cleanUsageSummary(raw: unknown): { summary: string; points: string[] } {
  const r = (raw ?? {}) as { summary?: unknown; points?: unknown };
  return {
    summary: clean(r.summary, 800),
    points: (Array.isArray(r.points) ? r.points : []).map((p) => clean(p, 300)).filter(Boolean).slice(0, 8),
  };
}
