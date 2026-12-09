// Kjør: node --test scripts/lib/*.test.mjs   (krever at functions er bygget: npm run build --prefix functions)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseCsv, parseSetupJson, normalizeField, normalizeTeam, planCollection } from './setup.mjs';
import { normalizeTrainingRow, planTrainings, parseTime, parseDate, parseParts, occurrenceDays, seriesIdFor } from './trainings.mjs';

const require = createRequire(import.meta.url);
const lib = { ...require('../../functions/lib/shared/time.js'), ...require('../../functions/lib/shared/slots.js') };

const fields = [
  { id: 'aka', data: { name: 'Aka Arena', parts: 4, active: true } },
  { id: 'sb1', data: { name: 'Sparebank 1 7er', parts: 2, active: true } },
  { id: 'hall', data: { name: 'Hovhallen', parts: 1, active: true } },
];
const teams = [{ id: 'g14', data: { name: 'G14' } }, { id: 'hsk', data: { name: 'HSK' } }];
const ctx = { fields, teams, defaultFrom: '2026-12-01', defaultTo: '2027-01-31' };
const row = (r) => normalizeTrainingRow({ _line: 2, ...r }, ctx);
const empty = { slotOwner: new Map(), seriesDays: new Map(), closures: [] };

test('tider, datoer og banedeler', () => {
  assert.equal(parseTime('17.30'), '17:30');
  assert.equal(parseTime('1730'), '17:30');
  assert.equal(parseTime('9'), '09:00');
  assert.equal(parseTime('17:20'), undefined);
  assert.equal(parseDate('19.10.2026'), '2026-10-19');
  assert.deepEqual(parseParts('halv a', 4), [0, 2]);
  assert.deepEqual(parseParts('Bane B', 4), [1, 3]);
  assert.deepEqual(parseParts('halv b', 2), [1]);
  assert.deepEqual(parseParts('', 4), [0, 1, 2, 3]);
  assert.deepEqual(parseParts('a nedre', 4), [2]);
  assert.equal(parseParts('halv a', 1), undefined);
});

test('rad kobles til bane og lag, og bruker standardperioden', () => {
  const r = row({ Dag: 'tirsdag', Bane: 'aka arena', Del: 'halv b', Fra: '17:00', Til: '18.30', Lag: 'g14' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.fieldId, 'aka');
  assert.deepEqual(r.value.parts, [1, 3]);
  assert.equal(r.value.teamId, 'g14');
  assert.equal(r.value.title, 'G14');
  assert.equal(r.value.kind, 'training');
  assert.equal(r.value.fromDay, '2026-12-01');
});

test('rad uten lag blir arrangement med tittel', () => {
  const r = row({ Dag: 'lørdag', Bane: 'Aka Arena', Fra: '16', Til: '18', Tittel: 'Kamper' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.kind, 'event');
  assert.equal(r.value.teamId, null);
});

test('feil gir forståelige meldinger', () => {
  const r = row({ Dag: 'fredagg', Bane: 'Ukjent', Fra: '18:00', Til: '17:00', Lag: 'G99' });
  const all = r.errors.join(' | ');
  assert.match(all, /ukjent ukedag/);
  assert.match(all, /fant ikke banen/);
  assert.match(all, /slutter/);
  assert.match(all, /fant ikke laget/);
});

test('datoer i perioden fra i dag, på riktig ukedag', () => {
  const r = row({ Dag: 'tirsdag', Bane: 'Hovhallen', Fra: '17', Til: '18', Lag: 'G14', 'Fra dato': '2026-10-19', 'Til dato': '2026-12-31' });
  assert.deepEqual(occurrenceDays(r.value, '2026-12-08', lib), ['2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  assert.deepEqual(occurrenceDays(r.value, '2026-12-09', lib), ['2026-12-15', '2026-12-22', '2026-12-29']);
});

test('planen hopper over opptatte og stengte tider, og kollisjoner i samme fil', () => {
  const a = row({ Dag: 'tirsdag', Bane: 'Aka Arena', Del: 'halv a', Fra: '17', Til: '18:30', Lag: 'G14', 'Fra dato': '2026-12-08', 'Til dato': '2026-12-22' });
  const b = row({ Dag: 'tirsdag', Bane: 'Aka Arena', Del: 'hel', Fra: '18', Til: '19', Lag: 'HSK', 'Fra dato': '2026-12-08', 'Til dato': '2026-12-22' });
  const existing = {
    slotOwner: new Map(lib.slotIds('aka', [0], lib.atLocal('2026-12-15', '17:00'), lib.atLocal('2026-12-15', '17:15')).map((id) => [id, 'Annen booking'])),
    seriesDays: new Map(),
    closures: [{ fieldId: 'aka', parts: [], start: lib.atLocal('2026-12-22', '00:00'), end: lib.atLocal('2026-12-23', '00:00'), reason: 'Snø' }],
  };
  const [pa, pb] = planTrainings([a, b], existing, '2026-12-08', lib);
  assert.deepEqual(pa.create.map((c) => c.booking.day), ['2026-12-08']);
  assert.deepEqual(pa.skipped.map((s) => s.reason), ['opptatt av Annen booking', 'banen er stengt (Snø)']);
  // HSK kolliderer med G14 18:00–18:30 der G14 fikk tiden.
  assert.deepEqual(pb.create.map((c) => c.booking.day), ['2026-12-15']);
  assert.match(pb.skipped[0].reason, /opptatt av G14/);
  const c = pa.create[0];
  assert.equal(c.booking.seriesId, seriesIdFor(a.value));
  assert.equal(c.booking.status, 'confirmed');
  assert.equal(c.slotIds.length, 2 * 6);
});

test('kjøres to ganger: det som finnes, opprettes ikke igjen', () => {
  const a = row({ Dag: 'tirsdag', Bane: 'Hovhallen', Fra: '17', Til: '18', Lag: 'G14', 'Fra dato': '2026-12-08', 'Til dato': '2026-12-22' });
  const first = planTrainings([a], empty, '2026-12-08', lib)[0];
  const done = new Map([[first.seriesId, new Set(first.create.map((c) => c.booking.day))]]);
  const second = planTrainings([a], { ...empty, seriesDays: done }, '2026-12-08', lib)[0];
  assert.equal(second.create.length, 0);
  assert.equal(second.already, 3);
});

test('HBKs vinterplan kan leses uten feil, og den eneste kollisjonen blir funnet', () => {
  const setup = parseSetupJson(readFileSync(new URL('../oppsett/hbk.json', import.meta.url), 'utf8'));
  const asDocs = (plan) => plan.map((p) => ({ id: p.id, data: p.data }));
  const f = asDocs(planCollection('field', [], setup.fields.map(normalizeField)));
  const t = asDocs(planCollection('team', [], setup.teams.map(normalizeTeam)));
  const rows = parseCsv(readFileSync(new URL('../oppsett/hbk-treningstider-vinter.csv', import.meta.url), 'utf8'))
    .map((r) => normalizeTrainingRow(r, { fields: f, teams: t }));
  assert.deepEqual(rows.filter((r) => r.errors.length).map((r) => [r.line, r.errors]), []);
  const plan = planTrainings(rows, empty, '2026-12-08', lib);
  // Kjent dobbeltbooking i regnearket: mandag Aka bane B, U21 16:00–17:30 og KSB 17:00–18:30.
  const skipped = [...new Set(plan.flatMap((p) => p.skipped.map((s) => `${p.value.title}: ${s.reason}`)))];
  assert.deepEqual(skipped, ['KSB - U15/17: opptatt av U21 HBK']);
  assert.ok(plan.reduce((n, p) => n + p.create.length, 0) > 1000);
});
