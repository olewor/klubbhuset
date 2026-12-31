// Booking: opprette (enkelt eller ukentlig serie), frigi, godkjenne/avslå og flytte konflikter.
// All skriving av bookinger skjer her, slik at reglene for dobbeltbooking alltid gjelder.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import {
  db, paths, REGION, requireAuth, requireString, requireMember, requireAdmin,
  canManageTeam, getClub, getField, getTeam, bookingSlotRefs, writeLog,
  teamLeaderUids, adminUids,
} from './core';
import { notify } from './notify';
import type { Booking, BookingKind, BookingStatus, Closure, Field } from './shared/model';
import { BLOCKING_STATUSES, MAX_SERIES_OCCURRENCES } from './shared/model';
import { normalizeParts, validateRange, overlaps, partsOverlap, partsLabel, partsLabelLower, floorSlot, MAX_BOOKING_MS } from './shared/slots';
import { isLockedDay, lockMessage } from './shared/allocation';
import { osloDay, osloTime, addDays, atLocal, dayStart, formatDayShort, formatRange } from './shared/time';
import { track } from './appStats';

interface CreateInput {
  clubId: string;
  fieldId: string;
  parts?: number[];
  start: number;
  end: number;
  teamId?: string | null;
  title?: string;
  kind?: BookingKind;
  note?: string;
  /** Antall ekstra uker bookingen skal gjentas (0 = bare denne) */
  repeatWeeks?: number;
}

interface OccurrenceResult {
  day: string;
  bookingId?: string;
  error?: string;
}

export async function closureConflict(clubId: string, fieldId: string, parts: number[], start: number, end: number): Promise<Closure | null> {
  const snap = await paths.closures(clubId).where('fieldId', '==', fieldId).where('end', '>', start).get();
  for (const d of snap.docs) {
    const c = d.data() as Closure;
    const cParts = c.parts?.length ? c.parts : parts;
    if (overlaps(c.start, c.end, start, end) && partsOverlap(cParts, parts)) return c;
  }
  return null;
}

/** Oppretter én booking og låser lukene i én transaksjon. Kaster feil ved konflikt. */
export async function createOne(clubId: string, field: Field, data: Omit<Booking, 'createdAt' | 'updatedAt'>): Promise<string> {
  const closure = await closureConflict(clubId, data.fieldId, data.parts, data.start, data.end);
  if (closure) throw new HttpsError('failed-precondition', `Banen er stengt: ${closure.reason}`);

  const ref = paths.bookings(clubId).doc();
  const slotRefs = bookingSlotRefs(clubId, data);
  await db.runTransaction(async (tx) => {
    const slots = await tx.getAll(...slotRefs);
    const taken = slots.find((s) => s.exists);
    if (taken) {
      const other = await tx.get(paths.booking(clubId, taken.get('bookingId')));
      const o = other.data() as Booking | undefined;
      const what = o ? `${o.title} ${formatRange(o.start, o.end)}` : 'en annen booking';
      throw new HttpsError('already-exists', `Opptatt: ${what} (${partsLabel(field.parts, o?.parts ?? [])}).`);
    }
    const now = Date.now();
    tx.create(ref, { ...data, createdAt: now, updatedAt: now });
    for (const s of slotRefs) tx.create(s, { bookingId: ref.id, start: data.start });
  });
  // En sperring kan ha blitt lagt inn mens vi booket. Sjekk igjen og trekk tilbake i så fall.
  const late = await closureConflict(clubId, data.fieldId, data.parts, data.start, data.end);
  if (late) {
    await releaseBooking(clubId, ref.id, 'cancelled', 'system', `Banen er stengt: ${late.reason}`);
    throw new HttpsError('failed-precondition', `Banen er stengt: ${late.reason}`);
  }
  return ref.id;
}

export const createBooking = onCall<CreateInput>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const d = req.data;
  const clubId = requireString(d.clubId, 'klubb');
  const fieldId = requireString(d.fieldId, 'bane');
  const member = await requireMember(clubId, me.uid);
  const club = await getClub(clubId);
  const field = await getField(clubId, fieldId);
  if (!field.active) throw new HttpsError('failed-precondition', 'Banen er ikke i bruk.');

  const teamId = d.teamId ?? null;
  if (!canManageTeam(member, teamId)) {
    throw new HttpsError('permission-denied', teamId ? 'Du kan bare booke for dine egne lag.' : 'Bare baneansvarlig kan booke uten lag.');
  }
  const team = teamId ? await getTeam(clubId, teamId) : null;

  let parts: number[];
  try {
    parts = normalizeParts(field.parts, d.parts);
    validateRange(d.start, d.end);
  } catch (e) {
    throw new HttpsError('invalid-argument', (e as Error).message);
  }
  const day = osloDay(d.start);
  if (osloDay(d.end - 1) !== day) throw new HttpsError('invalid-argument', 'En booking må starte og slutte samme dag.');
  if (d.start < floorSlot(Date.now())) throw new HttpsError('invalid-argument', 'Tiden har allerede vært.');
  if (team && !team.active) throw new HttpsError('failed-precondition', 'Laget er ikke aktivt.');
  const lock = member.role === 'admin' ? null : club.bookingLock ?? null;
  // Eksterne lag kan bare søke om baner klubben har åpnet for dem, og må alltid godkjennes.
  const external = !!team?.external && member.role !== 'admin';
  if (external && !field.externalBooking) throw new HttpsError('permission-denied', `${field.name} kan ikke bookes av eksterne lag.`);

  const kind: BookingKind = d.kind === 'event' ? 'event' : d.kind === 'match' && member.role === 'admin' ? 'match' : 'training';
  const title = (d.title?.trim() || team?.name || 'Booking').slice(0, 80);
  const status = member.role === 'admin' || (club.bookingMode === 'direct' && !external) ? 'confirmed' : 'pending';
  const repeatRaw = Number(d.repeatWeeks ?? 0);
  const repeat = Number.isFinite(repeatRaw) ? Math.max(0, Math.min(MAX_SERIES_OCCURRENCES - 1, Math.floor(repeatRaw))) : 0;
  const seriesId = repeat > 0 ? paths.bookings(clubId).doc().id : null;
  const startHHMM = osloTime(d.start);
  const endHHMM = osloTime(d.end);

  const results: OccurrenceResult[] = [];
  for (let i = 0; i <= repeat; i++) {
    const occDay = addDays(day, 7 * i);
    // Regn ut på nytt for hver uke, slik at klokkeslettet holder seg over sommertid-skiftet.
    const start = i === 0 ? d.start : atLocal(occDay, startHHMM);
    const end = i === 0 ? d.end : endHHMM === '00:00' ? atLocal(addDays(occDay, 1), '00:00') : atLocal(occDay, endHHMM);
    try {
      if (lock && isLockedDay(lock, occDay)) throw new HttpsError('failed-precondition', lockMessage(lock));
      const id = await createOne(clubId, field, {
        fieldId, parts, teamId, title, kind, source: 'manual', status,
        start, end, day: occDay, lockerRooms: [], note: d.note?.slice(0, 500) ?? '',
        seriesId, externalId: null, conflictReason: null, createdBy: me.uid,
      });
      results.push({ day: occDay, bookingId: id });
    } catch (e) {
      if (i === 0 && repeat === 0) throw e;
      results.push({ day: occDay, error: e instanceof HttpsError ? e.message : 'Ukjent feil' });
    }
  }

  const ok = results.filter((r) => r.bookingId);
  if (ok.length === 0) throw new HttpsError('already-exists', results[0]?.error ?? 'Kunne ikke booke.');

  const label = `${title}, ${field.name} ${partsLabelLower(field.parts, parts)}, ${formatDayShort(day)} ${formatRange(d.start, d.end)}`;
  await writeLog(clubId, {
    action: status === 'pending' ? 'request' : 'create',
    by: me.uid,
    bookingId: ok[0].bookingId,
    text: `${member.name || me.email} ${status === 'pending' ? 'ba om' : 'booket'} ${label}${repeat ? ` (${ok.length} uker)` : ''}`,
  });
  if (status === 'pending') {
    await notify(await adminUids(clubId), {
      clubId,
      title: 'Ny forespørsel',
      body: `${label}${repeat ? ` · ${ok.length} uker` : ''}`,
      bookingId: ok[0].bookingId,
      link: `/c/${clubId}/admin`,
    });
  }
  await track(clubId, 'booking');
  return { status, results };
});

interface CancelInput {
  clubId: string;
  bookingId: string;
  /** Frigi også resten av serien fra og med denne */
  series?: boolean;
}

export async function releaseBooking(clubId: string, bookingId: string, newStatus: 'cancelled' | 'rejected', by: string, reason?: string) {
  const ref = paths.booking(clubId, bookingId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke bookingen.');
    const b = snap.data() as Booking;
    if (!['confirmed', 'pending', 'conflict'].includes(b.status)) return b;
    const slotRefs = bookingSlotRefs(clubId, b);
    const slots = slotRefs.length ? await tx.getAll(...slotRefs) : [];
    for (const s of slots) if (s.exists && s.get('bookingId') === bookingId) tx.delete(s.ref);
    tx.update(ref, { status: newStatus, updatedAt: Date.now(), conflictReason: reason ?? b.conflictReason ?? null, cancelledBy: by });
    return b;
  });
}

export const cancelBooking = onCall<CancelInput>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  const bookingId = requireString(req.data.bookingId, 'booking');
  const member = await requireMember(clubId, me.uid);
  const snap = await paths.booking(clubId, bookingId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke bookingen.');
  const b = snap.data() as Booking;
  if (!canManageTeam(member, b.teamId)) throw new HttpsError('permission-denied', 'Du kan bare frigi tider for dine egne lag.');
  if (b.source === 'fiks' && b.status !== 'conflict' && member.role !== 'admin') {
    throw new HttpsError('failed-precondition', 'Kamper fra fotball.no endres i FIKS, ikke her.');
  }

  const ids = [bookingId];
  if (req.data.series && b.seriesId) {
    const rest = await paths.bookings(clubId).where('seriesId', '==', b.seriesId).where('start', '>', b.start).get();
    rest.docs.forEach((d) => {
      const s = d.get('status');
      if (s !== 'cancelled' && s !== 'rejected') ids.push(d.id);
    });
  }
  for (const id of ids) await releaseBooking(clubId, id, 'cancelled', me.uid);

  const field = await getField(clubId, b.fieldId);
  // En tid som har vært: laget melder fra om at den ikke ble brukt (teller ikke i banebruken).
  const unused = b.end <= Date.now();
  const what = `${b.title}, ${field.name}, ${formatDayShort(b.day)} ${formatRange(b.start, b.end)}`;
  await writeLog(clubId, {
    action: unused ? 'unused' : 'cancel',
    by: me.uid,
    bookingId,
    text: unused
      ? `${member.name || me.email} meldte at ${what} ikke ble brukt`
      : `${member.name || me.email} frigjorde ${what}${ids.length > 1 ? ` og ${ids.length - 1} til i serien` : ''}`,
  });
  const team = b.teamId ? await getTeam(clubId, b.teamId).catch(() => null) : null;
  if (team?.external && member.role !== 'admin') {
    await notify(await adminUids(clubId), {
      clubId, bookingId, link: `/c/${clubId}/admin?fane=banebruk`,
      title: unused ? 'Tid ikke brukt' : 'Tid frigitt',
      body: `${team.org ? `${team.org}: ` : ''}${what}${unused ? ' ble ikke brukt.' : ' er frigitt.'}`,
    });
  }
  return { released: ids.length };
});

interface ReviewInput {
  clubId: string;
  bookingId: string;
  approve: boolean;
  reason?: string;
  /** Gjelder hele serien bookingen er en del av */
  series?: boolean;
}

export const reviewBooking = onCall<ReviewInput>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  const bookingId = requireString(req.data.bookingId, 'booking');
  const admin = await requireAdmin(clubId, me.uid);
  const first = await paths.booking(clubId, bookingId).get();
  if (!first.exists) throw new HttpsError('not-found', 'Fant ikke bookingen.');
  const b = first.data() as Booking;

  let docs = [first];
  if (req.data.series && b.seriesId) {
    const s = await paths.bookings(clubId).where('seriesId', '==', b.seriesId).where('status', '==', 'pending').get();
    docs = s.docs;
  }
  let count = 0;
  for (const d of docs) {
    if (d.get('status') !== 'pending') continue;
    if (req.data.approve) {
      const ok = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(d.ref);
        const fb = fresh.data() as Booking | undefined;
        if (!fb || fb.status !== 'pending') return false;
        const slots = await tx.getAll(...bookingSlotRefs(clubId, fb));
        if (slots.some((s) => !s.exists || s.get('bookingId') !== d.id)) return false;
        tx.update(d.ref, { status: 'confirmed', updatedAt: Date.now() });
        return true;
      });
      if (!ok) continue;
    } else {
      await releaseBooking(clubId, d.id, 'rejected', me.uid, req.data.reason);
    }
    count++;
  }
  const field = await getField(clubId, b.fieldId);
  const label = `${b.title}, ${field.name}, ${formatDayShort(b.day)} ${formatRange(b.start, b.end)}${count > 1 ? ` (${count} ganger)` : ''}`;
  await writeLog(clubId, { action: req.data.approve ? 'approve' : 'reject', by: me.uid, bookingId, text: `${admin.name || me.email} ${req.data.approve ? 'godkjente' : 'avslo'} ${label}` });
  await notify(await teamLeaderUids(clubId, b.teamId), {
    clubId,
    title: req.data.approve ? 'Forespørsel godkjent' : 'Forespørsel avslått',
    body: `${label}${!req.data.approve && req.data.reason ? `. ${req.data.reason}` : ''}`,
    bookingId,
    link: `/c/${clubId}/mine`,
  });
  return { count };
});

interface MoveInput {
  clubId: string;
  bookingId: string;
  fieldId?: string;
  parts?: number[];
  start: number;
  end: number;
}

/**
 * Endrer tid (og eventuelt bane) for én booking, uten å røre resten av serien.
 * Bookingen beholder id og serie. Lukene byttes i én transaksjon, så det aldri blir dobbeltbooking.
 */
export const moveBooking = onCall<MoveInput>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const d = req.data;
  const clubId = requireString(d.clubId, 'klubb');
  const bookingId = requireString(d.bookingId, 'booking');
  const member = await requireMember(clubId, me.uid);
  const ref = paths.booking(clubId, bookingId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke bookingen.');
  const b = snap.data() as Booking;
  if (!canManageTeam(member, b.teamId)) throw new HttpsError('permission-denied', 'Du kan bare endre bookinger for dine egne lag.');
  if (b.source === 'fiks' && member.role !== 'admin') throw new HttpsError('failed-precondition', 'Kamper fra fotball.no endres i FIKS, ikke her.');
  if (!['confirmed', 'pending', 'conflict'].includes(b.status)) throw new HttpsError('failed-precondition', 'Bookingen er ikke aktiv.');
  if (b.end <= Date.now()) throw new HttpsError('failed-precondition', 'Bookingen har allerede vært.');

  const fieldId = d.fieldId || b.fieldId;
  const [club, field] = await Promise.all([getClub(clubId), getField(clubId, fieldId)]);
  if (!field.active) throw new HttpsError('failed-precondition', 'Banen er ikke i bruk.');
  const team = b.teamId ? await getTeam(clubId, b.teamId).catch(() => null) : null;
  const external = !!team?.external && member.role !== 'admin';
  if (external && !field.externalBooking) throw new HttpsError('permission-denied', `${field.name} kan ikke bookes av eksterne lag.`);
  let parts: number[];
  try {
    parts = normalizeParts(field.parts, d.parts ?? (fieldId === b.fieldId ? b.parts : undefined));
    validateRange(d.start, d.end);
  } catch (e) {
    throw new HttpsError('invalid-argument', (e as Error).message);
  }
  const day = osloDay(d.start);
  if (osloDay(d.end - 1) !== day) throw new HttpsError('invalid-argument', 'En booking må starte og slutte samme dag.');
  if (d.start < floorSlot(Date.now())) throw new HttpsError('invalid-argument', 'Tiden har allerede vært.');
  if (member.role !== 'admin' && club.bookingLock && isLockedDay(club.bookingLock, day)) {
    throw new HttpsError('failed-precondition', lockMessage(club.bookingLock));
  }
  const closure = await closureConflict(clubId, fieldId, parts, d.start, d.end);
  if (closure) throw new HttpsError('failed-precondition', `Banen er stengt: ${closure.reason}`);

  // En bekreftet tid som flyttes, må godkjennes på nytt når klubben krever godkjenning.
  const status = b.status === 'pending' ? 'pending'
    : member.role === 'admin' || (club.bookingMode === 'direct' && !external) ? 'confirmed' : 'pending';
  await applyMove(clubId, bookingId, { fieldId, parts, start: d.start, end: d.end }, status);
  const late = await closureConflict(clubId, fieldId, parts, d.start, d.end);
  if (late) {
    await releaseBooking(clubId, bookingId, 'cancelled', 'system', `Banen er stengt: ${late.reason}`);
    throw new HttpsError('failed-precondition', `Banen er stengt: ${late.reason}`);
  }

  const oldField = fieldId === b.fieldId ? field : await getField(clubId, b.fieldId);
  const from = `${formatDayShort(b.day)} ${formatRange(b.start, b.end)}${fieldId !== b.fieldId ? ` på ${oldField.name}` : ''}`;
  const to = `${formatDayShort(day)} ${formatRange(d.start, d.end)}, ${field.name} ${partsLabelLower(field.parts, parts)}`;
  await writeLog(clubId, { action: 'move', by: me.uid, bookingId, text: `${member.name || me.email} flyttet ${b.title} fra ${from} til ${to}` });
  if (status === 'pending') {
    await notify(await adminUids(clubId), { clubId, title: 'Endret tid må godkjennes', body: `${b.title}: ${to} (var ${from})`, bookingId, link: `/c/${clubId}/admin` });
  }
  await track(clubId, 'flytting');
  return { status };
});

/**
 * Bytter lukene for én booking til ny tid/bane i én transaksjon. Kaster «already-exists» hvis noe er opptatt.
 * Brukes av moveBooking og moveSeries.
 */
async function applyMove(clubId: string, bookingId: string, next: { fieldId: string; parts: number[]; start: number; end: number }, status: BookingStatus) {
  const ref = paths.booking(clubId, bookingId);
  const day = osloDay(next.start);
  const newRefs = bookingSlotRefs(clubId, next);
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    const fb = fresh.data() as Booking | undefined;
    if (!fb || !['confirmed', 'pending', 'conflict'].includes(fb.status)) throw new HttpsError('failed-precondition', 'Bookingen er ikke aktiv lenger.');
    const newSnaps = await tx.getAll(...newRefs);
    const clash = newSnaps.find((x) => x.exists && x.get('bookingId') !== bookingId);
    if (clash) {
      const other = (await tx.get(paths.booking(clubId, clash.get('bookingId')))).data() as Booking | undefined;
      throw new HttpsError('already-exists', `Opptatt: ${other ? `${other.title} ${formatRange(other.start, other.end)}` : 'en annen booking'}.`);
    }
    const oldRefs = fb.status === 'conflict' ? [] : bookingSlotRefs(clubId, fb);
    const oldSnaps = oldRefs.length ? await tx.getAll(...oldRefs) : [];
    const keep = new Set(newRefs.map((r) => r.path));
    for (const x of oldSnaps) if (x.exists && x.get('bookingId') === bookingId && !keep.has(x.ref.path)) tx.delete(x.ref);
    for (const x of newSnaps) {
      if (x.exists) tx.update(x.ref, { start: next.start });
      else tx.create(x.ref, { bookingId, start: next.start });
    }
    const same = next.fieldId === fb.fieldId && next.start === fb.start && next.end === fb.end;
    tx.update(ref, {
      ...next, day, status, conflictReason: null, updatedAt: Date.now(),
      lockerRooms: same ? fb.lockerRooms ?? [] : [],
      ...(fb.seriesId && !fb.seriesDay && fb.day !== day ? { seriesDay: fb.day } : {}),
    });
  });
}

interface MoveSeriesInput {
  clubId: string;
  bookingId: string;
  fieldId?: string;
  parts?: number[];
  /** Ny dato for denne gangen (YYYY-MM-DD). De senere gangene flyttes like mange dager. */
  day: string;
  /** HH:MM */
  from: string;
  /** HH:MM, «24:00» = midnatt */
  to: string;
  /** Flytt de som er ledige og behold resten som før. Uten: ingenting flyttes hvis noen ganger er opptatt. */
  skipBusy?: boolean;
}

/**
 * Flytter denne og alle senere ganger i en serie til ny tid (og eventuelt bane og ukedag).
 * Først sjekkes alle gangene. Er noen opptatt, flyttes ingenting før brukeren har sagt ja til å hoppe over dem.
 */
export const moveSeries = onCall<MoveSeriesInput>({ region: REGION, timeoutSeconds: 120 }, async (req) => {
  const me = requireAuth(req);
  const d = req.data;
  const clubId = requireString(d.clubId, 'klubb');
  const bookingId = requireString(d.bookingId, 'booking');
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day ?? '') || !time.test(d.from ?? '') || !(time.test(d.to ?? '') || d.to === '24:00')) {
    throw new HttpsError('invalid-argument', 'Ugyldig dato eller tid.');
  }
  const member = await requireMember(clubId, me.uid);
  const snap = await paths.booking(clubId, bookingId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke bookingen.');
  const b = snap.data() as Booking;
  if (!b.seriesId) throw new HttpsError('failed-precondition', 'Bookingen er ikke en del av en serie.');
  if (!canManageTeam(member, b.teamId)) throw new HttpsError('permission-denied', 'Du kan bare endre bookinger for dine egne lag.');
  if (b.source === 'fiks') throw new HttpsError('failed-precondition', 'Kamper fra fotball.no endres i FIKS, ikke her.');

  const fieldId = d.fieldId || b.fieldId;
  const [club, field] = await Promise.all([getClub(clubId), getField(clubId, fieldId)]);
  if (!field.active) throw new HttpsError('failed-precondition', 'Banen er ikke i bruk.');
  const team = b.teamId ? await getTeam(clubId, b.teamId).catch(() => null) : null;
  const external = !!team?.external && member.role !== 'admin';
  if (external && !field.externalBooking) throw new HttpsError('permission-denied', `${field.name} kan ikke bookes av eksterne lag.`);
  let parts: number[];
  try {
    parts = normalizeParts(field.parts, d.parts ?? (fieldId === b.fieldId ? b.parts : undefined));
  } catch (e) {
    throw new HttpsError('invalid-argument', (e as Error).message);
  }

  // Denne og senere ganger som fortsatt er aktive. Gamle flyttede ganger følger med fra datoen de nå har.
  const all = await paths.bookings(clubId).where('seriesId', '==', b.seriesId).where('start', '>=', b.start).get();
  const items = all.docs
    .map((x) => ({ id: x.id, b: x.data() as Booking }))
    .filter((x) => ['confirmed', 'pending', 'conflict'].includes(x.b.status) && x.b.end > Date.now())
    .sort((a, c) => a.b.start - c.b.start);
  if (!items.some((x) => x.id === bookingId)) items.unshift({ id: bookingId, b });
  const shift = Math.round((dayStart(d.day) - dayStart(b.day)) / 86400000);
  const plan = items.map((x) => {
    const day = addDays(x.b.day, shift);
    const start = atLocal(day, d.from);
    const end = d.to === '24:00' ? atLocal(addDays(day, 1), '00:00') : atLocal(day, d.to);
    return { ...x, day, start, end };
  });

  // Sjekk alle først (utenfor transaksjon), så brukeren får hele listen over det som er opptatt.
  const clashes: { day: string; error: string }[] = [];
  const ids = new Set(plan.map((x) => x.id));
  for (const x of plan) {
    let error = '';
    try {
      validateRange(x.start, x.end);
    } catch (e) {
      error = (e as Error).message;
    }
    if (!error && x.start < floorSlot(Date.now())) error = 'Tiden har allerede vært.';
    if (!error && member.role !== 'admin' && club.bookingLock && isLockedDay(club.bookingLock, x.day)) error = lockMessage(club.bookingLock);
    if (!error) {
      const closure = await closureConflict(clubId, fieldId, parts, x.start, x.end);
      if (closure) error = `Banen er stengt: ${closure.reason}`;
    }
    if (!error) {
      const slots = await db.getAll(...bookingSlotRefs(clubId, { fieldId, parts, start: x.start, end: x.end }));
      const hit = slots.find((s) => s.exists && s.get('bookingId') !== x.id && !ids.has(s.get('bookingId')));
      if (hit) {
        const other = (await paths.booking(clubId, hit.get('bookingId')).get()).data() as Booking | undefined;
        error = `Opptatt: ${other ? `${other.title} ${formatRange(other.start, other.end)}` : 'en annen booking'}.`;
      }
    }
    if (error) clashes.push({ day: x.day, error });
  }
  if (clashes.length && !d.skipBusy) return { moved: 0, total: plan.length, clashes, status: null };

  const status: BookingStatus = member.role === 'admin' || (club.bookingMode === 'direct' && !external) ? 'confirmed' : 'pending';
  const busyDays = new Set(clashes.map((c) => c.day));
  const results: { day: string; bookingId?: string; error?: string }[] = clashes.map((c) => ({ ...c }));
  // Flyttes serien fremover i tid, flyttes de siste gangene først (og omvendt), så gangene ikke går i beina på hverandre.
  const order = shift < 0 ? plan : [...plan].reverse();
  for (const x of order) {
    if (busyDays.has(x.day)) continue;
    try {
      await applyMove(clubId, x.id, { fieldId, parts, start: x.start, end: x.end }, x.b.status === 'pending' ? 'pending' : status);
      results.push({ day: x.day, bookingId: x.id });
    } catch (e) {
      results.push({ day: x.day, error: (e as Error).message });
    }
  }
  const moved = results.filter((r) => r.bookingId).length;
  const what = `${b.title} fra ${formatDayShort(b.day)} ${formatRange(b.start, b.end)} til ${formatDayShort(d.day)} kl. ${d.from}–${d.to}, ${field.name} ${partsLabelLower(field.parts, parts)}`;
  await writeLog(clubId, { action: 'move-series', by: me.uid, bookingId, text: `${member.name || me.email} flyttet serien ${what} (${moved} ${moved === 1 ? 'gang' : 'ganger'}${results.length > moved ? `, ${results.length - moved} beholdt som før` : ''})` });
  if (status === 'pending' && moved) {
    await notify(await adminUids(clubId), { clubId, title: 'Flyttet serie må godkjennes', body: what, bookingId, link: `/c/${clubId}/admin` });
  }
  await track(clubId, 'flytting');
  return { moved, total: plan.length, clashes: [], status, results: results.sort((a, c) => a.day.localeCompare(c.day)) };
});

interface UpdateInput {
  clubId: string;
  bookingId: string;
  lockerRooms?: string[];
  note?: string;
}

/** Admin kan sette garderober og merknad på alle bookinger, også kamper. */
export const updateBookingInfo = onCall<UpdateInput>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  const bookingId = requireString(req.data.bookingId, 'booking');
  const member = await requireMember(clubId, me.uid);
  const ref = paths.booking(clubId, bookingId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke bookingen.');
  const b = snap.data() as Booking;
  if (!canManageTeam(member, b.teamId)) throw new HttpsError('permission-denied', 'Ingen tilgang.');
  const update: Record<string, unknown> = { updatedAt: Date.now() };
  if (Array.isArray(req.data.lockerRooms)) {
    if (member.role !== 'admin') throw new HttpsError('permission-denied', 'Bare baneansvarlig fordeler garderober.');
    update.lockerRooms = req.data.lockerRooms.filter((x) => typeof x === 'string').slice(0, 8);
  }
  if (typeof req.data.note === 'string') update.note = req.data.note.slice(0, 500);
  await ref.update(update);
  return { ok: true };
});

/**
 * Tar bort lukene til bookinger som overlapper en ny sperring, og merker dem som konflikt.
 */
export async function displaceForClosure(clubId: string, closure: Closure, closureId: string) {
  const field = await getField(clubId, closure.fieldId);
  const parts = closure.parts?.length ? closure.parts : normalizeParts(field.parts, []);
  const snap = await paths.bookings(clubId)
    .where('fieldId', '==', closure.fieldId)
    .where('start', '>', closure.start - MAX_BOOKING_MS)
    .where('start', '<', closure.end)
    .get();
  const reason = `Banen er stengt ${formatDayShort(osloDay(closure.start))}: ${closure.reason}`;
  const byTeam = new Map<string, { id: string; b: Booking }[]>();
  let moved = 0;
  for (const d of snap.docs) {
    // Les bookingen på nytt i transaksjonen, så vi ikke jobber med en utdatert kopi.
    const hit = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(d.ref);
      const b = fresh.data() as Booking | undefined;
      if (!b || !BLOCKING_STATUSES.includes(b.status)) return null;
      if (!overlaps(b.start, b.end, closure.start, closure.end) || !partsOverlap(b.parts, parts)) return null;
      const slots = await tx.getAll(...bookingSlotRefs(clubId, b));
      for (const s of slots) if (s.exists && s.get('bookingId') === d.id) tx.delete(s.ref);
      tx.update(d.ref, { status: 'conflict', conflictReason: reason, updatedAt: Date.now(), closureId });
      return b;
    });
    if (!hit) continue;
    moved++;
    const key = hit.teamId ?? '';
    byTeam.set(key, [...(byTeam.get(key) ?? []), { id: d.id, b: hit }]);
  }
  // Ett varsel per lag, ikke ett per booking.
  for (const [teamId, list] of byTeam) {
    if (!teamId) continue;
    const lines = list.slice(0, 6).map(({ b }) => `${b.title} ${formatDayShort(b.day)} ${formatRange(b.start, b.end)}`);
    await notify(await teamLeaderUids(clubId, teamId), {
      clubId,
      title: list.length === 1 ? 'Booking må flyttes' : `${list.length} bookinger må flyttes`,
      body: `${field.name}: ${reason}\n${lines.join('\n')}${list.length > 6 ? `\n… og ${list.length - 6} til` : ''}`,
      bookingId: list[0].id,
      link: `/c/${clubId}/mine`,
      email: true,
    });
  }
  await writeLog(clubId, {
    action: 'closure',
    by: closure.createdBy,
    text: `${field.name} stengt ${formatDayShort(osloDay(closure.start))} ${formatRange(closure.start, closure.end)}: ${closure.reason}. ${moved === 0 ? 'Ingen bookinger måtte flyttes.' : moved === 1 ? '1 booking må flyttes.' : `${moved} bookinger må flyttes.`}`,
  });
  return moved;
}
