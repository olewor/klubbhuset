#!/usr/bin/env node
// Legger inn baner og lag for en klubb fra en fil, i stedet for å taste dem inn under Admin.
// Kan kjøres flere ganger: det som finnes, kobles på id eller navn og oppdateres. Ingenting slettes.
//
// Se hva som vil skje (endrer ingenting):
//   node scripts/import-setup.mjs --project klubbhuset-prod --club hbk --file scripts/oppsett/hbk.json
// Lagre:
//   node scripts/import-setup.mjs --project klubbhuset-prod --club hbk --file scripts/oppsett/hbk.json --apply
//
// Fra regneark (CSV fra Excel, Numbers eller Google Sheets), se malene i scripts/oppsett/:
//   node scripts/import-setup.mjs --project … --club hbk --fields baner.csv --teams lag.csv --apply
//
// Faste treningstider (ukentlige serier) fra regneark, se scripts/oppsett/mal-treningstider.csv.
// --from og --to er perioden for rader som ikke har egne datoer. Datoer som har vært, hoppes over.
//   node scripts/import-setup.mjs --project … --club hbk --trainings treningstider.csv --from 2026-10-19 --to 2027-03-24 --apply
// Tider som er opptatt eller stengt, hoppes over og listes opp. Kjøres skriptet igjen, lages ikke det samme to ganger.
//
// Hent ut det klubben har nå, til en fil (f.eks. for å kopiere fra test til produksjon):
//   node scripts/import-setup.mjs --project … --club hbk --export oppsett.json
//
// Mot emulatoren: sett FIRESTORE_EMULATOR_HOST=localhost:8080 og --project demo-klubbhuset.
// Mot ekte prosjekt: gcloud auth application-default login, eller GOOGLE_APPLICATION_CREDENTIALS=nøkkel.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseCsv, parseSetupJson, normalizeField, normalizeTeam, planCollection, describePlan, toSetupJson, planGroupColors } from './lib/setup.mjs';
import { normalizeTrainingRow, planTrainings, describeTrainings, parseDate } from './lib/trainings.mjs';

const require = createRequire(new URL('../functions/package.json', import.meta.url));

const FLAGS = new Set(['apply', 'help']);
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) fail(`Ukjent argument «${a}». Bruk --help.`);
  const k = a.slice(2);
  if (FLAGS.has(k)) args[k] = true;
  else if (process.argv[i + 1] === undefined || process.argv[i + 1].startsWith('--')) fail(`--${k} mangler verdi.`);
  else args[k] = process.argv[++i];
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (args.help) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(0);
}
for (const k of ['project', 'club']) if (!args[k]) fail(`Mangler --${k}. Bruk --help for eksempler.`);
const sources = ['file', 'fields', 'teams', 'trainings', 'export'].filter((k) => args[k]);
if (!sources.length) fail('Oppgi --file, --fields, --teams og/eller --trainings, eller --export.');
for (const k of ['from', 'to']) if (args[k] && !parseDate(args[k])) fail(`--${k} må være en dato som 2026-10-19.`);
if (args.export && sources.length > 1) fail('--export kan ikke kombineres med import.');
if (args.file && (args.fields || args.teams)) fail('Bruk enten --file eller --fields/--teams, ikke begge.');

const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
initializeApp({ projectId: args.project });
const db = getFirestore();
const club = db.doc(`clubs/${args.club}`);

const clubSnap = await club.get();
if (!clubSnap.exists) fail(`Fant ikke klubben «${args.club}» i ${args.project}. Opprett den først med scripts/create-club.mjs.`);
const where = `${clubSnap.data().name} (${args.club}) i ${args.project}${process.env.FIRESTORE_EMULATOR_HOST ? ', emulator' : ''}`;

const [fieldsSnap, teamsSnap] = await Promise.all([club.collection('fields').get(), club.collection('teams').get()]);
const existingFields = fieldsSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
const existingTeams = teamsSnap.docs.map((d) => ({ id: d.id, data: d.data() }));

if (args.export) {
  writeFileSync(args.export, JSON.stringify(toSetupJson(existingFields, existingTeams, clubSnap.data().groupColors), null, 2) + '\n');
  console.log(`Skrev ${existingFields.length} baner og ${existingTeams.length} lag fra ${where} til ${args.export}.`);
  process.exit(0);
}

function read(path) {
  try { return readFileSync(path, 'utf8'); } catch (e) { fail(`Kunne ikke lese ${path}: ${e.message}`); }
}
let fieldRows = [];
let teamRows = [];
let trainingRows = [];
let wantedColors = null;
try {
  if (args.file) {
    if (!/\.json$/i.test(args.file)) fail('--file må være en .json-fil. For regneark, bruk --fields og --teams med .csv-filer.');
    ({ fields: fieldRows, teams: teamRows, groupColors: wantedColors } = parseSetupJson(read(args.file)));
  }
  if (args.fields) fieldRows = parseCsv(read(args.fields));
  if (args.teams) teamRows = parseCsv(read(args.teams));
  if (args.trainings) trainingRows = parseCsv(read(args.trainings));
} catch (e) {
  fail(`Kunne ikke lese filen: ${e.message}`);
}

const fieldPlan = planCollection('field', existingFields, fieldRows.map(normalizeField));
const teamPlan = planCollection('team', existingTeams, teamRows.map(normalizeTeam));

console.log(`Klubb: ${where}\n`);
if (fieldRows.length) console.log(describePlan('Baner', fieldPlan) + '\n');
if (teamRows.length) console.log(describePlan('Lag', teamPlan) + '\n');

// Gruppefarger fra oppsettfilen (valgfritt).
let colorPlan = { next: null, changes: [], errors: [] };
if (wantedColors) {
  let palette;
  try { palette = require('./lib/shared/colors.js').GROUP_PALETTE.map((c) => c.key); } catch {
    fail('Fant ikke functions/lib. Bygg først: npm run build --prefix functions');
  }
  colorPlan = planGroupColors(clubSnap.data().groupColors, wantedColors, palette);
  console.log(`Gruppefarger: ${colorPlan.changes.length ? colorPlan.changes.length + ' endring(er)' : 'ingen endringer'}`);
  for (const c of colorPlan.changes) console.log('  ' + c);
  for (const e of colorPlan.errors) console.log('  FEIL ' + e);
  console.log('');
}

// Treningstidene kobles til baner og lag slik de blir etter importen over.
const after = (existing, plan) => {
  const map = new Map(existing.map((e) => [e.id, e.data]));
  for (const p of plan) if (p.op === 'create' || p.op === 'update') map.set(p.id, { ...map.get(p.id), ...p.data });
  return [...map].map(([id, data]) => ({ id, data }));
};
let trainingPlan = [];
if (trainingRows.length) {
  let lib;
  try { lib = { ...require('./lib/shared/time.js'), ...require('./lib/shared/slots.js') }; } catch {
    fail('Fant ikke functions/lib. Bygg først: npm run build --prefix functions');
  }
  const today = lib.osloDay(Date.now());
  const ctx = { fields: after(existingFields, fieldPlan), teams: after(existingTeams, teamPlan), defaultFrom: parseDate(args.from ?? ''), defaultTo: parseDate(args.to ?? '') };
  const rows = trainingRows.map((r) => normalizeTrainingRow(r, ctx));
  // Først uten å se på databasen, for å vite hvilke luker og serier vi må slå opp.
  const draft = planTrainings(rows, { slotOwner: new Map(), seriesDays: new Map(), closures: [] }, today, lib);
  const slotIdsNeeded = [...new Set(draft.flatMap((p) => p.create.flatMap((c) => c.slotIds)))];
  const seriesIds = [...new Set(draft.filter((p) => p.seriesId).map((p) => p.seriesId))];
  const slotOwner = new Map();
  const ownerIds = new Map();
  for (let i = 0; i < slotIdsNeeded.length; i += 300) {
    const snaps = await db.getAll(...slotIdsNeeded.slice(i, i + 300).map((id) => club.collection('slots').doc(id)));
    for (const sn of snaps) if (sn.exists) ownerIds.set(sn.id, sn.get('bookingId'));
  }
  const titles = new Map();
  const bookingIds = [...new Set(ownerIds.values())];
  for (let i = 0; i < bookingIds.length; i += 300) {
    const snaps = await db.getAll(...bookingIds.slice(i, i + 300).map((id) => club.collection('bookings').doc(id)));
    for (const sn of snaps) if (sn.exists) titles.set(sn.id, `${sn.get('title')} ${lib.formatRange(sn.get('start'), sn.get('end'))}`);
  }
  for (const [slot, b] of ownerIds) slotOwner.set(slot, titles.get(b) ?? 'en annen booking');
  const seriesDays = new Map();
  for (let i = 0; i < seriesIds.length; i += 30) {
    const snap = await club.collection('bookings').where('seriesId', 'in', seriesIds.slice(i, i + 30)).get();
    // Alle ganger som finnes teller, også frigitte og flyttede: en trening laget har frigitt
    // eller flyttet (seriesDay = opprinnelig dato), skal ikke lages på nytt når filen kjøres igjen.
    for (const d of snap.docs) {
      const set = seriesDays.get(d.get('seriesId')) ?? new Set();
      set.add(d.get('seriesDay') ?? d.get('day'));
      seriesDays.set(d.get('seriesId'), set);
    }
  }
  const closures = (await club.collection('closures').where('end', '>', Date.now()).get()).docs.map((d) => d.data());
  trainingPlan = planTrainings(rows, { slotOwner, seriesDays, closures }, today, lib);
  console.log(describeTrainings(trainingPlan) + '\n');
}

const errors = [...fieldPlan, ...teamPlan].filter((p) => p.op === 'error').length + trainingPlan.filter((p) => p.errors.length).length + colorPlan.errors.length;
const writes = [...fieldPlan.map((p) => ['fields', p]), ...teamPlan.map((p) => ['teams', p])].filter(([, p]) => p.op === 'create' || p.op === 'update');

if (errors) fail(`${errors} rad(er) har feil. Ingenting er lagret. Rett filen og prøv igjen.`);
const newBookings = trainingPlan.flatMap((p) => p.create);
if (!writes.length && !newBookings.length && !colorPlan.changes.length) { console.log('Alt er allerede som i filen. Ingenting å gjøre.'); process.exit(0); }
if (!args.apply) {
  console.log(`Dette var en prøvekjøring. Ingenting er lagret. Kjør igjen med --apply for å lagre ${writes.length} endring(er) i oppsettet og ${newBookings.length} bookinger.`);
  process.exit(0);
}

if (colorPlan.changes.length) await club.update({ groupColors: colorPlan.next });
// Firestore tar maks 500 skrivinger per batch.
for (let i = 0; i < writes.length; i += 400) {
  const batch = db.batch();
  for (const [col, p] of writes.slice(i, i + 400)) {
    const ref = club.collection(col).doc(p.id);
    if (p.op === 'create') batch.create(ref, p.data); else batch.update(ref, p.data);
  }
  await batch.commit();
}
// Bookinger og luker opprettes sammen. create() feiler hvis en luke er tatt i mellomtiden,
// og da lagres ingenting av den bunken. Kjør skriptet igjen for å se hva som gjenstår.
let saved = 0;
const failed = [];
let batch = db.batch();
let inBatch = [];
const flush = async () => {
  if (!inBatch.length) return;
  try { await batch.commit(); saved += inBatch.length; } catch (e) { failed.push(`${inBatch.length} bookinger (${inBatch[0].booking.title} m.fl.): ${e.message}`); }
  batch = db.batch();
  inBatch = [];
};
for (const c of newBookings) {
  if (inBatch.reduce((n, x) => n + 1 + x.slotIds.length, 0) + 1 + c.slotIds.length > 450) await flush();
  const ref = club.collection('bookings').doc();
  const now = Date.now();
  batch.create(ref, { ...c.booking, createdAt: now, updatedAt: now });
  for (const id of c.slotIds) batch.create(club.collection('slots').doc(id), { bookingId: ref.id, start: c.booking.start });
  inBatch.push(c);
}
await flush();

const n = (plan, op) => plan.filter((p) => p.op === op).length;
const summary = `Import fra fil: ${n(fieldPlan, 'create')} nye og ${n(fieldPlan, 'update')} endrede baner, ${n(teamPlan, 'create')} nye og ${n(teamPlan, 'update')} endrede lag${newBookings.length ? `, ${saved} bookinger fra treningstider` : ''}.`;
await club.collection('log').add({ action: 'import', by: null, text: summary, at: Date.now() });
console.log(`Lagret. ${summary}`);
if (failed.length) fail(`Noen bookinger ble ikke lagret, fordi tiden ble tatt underveis:\n  ${failed.join('\n  ')}\nKjør skriptet igjen for å se hva som gjenstår.`);
