#!/usr/bin/env node
// Oppretter en ny klubb og inviterer første baneansvarlig.
//
// Bruk (mot ekte prosjekt, med tjenestekonto-nøkkel):
//   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
//   node scripts/create-club.mjs --project klubbhuset-prod --id hbk --name "Hønefoss BK" --short HBK --admin navn@eksempel.no
//
// Mot emulatoren:
//   FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/create-club.mjs --project demo-klubbhuset --id hbk --name "Hønefoss BK" --admin deg@eksempel.no
import { createRequire } from 'node:module';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => (cur.startsWith('--') ? [...acc, [cur.slice(2), all[i + 1]]] : acc), []),
);
for (const k of ['project', 'id', 'name', 'admin']) {
  if (!args[k]) {
    console.error(`Mangler --${k}`);
    process.exit(1);
  }
}
if (!/^[a-z0-9-]{2,30}$/.test(args.id)) {
  console.error('--id må være 2–30 tegn: små bokstaver, tall og bindestrek (brukes i adressen, f.eks. /c/hbk)');
  process.exit(1);
}

initializeApp({ projectId: args.project });
const db = getFirestore();
const ref = db.doc(`clubs/${args.id}`);
if ((await ref.get()).exists) {
  console.error(`Klubben ${args.id} finnes allerede.`);
  process.exit(1);
}
const email = args.admin.toLowerCase();
await ref.set({
  name: args.name,
  shortName: args.short ?? args.name,
  primaryColor: args.color ?? '#2B6E1F',
  logoUrl: args.logo ?? '',
  bookingMode: 'direct',
  lockerRooms: ['1', '2', '3', '4', 'Dommer'],
  dayStartHour: 15,
  dayEndHour: 22,
  reminders: true,
  createdAt: Date.now(),
});
await db.doc(`clubs/${args.id}/invites/${email}`).set({
  email, role: 'admin', teamIds: [], name: args.adminName ?? '', createdAt: Date.now(), createdBy: 'script',
});
console.log(`Klubben «${args.name}» er opprettet: /c/${args.id}`);
console.log(`${email} blir baneansvarlig første gang de logger inn.`);
