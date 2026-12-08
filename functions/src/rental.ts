// Utleie: hvem som helst kan be om å leie et rom eller en bane som klubben leier ut.
// Forespørselen lagres med kontaktinfo (bare baneansvarlig kan lese den). Når baneansvarlig
// godkjenner, opprettes en vanlig booking, så tiden blir opptatt i kalenderen.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import {
  db, REGION, requireAdmin, requireAuth, requireString, adminUids, getClub, getField, writeLog,
} from './core';
import { createOne, closureConflict } from './bookings';
import { notify, sendMail } from './notify';
import type { Booking, RentalRequest } from './shared/model';
import { BLOCKING_STATUSES, RENTAL_KEEP_DAYS } from './shared/model';
import { rentalPrice, validateRental, formatKr } from './shared/rental';
import { validateRange, overlaps, displayOrder } from './shared/slots';
import { addDays, osloDay, formatDayShort, formatRange } from './shared/time';

const requests = (c: string) => db.collection(`clubs/${c}/rentalRequests`);

interface RequestInput {
  clubId: string;
  fieldId: string;
  start: number;
  end: number;
  name: string;
  email: string;
  phone?: string;
  organization?: string;
  purpose: string;
  acceptTerms: boolean;
}

export const rentalRequest = onCall<RequestInput>({ region: REGION }, async (req) => {
  const d = req.data ?? ({} as RequestInput);
  const clubId = requireString(d.clubId, 'klubb');
  const fieldId = requireString(d.fieldId, 'rom');
  const errors = validateRental(d);
  if (errors.length) throw new HttpsError('invalid-argument', errors.join(' '));
  try { validateRange(d.start, d.end); } catch (e) { throw new HttpsError('invalid-argument', (e as Error).message); }
  if (d.start < Date.now()) throw new HttpsError('invalid-argument', 'Tidspunktet har allerede vært.');
  if (d.start > Date.now() + 400 * 86400e3) throw new HttpsError('invalid-argument', 'Du kan bare be om leie for det neste året.');

  const [club, field] = await Promise.all([getClub(clubId), getField(clubId, fieldId)]);
  if (!field.active || !field.rental?.enabled) throw new HttpsError('failed-precondition', 'Dette lokalet leies ikke ut.');
  if (!club.rental?.terms) throw new HttpsError('failed-precondition', 'Klubben har ikke lagt inn leievilkår ennå.');

  // Sjekk at tiden er ledig nå. Den holdes ikke av før klubben har godkjent.
  const busy = await db.collection(`clubs/${clubId}/bookings`).where('fieldId', '==', fieldId).where('day', '==', osloDay(d.start)).get();
  if (busy.docs.some((b) => { const x = b.data() as Booking; return BLOCKING_STATUSES.includes(x.status) && overlaps(x.start, x.end, d.start, d.end); })) {
    throw new HttpsError('already-exists', 'Lokalet er opptatt på dette tidspunktet. Velg en annen tid.');
  }
  if (await closureConflict(clubId, fieldId, displayOrder(field.parts), d.start, d.end)) {
    throw new HttpsError('failed-precondition', 'Lokalet er stengt på dette tidspunktet.');
  }

  const now = Date.now();
  const day = osloDay(d.start);
  const r: RentalRequest = {
    fieldId, start: d.start, end: d.end, day,
    name: d.name.trim(), email: d.email.trim().toLowerCase(), purpose: d.purpose.trim(),
    price: rentalPrice(field.rental, d.start, d.end),
    termsVersion: club.rental.updatedAt ?? null,
    status: 'new', deleteAfter: addDays(day, RENTAL_KEEP_DAYS), createdAt: now, updatedAt: now,
  };
  if (d.phone?.trim()) r.phone = d.phone.trim();
  if (d.organization?.trim()) r.organization = d.organization.trim();
  const ref = await requests(clubId).add(r);

  const when = `${formatDayShort(day)} ${formatRange(d.start, d.end)}`;
  await notify(await adminUids(clubId), {
    clubId, title: 'Ny forespørsel om leie', email: true, link: `/c/${clubId}/admin?fane=utleie`,
    body: `${r.organization ?? r.name} vil leie ${field.name} ${when}: ${r.purpose.slice(0, 120)}`,
  });
  await sendMail(r.email, `${club.shortName ?? club.name}: vi har fått forespørselen din`,
    `Hei ${r.name}!\n\nVi har fått forespørselen om å leie ${field.name} ${when}.${r.price !== null ? ` Prisoverslag: ${formatKr(r.price)}.` : ''}\n\nTiden er ikke bekreftet før du får svar fra oss.\n\nHilsen ${club.name}`);
  return { id: ref.id };
});

/** Baneansvarlig godkjenner (booker tiden) eller avslår, og leietaker får svar på e-post. */
export const reviewRental = onCall<{ clubId: string; requestId: string; approve: boolean; reply?: string }>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data?.clubId, 'klubb');
  const id = requireString(req.data?.requestId, 'forespørsel');
  await requireAdmin(clubId, me.uid);
  const reply = typeof req.data?.reply === 'string' ? req.data.reply.trim().slice(0, 2000) : '';
  const ref = requests(clubId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke forespørselen.');
  const r = snap.data() as RentalRequest;
  if (r.status !== 'new') throw new HttpsError('failed-precondition', 'Forespørselen er allerede behandlet.');
  const [club, field] = await Promise.all([getClub(clubId), getField(clubId, r.fieldId)]);

  let bookingId: string | undefined;
  if (req.data.approve) {
    bookingId = await createOne(clubId, field, {
      fieldId: r.fieldId, parts: displayOrder(field.parts), teamId: null,
      title: `Utleie: ${r.organization ?? r.name}`, kind: 'event', source: 'manual', status: 'confirmed',
      start: r.start, end: r.end, day: r.day, lockerRooms: [], note: r.purpose.slice(0, 500), createdBy: me.uid,
    });
  }
  await ref.update({
    status: req.data.approve ? 'approved' : 'declined', handledBy: me.uid, updatedAt: Date.now(),
    ...(reply ? { reply } : {}), ...(bookingId ? { bookingId } : {}),
  });
  const when = `${formatDayShort(r.day)} ${formatRange(r.start, r.end)}`;
  await writeLog(clubId, { action: req.data.approve ? 'rental-approved' : 'rental-declined', by: me.uid, bookingId, text: `Utleie ${field.name} ${when}` });
  const terms = club.rental?.contractUrl ? `\n\nLeievilkår og kontrakt: ${club.rental.contractUrl}` : club.rental?.terms ? `\n\nLeievilkår:\n${club.rental.terms}` : '';
  const sent = await sendMail(r.email,
    `${club.shortName ?? club.name}: ${req.data.approve ? 'leien er bekreftet' : 'svar på forespørsel om leie'}`,
    req.data.approve
      ? `Hei ${r.name}!\n\nDu har fått leie ${field.name} ${when}.${r.price !== null ? ` Pris: ${formatKr(r.price)}.` : ''}${reply ? `\n\n${reply}` : ''}${terms}\n\nHilsen ${club.name}`
      : `Hei ${r.name}!\n\nDessverre kan vi ikke leie ut ${field.name} ${when}.${reply ? `\n\n${reply}` : ''}\n\nHilsen ${club.name}`);
  return { bookingId: bookingId ?? null, emailed: sent };
});
