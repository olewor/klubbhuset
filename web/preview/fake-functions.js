import { __store as store, __notify as notify } from './fake-firestore.js';
const handlers = {
  acceptInvites: () => ({ clubs: [] }),
  createBooking: (d) => {
    const id = `demo${Date.now()}`;
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(new Date(d.start));
    store.set(`clubs/${d.clubId}/bookings/${id}`, { ...d, title: d.title || 'G14', kind: d.kind || 'training', source: 'manual', status: 'confirmed', day, lockerRooms: [], createdAt: Date.now(), updatedAt: Date.now() });
    notify();
    return { status: 'confirmed', results: [{ day, bookingId: id }] };
  },
  cancelBooking: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), status: 'cancelled' }); notify(); return { released: 1 }; },
  reviewBooking: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), status: d.approve ? 'confirmed' : 'rejected' }); notify(); return { count: 1 }; },
  updateBookingInfo: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), lockerRooms: d.lockerRooms }); notify(); return { ok: true }; },
  syncMatchesNow: () => ({ lastRunAt: Date.now(), ok: true, teams: 4, events: 38, created: 0, updated: 1, removed: 0, conflicts: 0, errors: [] }),
};
export const getFunctions = () => ({});
export const connectFunctionsEmulator = () => {};
export const httpsCallable = (_f, name) => async (data) => ({ data: handlers[name](data) });
