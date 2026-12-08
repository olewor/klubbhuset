import { __store as store, __notify as notify } from './fake-firestore.js';
import { spotsLeft, validateSignup, keepDays } from '@shared/dugnad';
import { rentalPrice, validateRental, optionPrice, optionErrors, withDiscount, splitByDay } from '@shared/rental';
import { demoUserKey } from './fake-auth.js';
import { addDays, osloDay } from '@shared/time';
import { displayOrder, partsOverlap } from '@shared/slots';

const bump = (m, k, by) => { const o = { ...(m ?? {}) }; const n = (o[k] ?? 0) + by; if (n > 0) o[k] = n; else delete o[k]; return o; };
const fail = (message) => { const e = new Error(message); e.code = 'functions/failed-precondition'; throw e; };
const handlers = {
  acceptInvites: () => ({ clubs: [] }),
  createBooking: (d) => {
    const id = `demo${Date.now()}`;
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(new Date(d.start));
    // Eksterne lag kan bare søke om baner som er åpnet for dem, og må alltid godkjennes (som functions/src/bookings.ts).
    const team = d.teamId ? store.get(`clubs/${d.clubId}/teams/${d.teamId}`) : null;
    const external = !!team?.external && demoUserKey() !== 'admin';
    if (external && !store.get(`clubs/${d.clubId}/fields/${d.fieldId}`)?.externalBooking) fail('Denne banen kan ikke bookes av eksterne lag.');
    const status = external ? 'pending' : 'confirmed';
    store.set(`clubs/${d.clubId}/bookings/${id}`, { ...d, title: d.title || team?.name || 'G14', kind: d.kind || 'training', source: 'manual', status, day, lockerRooms: [], createdAt: Date.now(), updatedAt: Date.now() });
    notify();
    return { status, results: [{ day, bookingId: id }] };
  },
  // Endre tid for én booking (som functions/src/bookings.ts moveBooking). Resten av serien røres ikke.
  moveBooking: (d) => {
    const p = `clubs/${d.clubId}/bookings/${d.bookingId}`;
    const b = store.get(p);
    const day = osloDay(d.start);
    const fieldId = d.fieldId || b.fieldId;
    for (const [k, o] of store) {
      if (!k.startsWith(`clubs/${d.clubId}/bookings/`) || k === p || o.fieldId !== fieldId || !['confirmed', 'pending'].includes(o.status)) continue;
      if (o.start < d.end && o.end > d.start && partsOverlap(o.parts, d.parts ?? b.parts)) fail(`Opptatt: ${o.title}.`);
    }
    const status = b.status === 'pending' ? 'pending' : 'confirmed';
    store.set(p, { ...b, fieldId, parts: d.parts ?? b.parts, start: d.start, end: d.end, day, status, conflictReason: null,
      ...(b.seriesId && !b.seriesDay && b.day !== day ? { seriesDay: b.day } : {}), updatedAt: Date.now() });
    notify();
    return { status };
  },
  cancelBooking: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), status: 'cancelled' }); notify(); return { released: 1 }; },
  reviewBooking: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), status: d.approve ? 'confirmed' : 'rejected' }); notify(); return { count: 1 }; },
  updateBookingInfo: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), lockerRooms: d.lockerRooms }); notify(); return { ok: true }; },
  // Påmelding uten innlogging, som Cloud Function dugnadSignup (functions/src/dugnads.ts).
  dugnadSignup: (d) => {
    const errors = validateSignup(d);
    if (errors.length) fail(errors.join(' '));
    const p = `clubs/${d.clubId}/dugnads/${d.dugnadId}`;
    const dug = store.get(p);
    if (!dug) fail('Fant ikke dugnaden.');
    if (!d.attended && spotsLeft(dug, d.role, d.teamId) < 1) fail('Det er dessverre fullt. Velg en annen oppgave.');
    const id = `s${Date.now()}`;
    store.set(`clubs/${d.clubId}/dugnadSignups/${id}`, { dugnadId: d.dugnadId, day: dug.day, teamId: d.teamId, role: d.role, name: d.name.trim(), tokenHash: d.attended ? '' : 'demo',
      deleteAfter: addDays(dug.day, keepDays(store.get(`clubs/${d.clubId}`))), createdAt: Date.now(), ...(d.attended ? { attended: true } : {}) });
    store.set(p, { ...dug, taken: bump(dug.taken, d.role, 1), takenByTeam: bump(dug.takenByTeam, d.teamId, 1) });
    notify();
    return { signupId: id, token: 'demo' };
  },
  dugnadCancel: (d) => {
    const sp = `clubs/${d.clubId}/dugnadSignups/${d.signupId}`;
    const s = store.get(sp);
    if (!s) return { ok: true };
    store.delete(sp);
    const p = `clubs/${d.clubId}/dugnads/${s.dugnadId}`;
    const dug = store.get(p);
    if (dug) store.set(p, { ...dug, taken: bump(dug.taken, s.role, -1), takenByTeam: bump(dug.takenByTeam, s.teamId, -1) });
    notify();
    return { ok: true };
  },
  // Utleie, som functions/src/rental.ts (uten e-post).
  rentalRequest: (d) => {
    const errors = validateRental(d);
    if (errors.length) fail(errors.join(' '));
    const f = store.get(`clubs/${d.clubId}/fields/${d.fieldId}`);
    const club = store.get(`clubs/${d.clubId}`);
    const id = `r${Date.now()}`;
    const day = osloDay(d.start);
    const option = f?.rental?.options?.find((o) => o.id === d.optionId);
    if (f?.rental?.options?.length && !option) fail('Velg en prispakke.');
    if (option) { const e = optionErrors(option, day, osloDay(Date.now())); if (e.length) fail(e.join(' ')); }
    const member = d.member === true && !!club.rental?.memberDiscount;
    const base = option ? optionPrice(option, d.start, d.end) : rentalPrice(f?.rental, d.start, d.end);
    store.set(`clubs/${d.clubId}/rentalRequests/${id}`, { fieldId: d.fieldId, start: d.start, end: d.end, day, name: d.name, email: d.email, ...(d.phone ? { phone: d.phone } : {}), ...(d.organization ? { organization: d.organization } : {}),
      purpose: d.purpose, price: base === null ? null : withDiscount(base, member ? club.rental.memberDiscount : 0), ...(option ? { option: option.label } : {}), ...(member ? { member: true } : {}),
      termsVersion: 1, status: 'new', deleteAfter: addDays(day, 90), createdAt: Date.now(), updatedAt: Date.now() });
    notify();
    return { id };
  },
  reviewRental: (d) => {
    const p = `clubs/${d.clubId}/rentalRequests/${d.requestId}`;
    const r = store.get(p);
    const bookingIds = [];
    if (d.approve) {
      const f = store.get(`clubs/${d.clubId}/fields/${r.fieldId}`);
      // Én booking per dag, som i functions/src/rental.ts.
      for (const seg of splitByDay(r.start, r.end)) {
        const id = `demo${Date.now()}-${bookingIds.length}`;
        bookingIds.push(id);
        store.set(`clubs/${d.clubId}/bookings/${id}`, { fieldId: r.fieldId, parts: displayOrder(f.parts), teamId: null, title: `Utleie: ${r.organization ?? r.name}`, kind: 'event', source: 'manual', status: 'confirmed',
          start: seg.start, end: seg.end, day: seg.day, lockerRooms: [], note: r.purpose, createdAt: Date.now(), updatedAt: Date.now() });
      }
    }
    store.set(p, { ...r, status: d.approve ? 'approved' : 'declined', ...(d.reply ? { reply: d.reply } : {}), ...(bookingIds.length ? { bookingIds } : {}), updatedAt: Date.now() });
    notify();
    return { bookingIds, emailed: false };
  },
  syncMatchesNow: () => ({ lastRunAt: Date.now(), ok: true, teams: 4, events: 38, created: 0, updated: 1, removed: 0, conflicts: 0, errors: [] }),
};
export const getFunctions = () => ({});
export const connectFunctionsEmulator = () => {};
export const httpsCallable = (_f, name) => async (data) => ({ data: handlers[name](data) });
