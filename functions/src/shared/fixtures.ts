// Gjør om kamper fra fotball.no-kalenderen til bookinger på klubbens baner.
// En kamp regnes som hjemmekamp når «sted» passer med et av banens kampnavn.

import { IcalEvent } from './ical';
import { Field, Team } from './model';
import { ceilSlot, floorSlot, normalizeParts } from './slots';

export interface PlannedMatch {
  externalId: string;
  fieldId: string;
  parts: number[];
  start: number;
  end: number;
  kickoff: number;
  title: string;
  location: string;
}

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9æøå]+/g, ' ')
    .trim();
}

/** Finner banen som passer best med kampens sted. Lengste treff vinner. */
export function matchField(
  location: string,
  fields: Array<{ id: string; field: Field }>,
): { id: string; field: Field } | null {
  const loc = ` ${normalizeName(location)} `;
  if (!loc.trim()) return null;
  let best: { id: string; field: Field; len: number } | null = null;
  for (const f of fields) {
    if (!f.field.active) continue;
    for (const name of f.field.matchNames ?? []) {
      const n = normalizeName(name);
      if (!n) continue;
      if (loc.includes(` ${n} `) && (!best || n.length > best.len)) {
        best = { ...f, len: n.length };
      }
    }
  }
  return best ? { id: best.id, field: best.field } : null;
}

export function planMatches(
  events: IcalEvent[],
  team: Team,
  fields: Array<{ id: string; field: Field }>,
  opts: { now: number; horizonDays: number },
): PlannedMatch[] {
  const horizon = opts.now + opts.horizonDays * 24 * 60 * 60 * 1000;
  const out: PlannedMatch[] = [];
  for (const ev of events) {
    if (ev.cancelled || ev.allDay) continue;
    if (ev.start < opts.now - 6 * 60 * 60 * 1000 || ev.start > horizon) continue;
    const hit = matchField(ev.location, fields);
    if (!hit) continue;
    const warmup = Math.max(0, Math.min(120, Number(team.warmupMinutes) || 0));
    const block = Math.max(15, Math.min(360, Number(team.matchBlockMinutes) || 120));
    const start = floorSlot(ev.start - warmup * 60000);
    const end = ceilSlot(start + block * 60000);
    let parts: number[];
    try {
      parts = normalizeParts(hit.field.parts, team.matchParts ?? []);
    } catch {
      parts = normalizeParts(hit.field.parts, []);
    }
    out.push({
      externalId: ev.uid,
      fieldId: hit.id,
      parts,
      start,
      end,
      kickoff: ev.start,
      title: ev.summary || team.name,
      location: ev.location,
    });
  }
  return out;
}

/** Stabil dokument-id for en kamp, slik at samme kamp alltid oppdaterer samme booking. */
export function matchBookingId(teamId: string, externalId: string): string {
  let h = 5381;
  for (let i = 0; i < externalId.length; i++) h = ((h * 33) ^ externalId.charCodeAt(i)) >>> 0;
  const safe = externalId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return `fiks_${teamId}_${safe}_${h.toString(36)}`;
}
