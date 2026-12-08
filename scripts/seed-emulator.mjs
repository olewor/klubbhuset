#!/usr/bin/env node
// Fyller emulatoren med en testklubb, baner, lag og noen bookinger.
//   npm run build --prefix functions
//   FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/seed-emulator.mjs deg@eksempel.no
import { createRequire } from 'node:module';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { slotIds } = require('../functions/lib/shared/slots.js');
const { atLocal, osloDay, addDays } = require('../functions/lib/shared/time.js');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Sett FIRESTORE_EMULATOR_HOST=localhost:8080. Dette skriptet skal bare kjøres mot emulatoren.');
  process.exit(1);
}
const adminEmail = (process.argv[2] ?? 'admin@example.com').toLowerCase();
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'demo-klubbhuset' });
const db = getFirestore();
const c = 'hbk';

await db.doc(`clubs/${c}`).set({
  name: 'Hønefoss BK', shortName: 'HBK', primaryColor: '#2B6E1F', logoUrl: '', bookingMode: 'direct',
  lockerRooms: ['1', '2', '3', '4', 'Dommer'], dayStartHour: 15, dayEndHour: 22, reminders: true, createdAt: Date.now(),
});
const fields = {
  kg1: { name: 'Kunstgress 1', parts: 4, order: 1, matchNames: ['AKA Arena', 'Kunstgress 1'], active: true },
  kg2: { name: 'Kunstgress 2', parts: 4, order: 2, matchNames: ['Kunstgress 2'], active: true },
  gress: { name: 'Gressbane', parts: 2, order: 3, matchNames: ['Gressbane'], active: true },
};
for (const [id, f] of Object.entries(fields)) await db.doc(`clubs/${c}/fields/${id}`).set(f);
const teams = ['G10', 'J10', 'G13', 'J13', 'G14', 'J15', 'G16', 'G17', 'A-lag'];
for (const [i, name] of teams.entries()) {
  await db.doc(`clubs/${c}/teams/${name.toLowerCase()}`).set({ name, icalUrl: '', matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], active: true, order: i + 1 });
}
await db.doc(`clubs/${c}/invites/${adminEmail}`).set({ email: adminEmail, role: 'admin', teamIds: ['g14'], name: 'Test Admin', createdAt: Date.now(), createdBy: 'seed' });

const today = osloDay(Date.now());
const day = addDays(today, 1);
const plan = [
  ['kg1', [0, 2], 'g10', 'G10', '16:00', '17:30', 'training'],
  ['kg1', [1, 3], 'j10', 'J10', '16:00', '17:30', 'training'],
  ['kg1', [0, 1, 2, 3], 'g14', 'G14', '17:30', '19:00', 'training'],
  ['kg1', [0, 1, 2, 3], 'a-lag', 'A-lag', '19:00', '21:00', 'training'],
  ['kg2', [0, 2], 'j13', 'J13', '17:00', '18:30', 'training'],
  ['kg2', [1, 3], 'g13', 'G13', '17:00', '18:30', 'training'],
  ['kg2', [0, 1, 2, 3], 'g16', 'G16 – Jevnaker', '18:30', '20:30', 'match'],
];
for (const [fieldId, parts, teamId, title, from, to, kind] of plan) {
  const start = atLocal(day, from);
  const end = atLocal(day, to);
  const ref = db.collection(`clubs/${c}/bookings`).doc();
  const batch = db.batch();
  batch.set(ref, {
    fieldId, parts, teamId, title, kind, source: kind === 'match' ? 'fiks' : 'manual', status: 'confirmed',
    start, end, day, lockerRooms: kind === 'match' ? ['2', '3'] : [], note: '', seriesId: null, externalId: null,
    conflictReason: null, createdBy: null, createdAt: Date.now(), updatedAt: Date.now(),
  });
  for (const s of slotIds(fieldId, parts, start, end)) batch.set(db.doc(`clubs/${c}/slots/${s}`), { bookingId: ref.id, start });
  await batch.commit();
}
await db.collection(`clubs/${c}/closures`).add({
  fieldId: 'gress', parts: [], start: atLocal(today, '00:00'), end: atLocal(addDays(today, 120), '00:00'), reason: 'Vintersesong', createdBy: 'seed', createdAt: Date.now(),
});
console.log(`Testklubb klar: http://localhost:5173/c/${c}?dag=${day}`);
console.log(`Logg inn som ${adminEmail} i emulatoren for å bli baneansvarlig.`);
