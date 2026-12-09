// Kjør: node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv, parseSetupJson, normalizeField, normalizeTeam, planCollection, toSetupJson, slug, planGroupColors } from './setup.mjs';

const file = (p) => readFileSync(new URL(`../oppsett/${p}`, import.meta.url), 'utf8');

test('slug lager id som appen', () => {
  assert.equal(slug('Kunstgress - HBK Banen'), 'kunstgress-hbk-banen');
  assert.equal(slug('G11 Grønn'), 'g11-gronn');
  assert.equal(slug('Idrettshall - Ullerålhallen'), 'idrettshall-ulleralhallen');
});

test('CSV med semikolon, anførselstegn og BOM fra Excel', () => {
  const rows = parseCsv('﻿Navn;Kampnavn\r\n"Bane; med semikolon";"Sier ""hei"""\r\n\r\nTo;x\r\n');
  assert.deepEqual(rows, [
    { _line: 2, Navn: 'Bane; med semikolon', Kampnavn: 'Sier "hei"' },
    { _line: 3, Navn: 'To', Kampnavn: 'x' },
  ]);
});

test('CSV med komma som skilletegn', () => {
  assert.deepEqual(parseCsv('navn,deler\nA,4\n'), [{ _line: 2, navn: 'A', deler: '4' }]);
});

test('malene kan leses uten feil', () => {
  const f = parseCsv(file('mal-baner.csv')).map(normalizeField);
  const t = parseCsv(file('mal-lag.csv')).map(normalizeTeam);
  assert.deepEqual(f.flatMap((r) => r.errors), []);
  assert.deepEqual(t.flatMap((r) => r.errors), []);
  assert.deepEqual(f[0].value, { name: 'Kunstgress 1', group: 'Kunstgress', parts: 4, matchNames: ['Kunstgress 1', 'Stadion kunstgress'], favorite: true, active: true });
  assert.deepEqual(t[0].value, { name: 'G8', group: 'Barn', matchBlockMinutes: 75, warmupMinutes: 15, matchParts: [0], active: true });
  assert.deepEqual(t[1].value.matchParts, [0, 2]);
  assert.deepEqual(t[2].value.matchParts, []);
});

test('HBK-oppsettet er gyldig og gir 25 baner og 49 lag', () => {
  const s = parseSetupJson(file('hbk.json'));
  const fp = planCollection('field', [], s.fields.map(normalizeField));
  const tp = planCollection('team', [], s.teams.map(normalizeTeam));
  assert.equal(fp.filter((p) => p.op === 'create').length, 25);
  assert.equal(tp.filter((p) => p.op === 'create').length, 49);
  assert.equal(fp[0].id, 'aka-arena');
  assert.equal(fp[0].data.order, 1);
  assert.equal(fp[24].data.order, 25);
  assert.equal(fp.filter((p) => p.data.favorite).length, 4);
});

test('feil verdier gir forståelige feilmeldinger', () => {
  const f = normalizeField({ _line: 2, Navn: 'X', Deler: '3', Favoritt: 'kanskje', Ukjent: 'y' });
  assert.equal(f.errors.length, 3);
  assert.match(f.errors.join(' '), /ukjent kolonne «Ukjent»/);
  assert.match(f.errors.join(' '), /1, 2 eller 4/);
  assert.match(f.errors.join(' '), /ja eller nei/);
  const t = normalizeTeam({ _line: 2, Navn: 'G9', 'Hold av (min)': '5', Kalenderlenke: 'fotball.no/x', Kampdeler: 'tredjedel' });
  assert.equal(t.errors.length, 3);
  assert.deepEqual(normalizeField({ _line: 3, Navn: '' }).errors, ['mangler navn']);
});

const existing = [
  { id: 'kg1', data: { name: 'Kunstgress 1', parts: 4, order: 1, matchNames: ['KG1'], active: true } },
  { id: 'gress', data: { name: 'Gressbane', parts: 2, order: 2, matchNames: [], active: true, favorite: false } },
];
const plan = (rows) => planCollection('field', existing, rows.map((r, i) => normalizeField({ _line: i + 2, ...r })));

test('kobler på navn uten forskjell på store og små bokstaver, og endrer bare det som er oppgitt', () => {
  const [p] = plan([{ navn: 'kunstgress  1', favoritt: 'ja' }]);
  assert.equal(p.op, 'update');
  assert.equal(p.id, 'kg1');
  assert.deepEqual(p.data, { favorite: true });
});

test('kobler på id også når navnet er endret', () => {
  const [p] = plan([{ id: 'kg1', navn: 'Kunstgress 1 (AKA)' }]);
  assert.equal(p.op, 'update');
  assert.deepEqual(p.data, { name: 'Kunstgress 1 (AKA)' });
});

test('uendret rad gjør ingenting', () => {
  assert.equal(plan([{ navn: 'Gressbane', deler: '2', favoritt: 'nei' }])[0].op, 'same');
});

test('nye baner får standardverdier, ledig id og rekkefølge etter de som finnes', () => {
  const p = plan([{ navn: 'Gressbane!', deler: '1' }, { navn: 'Ny hall', deler: '1' }]);
  assert.equal(p[0].op, 'create');
  assert.equal(p[0].id, 'gressbane'); // «gressbane» er ledig; den eksisterende har id «gress»
  assert.deepEqual(p[1].data, { group: '', matchNames: [], active: true, favorite: false, name: 'Ny hall', parts: 1, order: 4 });
  const q = planCollection('field', [{ id: 'ny-hall', data: { name: 'Annet navn', parts: 1, order: 1 } }], [normalizeField({ _line: 2, navn: 'Ny hall', deler: '1' })]);
  assert.equal(q[0].id, 'ny-hall-2');
});

test('deler kan ikke endres på en bane som finnes, og ny bane må ha deler', () => {
  assert.match(plan([{ navn: 'Kunstgress 1', deler: '2' }])[0].errors[0], /kan ikke endre deler/);
  assert.match(plan([{ navn: 'Ukjent bane' }])[0].errors[0], /mangler deler/);
});

test('samme navn to ganger i filen er en feil', () => {
  const p = plan([{ navn: 'A', deler: '1' }, { navn: 'a', deler: '1' }]);
  assert.equal(p[1].op, 'error');
  assert.match(p[1].errors[0], /linje 2/);
});

test('lag: standardverdier og oppdatering av kalenderlenke', () => {
  const ex = [{ id: 'g14', data: { name: 'G14', icalUrl: '', matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], active: true, order: 1 } }];
  const p = planCollection('team', ex, [
    normalizeTeam({ _line: 2, navn: 'G14', kalenderlenke: 'webcal://www.fotball.no/abc' }),
    normalizeTeam({ _line: 3, navn: 'G8', gruppe: 'Barn' }),
  ]);
  assert.deepEqual(p[0].data, { icalUrl: 'webcal://www.fotball.no/abc' });
  assert.deepEqual(p[1].data, { group: 'Barn', colorGroup: '', icalUrl: '', matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], active: true, name: 'G8', order: 2 });
});

test('eksport kan importeres igjen uten endringer', () => {
  const teams = [{ id: 'g8', data: { name: 'G8', group: 'Barn', icalUrl: '', matchBlockMinutes: 75, warmupMinutes: 15, matchParts: [0], active: true, order: 1 } }];
  const out = toSetupJson(existing, teams);
  const back = parseSetupJson(JSON.stringify(out));
  assert.ok(planCollection('field', existing, back.fields.map(normalizeField)).every((p) => p.op === 'same'));
  assert.ok(planCollection('team', teams, back.teams.map(normalizeTeam)).every((p) => p.op === 'same'));
});

test('gruppefarger i oppsettfilen leses og legges oppå klubbens', () => {
  const s = parseSetupJson(JSON.stringify({ groupColors: { teams: { 'A-lag': 'morkgronn', Barn: 'rod' } } }));
  const plan = planGroupColors({ teams: { Barn: 'rod', Voksen: 'bla' } }, s.groupColors, ['rod', 'bla', 'morkgronn']);
  assert.deepEqual(plan.next, { teams: { Barn: 'rod', Voksen: 'bla', 'A-lag': 'morkgronn' }, fields: {} });
  assert.deepEqual(plan.changes, ['Lag: A-lag → morkgronn']);
  assert.match(planGroupColors({}, { fields: { Gress: 'lilla' } }, ['rod']).errors[0], /ukjent farge «lilla»/);
  assert.equal(parseSetupJson('{"fields": []}').groupColors, null);
  assert.throws(() => parseSetupJson('{"groupColors": {"lag": {}}}'), /ukjent nøkkel «lag»/);
});

test('HBK-lagene har fargegruppe og farge', () => {
  const s = parseSetupJson(file('hbk.json'));
  const teams = s.teams.map(normalizeTeam).map((r) => r.value);
  assert.ok(teams.every((t) => t.colorGroup));
  const used = new Set(teams.map((t) => t.colorGroup));
  assert.deepEqual([...used].filter((g) => !s.groupColors.teams[g]), []);
});

test('eksterne lag og baner for eksterne', () => {
  const t = normalizeTeam({ navn: 'HIF J12', ekstern: 'ja', klubb: 'Haugsbygd IF' });
  assert.deepEqual(t.errors, []);
  assert.equal(t.value.external, true);
  assert.equal(t.value.org, 'Haugsbygd IF');
  const f = normalizeField({ navn: 'HBK-banen', eksterne: 'ja' });
  assert.equal(f.value.externalBooking, true);
  const s = parseSetupJson(file('hbk.json'));
  const ext = s.teams.filter((x) => x.external);
  assert.ok(ext.length >= 10 && ext.every((x) => x.org));
  assert.deepEqual(s.fields.filter((x) => x.externalBooking).map((x) => x.id), ['hbk-banen', 'schionghallen']);
  assert.ok(s.fields.some((x) => x.id === 'klubbhuset-2-etg'));
  assert.ok(!s.fields.some((x) => x.id === 'liten-sal' || x.id === 'moterom'));
});
