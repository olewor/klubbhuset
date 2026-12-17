// Samkjøring til bortekamper. Bortekampene hentes fra lagets kalender på fotball.no (samme synk som
// hjemmekampene). Foreldre tilbyr eller ber om plass med bare fornavn, uten innlogging.
import type { EpochMs } from './model';
import type { IcalEvent } from './ical';
import { matchField } from './fixtures';
import type { Field } from './model';
import { addDays, osloDay } from './time';

/** Hvor langt frem bortekamper hentes */
export const AWAY_HORIZON_DAYS = 60;
export const RIDES_DAILY_LIMIT = 300;
export const RIDE_MAX_SEATS = 8;

/** clubs/{clubId}/awayMatches/{id}: offentlig, bare kampinfo */
export interface AwayMatch {
  teamId: string;
  title: string;
  location: string;
  kickoff: EpochMs;
  day: string;
  /** YYYY-MM-DD: ryddes etter denne dagen */
  deleteAfter: string;
  updatedAt: EpochMs;
}

export type RideKind = 'offer' | 'need';
export const RIDE_KIND_LABEL: Record<RideKind, string> = { offer: 'Kan kjøre', need: 'Trenger plass' };

/** clubs/{clubId}/rides/{id}: offentlig, bare fornavn */
export interface Ride {
  matchId: string;
  teamId: string;
  kind: RideKind;
  name: string;
  /** Ledige plasser (offer) eller hvor mange som trenger plass (need) */
  seats: number;
  note: string;
  kickoff: EpochMs;
  deleteAfter: string;
  /** Hash av koden som lar personen fjerne innlegget sitt */
  tokenHash: string;
  createdAt: EpochMs;
}

export interface PlannedAway { externalId: string; title: string; location: string; kickoff: EpochMs }

/** Kampene i kalenderen som ikke spilles på klubbens egne baner. */
export function planAwayMatches(events: IcalEvent[], fields: Array<{ id: string; field: Field }>, opts: { now: number; horizonDays?: number }): PlannedAway[] {
  const horizon = opts.now + (opts.horizonDays ?? AWAY_HORIZON_DAYS) * 86400000;
  return events
    .filter((ev) => !ev.cancelled && !ev.allDay && ev.start >= opts.now && ev.start <= horizon)
    .filter((ev) => (ev.location ?? '').trim() !== '' && !matchField(ev.location, fields))
    .map((ev) => ({ externalId: ev.uid, title: ev.summary || 'Bortekamp', location: ev.location.trim(), kickoff: ev.start }));
}

export function awayMatchId(teamId: string, externalId: string): string {
  let h = 5381;
  for (let i = 0; i < externalId.length; i++) h = ((h * 33) ^ externalId.charCodeAt(i)) >>> 0;
  return `away_${teamId}_${externalId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30)}_${h.toString(36)}`;
}

export function toAwayMatch(teamId: string, m: PlannedAway, now: number): AwayMatch {
  const day = osloDay(m.kickoff);
  return { teamId, title: m.title.slice(0, 120), location: m.location.slice(0, 200), kickoff: m.kickoff, day, deleteAfter: addDays(day, 1), updatedAt: now };
}

const CONTACT_RE = /@|\d[\d\s]{6,}\d/;

/** Sjekker et innlegg. Bare fornavn, og ingen telefonnummer eller e-post (siden er åpen). */
export function parseRide(d: Record<string, unknown>): { value?: Pick<Ride, 'kind' | 'name' | 'seats' | 'note'>; errors: string[] } {
  const errors: string[] = [];
  const kind = d.kind === 'offer' || d.kind === 'need' ? d.kind : null;
  if (!kind) errors.push('Velg om du kan kjøre eller trenger plass.');
  const name = typeof d.name === 'string' ? d.name.trim().replace(/\s+/g, ' ') : '';
  if (!name) errors.push('Skriv fornavnet ditt.');
  else if (name.length > 30 || name.split(' ').length > 2 || /\d|@/.test(name)) errors.push('Skriv bare fornavnet.');
  const seats = Number(d.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > RIDE_MAX_SEATS) errors.push(`Antall plasser må være mellom 1 og ${RIDE_MAX_SEATS}.`);
  const note = typeof d.note === 'string' ? d.note.trim() : '';
  if (note.length > 120) errors.push('Kommentaren kan være høyst 120 tegn.');
  if (CONTACT_RE.test(note)) errors.push('Ikke skriv telefonnummer eller e-post. Alle med lenken kan se siden.');
  if (errors.length || !kind) return { errors };
  return { value: { kind, name, seats, note }, errors };
}

/** Oppsummering per kamp: plasser som tilbys og hvor mange som trenger plass. */
export function rideSummary(rides: Array<Pick<Ride, 'kind' | 'seats'>>): { offered: number; needed: number } {
  return rides.reduce((s, r) => r.kind === 'offer' ? { ...s, offered: s.offered + r.seats } : { ...s, needed: s.needed + r.seats }, { offered: 0, needed: 0 });
}
