// Henter kamper fra lagenes kalenderlenker på fotball.no og legger hjemmekampene inn som bookinger.
// Kjøres hver natt, og kan startes manuelt av baneansvarlig.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { closureConflict } from './bookings';
import { db, paths, REGION, requireAuth, requireString, requireAdmin, bookingSlotRefs, teamLeaderUids, adminUids, writeLog } from './core';
import { notify } from './notify';
import type { Booking, Club, Field, SyncStatus, Team } from './shared/model';
import { BLOCKING_STATUSES } from './shared/model';
import { parseIcal } from './shared/ical';
import { planMatches, matchBookingId, PlannedMatch } from './shared/fixtures';
import { awayMatchId, planAwayMatches, toAwayMatch, type AwayMatch } from './shared/rides';
import { osloDay, formatDayShort, formatRange } from './shared/time';
import { partsLabelLower } from './shared/slots';

const HORIZON_DAYS = 180;

async function fetchCalendar(url: string): Promise<string> {
  // fotball.no gir ofte «webcal://»-lenker; de hentes over https.
  const httpsUrl = url.trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https:\/\//i.test(httpsUrl)) throw new Error('Kalenderlenken må starte med https:// eller webcal://');
  const res = await fetch(httpsUrl, {
    headers: { 'User-Agent': 'Lagtid-banebooking/1.0', Accept: 'text/calendar, */*' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('Svaret var ikke en kalender');
  return text;
}

interface TeamResult {
  events: number;
  created: number;
  updated: number;
  removed: number;
  conflicts: number;
}

/** Legger inn eller oppdaterer én kamp. Bookinger som står i veien merkes som konflikt. */
async function upsertMatch(clubId: string, teamId: string, field: Field, m: PlannedMatch): Promise<{ changed: 'created' | 'updated' | null; displaced: Booking[]; displacedIds: string[] }> {
  const id = matchBookingId(teamId, m.externalId);
  const ref = paths.booking(clubId, id);
  // En kamp i en stengt periode legges inn som «må flyttes» uten å ta banen.
  const closure = await closureConflict(clubId, m.fieldId, m.parts, m.start, m.end);
  return db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    const old = cur.exists ? (cur.data() as Booking & { cancelledBy?: string | null }) : null;
    // Kamper baneansvarlig har fjernet manuelt, holdes borte.
    if (old && old.status === 'cancelled' && old.cancelledBy) return { changed: null, displaced: [], displacedIds: [] };
    const wantStatus = closure ? 'conflict' : 'confirmed';
    const same = old && old.status === wantStatus && old.fieldId === m.fieldId && old.start === m.start && old.end === m.end
      && old.parts.join(',') === m.parts.join(',') && old.title === m.title;
    if (same) return { changed: null, displaced: [], displacedIds: [] };

    const newRefs = closure ? [] : bookingSlotRefs(clubId, m);
    const oldRefs = old ? bookingSlotRefs(clubId, old) : [];
    const newSlots = newRefs.length ? await tx.getAll(...newRefs) : [];
    const oldSlots = oldRefs.length ? await tx.getAll(...oldRefs) : [];

    // Finn andre bookinger som holder luker kampen trenger.
    const otherIds = Array.from(new Set(newSlots.filter((s) => s.exists && s.get('bookingId') !== id).map((s) => s.get('bookingId') as string)));
    const otherSnaps = otherIds.length ? await tx.getAll(...otherIds.map((o) => paths.booking(clubId, o))) : [];
    const others = otherSnaps.filter((s) => s.exists).map((s) => ({ id: s.id, b: s.data() as Booking }));
    const otherSlotSnaps = [];
    for (const o of others) {
      const refs = bookingSlotRefs(clubId, o.b);
      if (refs.length) otherSlotSnaps.push(...(await tx.getAll(...refs)));
    }

    // --- Skriving ---
    const keep = new Set(newRefs.map((r) => r.path));
    for (const s of oldSlots) if (s.exists && s.get('bookingId') === id && !keep.has(s.ref.path)) tx.delete(s.ref);
    // Luker kampen selv tar over skrives under; de andre lukene til bookingen i veien frigjøres.
    for (const s of otherSlotSnaps) {
      if (s.exists && !keep.has(s.ref.path) && others.some((o) => o.id === s.get('bookingId'))) tx.delete(s.ref);
    }
    const reason = `Kamp fra fotball.no: ${m.title} ${formatRange(m.start, m.end)}`;
    for (const o of others) tx.update(paths.booking(clubId, o.id), { status: 'conflict', conflictReason: reason, updatedAt: Date.now() });
    for (const r of newRefs) tx.set(r, { bookingId: id, start: m.start });

    const now = Date.now();
    const data: Booking = {
      fieldId: m.fieldId, parts: m.parts, teamId, title: m.title, kind: 'match', source: 'fiks', status: wantStatus,
      start: m.start, end: m.end, day: osloDay(m.start), lockerRooms: old?.lockerRooms ?? [], note: old?.note ?? '',
      seriesId: null, externalId: m.externalId, conflictReason: closure ? `Banen er stengt: ${closure.reason}` : null, createdBy: null,
      createdAt: old?.createdAt ?? now, updatedAt: now,
    };
    tx.set(ref, { ...data, kickoff: m.kickoff, location: m.location });
    return { changed: old && old.status !== 'cancelled' ? 'updated' : 'created', displaced: others.map((o) => o.b), displacedIds: others.map((o) => o.id) };
  });
}

async function removeMatch(clubId: string, id: string) {
  const ref = paths.booking(clubId, id);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const b = snap.data() as Booking;
    const refs = bookingSlotRefs(clubId, b);
    const slots = refs.length ? await tx.getAll(...refs) : [];
    for (const s of slots) if (s.exists && s.get('bookingId') === id) tx.delete(s.ref);
    tx.update(ref, { status: 'cancelled', updatedAt: Date.now(), conflictReason: 'Fjernet fra kampoppsettet på fotball.no' });
  });
}

export async function syncTeam(clubId: string, teamId: string, team: Team, fields: Array<{ id: string; field: Field }>, seen: Set<string> = new Set(), opts: { away?: boolean } = {}): Promise<TeamResult> {
  const r: TeamResult = { events: 0, created: 0, updated: 0, removed: 0, conflicts: 0 };
  if (!team.icalUrl) return r;
  const text = await fetchCalendar(team.icalUrl);
  const events = parseIcal(text);
  r.events = events.length;
  const now = Date.now();
  // Kamper mellom to av klubbens egne lag står i begge lagenes kalendere. Bare den første legges inn.
  const planned = planMatches(events, team, fields, { now, horizonDays: HORIZON_DAYS }).filter((m) => !seen.has(m.externalId));
  planned.forEach((m) => seen.add(m.externalId));
  if (opts.away) await syncAwayMatches(clubId, teamId, planAwayMatches(events, fields, { now }), events.length > 0, now);
  const fieldById = new Map(fields.map((f) => [f.id, f.field]));
  const changes: string[] = [];

  for (const m of planned) {
    const field = fieldById.get(m.fieldId)!;
    const res = await upsertMatch(clubId, teamId, field, m);
    if (res.changed === 'created') r.created++;
    if (res.changed === 'updated') r.updated++;
    if (res.changed) changes.push(`${m.title}: ${formatDayShort(osloDay(m.start))} ${formatRange(m.start, m.end)}, ${field.name}`);
    for (let i = 0; i < res.displaced.length; i++) {
      const b = res.displaced[i];
      r.conflicts++;
      await notify([...(await teamLeaderUids(clubId, b.teamId)), ...(await adminUids(clubId))], {
        clubId,
        title: 'Kamp kolliderer med booking',
        body: `${m.title} er lagt på ${field.name} ${formatDayShort(osloDay(m.start))} ${formatRange(m.start, m.end)}. ${b.title} (${partsLabelLower(field.parts, b.parts)} ${formatRange(b.start, b.end)}) må flyttes.`,
        bookingId: res.displacedIds[i],
        link: `/c/${clubId}/mine`,
        email: true,
      });
    }
  }

  // Kamper som ikke lenger står i oppsettet. Hopp over hvis kalenderen var tom,
  // så en feil hos fotball.no ikke sletter hele sesongen.
  if (events.length > 0) {
    const plannedIds = new Set(planned.map((m) => matchBookingId(teamId, m.externalId)));
    const existing = await paths.bookings(clubId)
      .where('teamId', '==', teamId)
      .where('source', '==', 'fiks')
      .where('end', '>', now)
      .get();
    for (const d of existing.docs) {
      const st = d.get('status');
      if (plannedIds.has(d.id) || !(BLOCKING_STATUSES.includes(st) || st === 'conflict')) continue;
      await removeMatch(clubId, d.id);
      r.removed++;
      changes.push(`${d.get('title')} er fjernet fra kampoppsettet`);
    }
  }

  if (changes.length) {
    const leaders = await teamLeaderUids(clubId, teamId);
    await notify(leaders, {
      clubId,
      title: changes.length === 1 ? 'Endring i kampoppsettet' : `${changes.length} endringer i kampoppsettet`,
      body: changes.slice(0, 5).join('\n') + (changes.length > 5 ? `\n… og ${changes.length - 5} til` : ''),
      link: `/c/${clubId}/mine`,
    });
  }
  return r;
}

/**
 * Bortekamper til samkjøring. Skriver bare det som er nytt eller endret, så en vanlig natt koster
 * én lesing per lag. Kamper som er borte fra kalenderen, fjernes (ikke hvis kalenderen var tom).
 */
async function syncAwayMatches(clubId: string, teamId: string, planned: ReturnType<typeof planAwayMatches>, gotEvents: boolean, now: number) {
  const col = paths.club(clubId).collection('awayMatches');
  const existing = new Map((await col.where('teamId', '==', teamId).get()).docs.map((d) => [d.id, d.data() as AwayMatch]));
  const batch = db.batch();
  let n = 0;
  const keep = new Set<string>();
  for (const m of planned) {
    const id = awayMatchId(teamId, m.externalId);
    keep.add(id);
    const cur = existing.get(id);
    if (cur && cur.title === m.title && cur.location === m.location && cur.kickoff === m.kickoff) continue;
    batch.set(col.doc(id), toAwayMatch(teamId, m, now));
    n++;
  }
  for (const [id, m] of existing) {
    if (keep.has(id)) continue;
    if (m.kickoff < now || gotEvents) { batch.delete(col.doc(id)); n++; }
  }
  if (n) await batch.commit();
}

export async function syncClub(clubId: string): Promise<SyncStatus> {
  const [fieldsSnap, teamsSnap, clubSnap] = await Promise.all([paths.fields(clubId).get(), paths.teams(clubId).get(), paths.club(clubId).get()]);
  const away = (clubSnap.data() as Club | undefined)?.carpool?.enabled !== false;
  const fields = fieldsSnap.docs.map((d) => ({ id: d.id, field: d.data() as Field }));
  const status: SyncStatus = { lastRunAt: Date.now(), ok: true, teams: 0, events: 0, created: 0, updated: 0, removed: 0, conflicts: 0, errors: [] };
  const seen = new Set<string>();
  for (const t of teamsSnap.docs) {
    const team = t.data() as Team;
    if (!team.active || !team.icalUrl) continue;
    status.teams++;
    try {
      const r = await syncTeam(clubId, t.id, team, fields, seen, { away });
      status.events += r.events;
      status.created += r.created;
      status.updated += r.updated;
      status.removed += r.removed;
      status.conflicts += r.conflicts;
    } catch (e) {
      status.ok = false;
      status.errors.push(`${team.name}: ${(e as Error).message}`);
      logger.warn(`Kampsynk feilet for ${clubId}/${t.id}`, e);
    }
  }
  await paths.sync(clubId).set(status);
  if (!status.ok) {
    await notify(await adminUids(clubId), {
      clubId,
      title: 'Henting av kamper feilet',
      body: status.errors.join('\n'),
      link: `/c/${clubId}/admin`,
      email: true,
    });
  }
  if (status.created + status.updated + status.removed > 0) {
    await writeLog(clubId, { action: 'sync', by: null, text: `Kamper fra fotball.no: ${status.created} nye, ${status.updated} endret, ${status.removed} fjernet, ${status.conflicts} konflikter.` });
  }
  return status;
}

export const syncMatchesNightly = onSchedule(
  { schedule: '0 3 * * *', timeZone: 'Europe/Oslo', region: REGION, timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const clubs = await db.collection('clubs').get();
    for (const c of clubs.docs) {
      try {
        await syncClub(c.id);
      } catch (e) {
        logger.error(`Kampsynk feilet for klubb ${c.id}`, e);
      }
    }
  },
);

export const syncMatchesNow = onCall<{ clubId: string }>({ region: REGION, timeoutSeconds: 300 }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  await requireAdmin(clubId, me.uid);
  try {
    return await syncClub(clubId);
  } catch (e) {
    throw new HttpsError('internal', (e as Error).message);
  }
});
