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
// Hent ut det klubben har nå, til en fil (f.eks. for å kopiere fra test til produksjon):
//   node scripts/import-setup.mjs --project … --club hbk --export oppsett.json
//
// Mot emulatoren: sett FIRESTORE_EMULATOR_HOST=localhost:8080 og --project demo-klubbhuset.
// Mot ekte prosjekt: gcloud auth application-default login, eller GOOGLE_APPLICATION_CREDENTIALS=nøkkel.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseCsv, parseSetupJson, normalizeField, normalizeTeam, planCollection, describePlan, toSetupJson } from './lib/setup.mjs';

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
const sources = ['file', 'fields', 'teams', 'export'].filter((k) => args[k]);
if (!sources.length) fail('Oppgi --file, --fields og/eller --teams, eller --export.');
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
  writeFileSync(args.export, JSON.stringify(toSetupJson(existingFields, existingTeams), null, 2) + '\n');
  console.log(`Skrev ${existingFields.length} baner og ${existingTeams.length} lag fra ${where} til ${args.export}.`);
  process.exit(0);
}

function read(path) {
  try { return readFileSync(path, 'utf8'); } catch (e) { fail(`Kunne ikke lese ${path}: ${e.message}`); }
}
let fieldRows = [];
let teamRows = [];
try {
  if (args.file) {
    if (!/\.json$/i.test(args.file)) fail('--file må være en .json-fil. For regneark, bruk --fields og --teams med .csv-filer.');
    ({ fields: fieldRows, teams: teamRows } = parseSetupJson(read(args.file)));
  }
  if (args.fields) fieldRows = parseCsv(read(args.fields));
  if (args.teams) teamRows = parseCsv(read(args.teams));
} catch (e) {
  fail(`Kunne ikke lese filen: ${e.message}`);
}

const fieldPlan = planCollection('field', existingFields, fieldRows.map(normalizeField));
const teamPlan = planCollection('team', existingTeams, teamRows.map(normalizeTeam));

console.log(`Klubb: ${where}\n`);
if (fieldRows.length) console.log(describePlan('Baner', fieldPlan) + '\n');
if (teamRows.length) console.log(describePlan('Lag', teamPlan) + '\n');

const errors = [...fieldPlan, ...teamPlan].filter((p) => p.op === 'error').length;
const writes = [...fieldPlan.map((p) => ['fields', p]), ...teamPlan.map((p) => ['teams', p])].filter(([, p]) => p.op === 'create' || p.op === 'update');

if (errors) fail(`${errors} rad(er) har feil. Ingenting er lagret. Rett filen og prøv igjen.`);
if (!writes.length) { console.log('Alt er allerede som i filen. Ingenting å gjøre.'); process.exit(0); }
if (!args.apply) {
  console.log(`Dette var en prøvekjøring. Ingenting er lagret. Kjør igjen med --apply for å lagre ${writes.length} endring(er).`);
  process.exit(0);
}

// Firestore tar maks 500 skrivinger per batch.
for (let i = 0; i < writes.length; i += 400) {
  const batch = db.batch();
  for (const [col, p] of writes.slice(i, i + 400)) {
    const ref = club.collection(col).doc(p.id);
    if (p.op === 'create') batch.create(ref, p.data); else batch.update(ref, p.data);
  }
  await batch.commit();
}
const n = (plan, op) => plan.filter((p) => p.op === op).length;
const summary = `Import fra fil: ${n(fieldPlan, 'create')} nye og ${n(fieldPlan, 'update')} endrede baner, ${n(teamPlan, 'create')} nye og ${n(teamPlan, 'update')} endrede lag.`;
await club.collection('log').add({ action: 'import', by: null, text: summary, at: Date.now() });
console.log(`Lagret. ${summary}`);
