#!/usr/bin/env node
// Fyller emulatoren med en testklubb, baner, lag og noen bookinger.
//   npm run build --prefix functions
//   FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/seed-emulator.mjs deg@eksempel.no
import { createRequire } from 'node:module';
import { hbkFields, hbkTeams, hbkGroupColors } from '../web/preview/hbk-data.js';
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
  lockerRooms: ['1', '2', '3', '4', 'Dommer'], dayStartHour: 15, dayEndHour: 22, reminders: true, groupColors: hbkGroupColors, createdAt: Date.now(),
});
for (const f of hbkFields) await db.doc(`clubs/${c}/fields/${f.id}`).set(f.data);
for (const t of hbkTeams) await db.doc(`clubs/${c}/teams/${t.id}`).set(t.data);
await db.doc(`clubs/${c}/invites/${adminEmail}`).set({ email: adminEmail, role: 'admin', teamIds: ['g14-1'], name: 'Test Admin', createdAt: Date.now(), createdBy: 'seed' });

const today = osloDay(Date.now());
const day = addDays(today, 1);
const plan = [
  ['aka-arena', [0, 2], 'g10-hvit', 'G10 Hvit', '16:00', '17:30', 'training'],
  ['aka-arena', [1, 3], 'g10-sort', 'G10 Sort', '16:00', '17:30', 'training'],
  ['aka-arena', [0, 1, 2, 3], 'g14-1', 'G14-1', '17:30', '19:00', 'training'],
  ['aka-arena', [0, 1, 2, 3], 'menn-senior-a', 'Menn Senior A', '19:00', '21:00', 'training'],
  ['hbk-banen', [0, 2], 'j13-1', 'J13-1', '17:00', '18:30', 'training'],
  ['hbk-banen', [1, 3], 'g13-1', 'G13-1', '17:00', '18:30', 'training'],
  ['hbk-banen', [0, 1, 2, 3], 'g16-1', 'G16-1 – Jevnaker', '18:30', '20:30', 'match'],
  ['schionghallen', [0], 'g8-hvit', 'G8 Hvit', '17:00', '18:00', 'training'],
  ['benterudhallen', [0], 'g7-hvit', 'G7 Hvit', '17:00', '18:00', 'training'],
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
  fieldId: 'stadion', parts: [], start: atLocal(today, '00:00'), end: atLocal(addDays(today, 120), '00:00'), reason: 'Vintersesong', createdBy: 'seed', createdAt: Date.now(),
});
console.log(`Testklubb klar: http://localhost:5173/c/${c}?dag=${day}`);
console.log(`Logg inn som ${adminEmail} i emulatoren for å bli baneansvarlig.`);
