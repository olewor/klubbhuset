// Enkel iCalendar-leser og -skriver (RFC 5545), nok til kampkalendere fra
// fotball.no og til kalenderlenkene appen selv tilbyr.

import { fromOslo } from './time';

export interface IcalEvent {
  uid: string;
  summary: string;
  location: string;
  description: string;
  start: number;
  end: number | null;
  allDay: boolean;
  cancelled: boolean;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function unescapeText(v: string): string {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function parseLine(line: string): Prop | null {
  // Navn og parametre står før første kolon som ikke er inni anførselstegn.
  let inQuote = false;
  let idx = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return null;
  const head = line.slice(0, idx);
  const value = line.slice(idx + 1);
  const [name, ...rawParams] = head.split(';');
  const params: Record<string, string> = {};
  for (const rp of rawParams) {
    const eq = rp.indexOf('=');
    if (eq > 0) params[rp.slice(0, eq).toUpperCase()] = rp.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

/** Tolker DTSTART/DTEND. Tider uten sone og med TZID=Europe/Oslo regnes som norsk tid. */
export function parseIcalDate(prop: Prop): { ms: number; allDay: boolean } {
  const v = prop.value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly || prop.params.VALUE === 'DATE') {
    const m = dateOnly ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) throw new Error(`Ugyldig dato: ${v}`);
    return { ms: fromOslo(+m[1], +m[2], +m[3]), allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) throw new Error(`Ugyldig tidspunkt: ${v}`);
  const [, y, mo, d, h, mi, s, z] = m;
  if (z) return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0)), allDay: false };
  const tzid = prop.params.TZID;
  if (tzid && !/oslo|europe\/(oslo|copenhagen|stockholm|berlin|paris|amsterdam)|w\. europe/i.test(tzid)) {
    // Andre soner er ikke forventet fra fotball.no. Vi antar likevel norsk tid,
    // men det er bedre enn å miste kampen.
  }
  return { ms: fromOslo(+y, +mo, +d, +h, +mi), allDay: false };
}

function parseDuration(v: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const [, d, h, mi, s] = m;
  return (((+(d ?? 0) * 24 + +(h ?? 0)) * 60 + +(mi ?? 0)) * 60 + +(s ?? 0)) * 1000;
}

export function parseIcal(text: string): IcalEvent[] {
  const events: IcalEvent[] = [];
  let cur: Partial<IcalEvent> & { durationMs?: number | null } | null = null;
  for (const raw of unfold(text)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (line === 'BEGIN:VEVENT') {
      cur = { summary: '', location: '', description: '', cancelled: false, end: null, allDay: false };
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur && cur.uid && typeof cur.start === 'number') {
        let end = cur.end ?? null;
        if (end === null && cur.durationMs) end = cur.start + cur.durationMs;
        events.push({
          uid: cur.uid,
          summary: cur.summary ?? '',
          location: cur.location ?? '',
          description: cur.description ?? '',
          start: cur.start,
          end,
          allDay: !!cur.allDay,
          cancelled: !!cur.cancelled,
        });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const prop = parseLine(line);
    if (!prop) continue;
    try {
      switch (prop.name) {
        case 'UID':
          cur.uid = prop.value.trim();
          break;
        case 'SUMMARY':
          cur.summary = unescapeText(prop.value).trim();
          break;
        case 'LOCATION':
          cur.location = unescapeText(prop.value).trim();
          break;
        case 'DESCRIPTION':
          cur.description = unescapeText(prop.value).trim();
          break;
        case 'STATUS':
          cur.cancelled = prop.value.trim().toUpperCase() === 'CANCELLED';
          break;
        case 'DTSTART': {
          const r = parseIcalDate(prop);
          cur.start = r.ms;
          cur.allDay = r.allDay;
          break;
        }
        case 'DTEND':
          cur.end = parseIcalDate(prop).ms;
          break;
        case 'DURATION':
          cur.durationMs = parseDuration(prop.value);
          break;
      }
    } catch {
      // Hopp over felt vi ikke forstår, resten av hendelsen kan fortsatt brukes.
    }
  }
  return events;
}

// ---------- Skriving ----------

function escapeText(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function fold(line: string): string {
  // Bryt linjer slik at ingen er over 75 byte (UTF-8), uten å dele et tegn.
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
      limit = 75;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export interface IcalOutEvent {
  uid: string;
  start: number;
  end: number;
  summary: string;
  location?: string;
  description?: string;
  updatedAt?: number;
}

export function buildIcal(calName: string, events: IcalOutEvent[], now = Date.now()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Klubbhuset//Banebooking//NO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calName)}`,
    'X-WR-TIMEZONE:Europe/Oslo',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${utcStamp(e.updatedAt ?? now)}`,
      `DTSTART:${utcStamp(e.start)}`,
      `DTEND:${utcStamp(e.end)}`,
      `SUMMARY:${escapeText(e.summary)}`,
    );
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
