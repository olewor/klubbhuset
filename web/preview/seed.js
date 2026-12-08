import { atLocal, osloDay, addDays, weekdayOf } from '@shared/time';
import { slotIds, overlaps, partsOverlap } from '@shared/slots';
import { parseCsv } from '../../scripts/lib/setup.mjs';
import { normalizeTrainingRow, planTrainings } from '../../scripts/lib/trainings.mjs';
import trainingsCsv from '../../scripts/oppsett/hbk-treningstider-vinter.csv?raw';
import { hbkFields, hbkTeams } from './hbk-data.js';

export function seed() {
  const c = 'clubs/hbk';
  const today = osloDay(Date.now());
  const s = {};
  s[c] = { name: 'Hønefoss BK', shortName: 'HBK', primaryColor: '#2B6E1F', logoUrl: import.meta.env.BASE_URL + 'demo-logo.png', bookingMode: 'direct', lockerRooms: ['1', '2', '3', '4', 'Dommer'], dayStartHour: 8, dayEndHour: 23, reminders: true };
  for (const f of hbkFields) s[`${c}/fields/${f.id}`] = f.data;
  for (const t of hbkTeams) s[`${c}/teams/${t.id}`] = { ...t.data, icalUrl: t.data.group === 'Barn' ? '' : 'webcal://www.fotball.no/…' };
  s[`${c}/members/demo-admin`] = { role: 'admin', teamIds: ['g12-1'], name: 'Kari Nordmann', email: 'baneansvarlig@example.no', createdAt: 0 };
  s[`${c}/members/u2`] = { role: 'leader', teamIds: ['u16', 'j17-1'], name: 'Ola Hansen', email: 'ola@example.no', createdAt: 0 };
  s[`${c}/invites/per@example.no`] = { email: 'per@example.no', role: 'leader', teamIds: ['j13-1'], name: 'Per Olsen', createdAt: 0 };
  s['users/demo-admin'] = { email: 'baneansvarlig@example.no', name: 'Kari Nordmann', clubs: { hbk: 'admin' } };

  let n = 0;
  const b = (day, fieldId, parts, teamId, title, from, to, extra = {}) => {
    s[`${c}/bookings/b${++n}`] = {
      fieldId, parts, teamId, title, kind: 'training', source: 'manual', status: 'confirmed',
      start: atLocal(day, from), end: atLocal(day, to), day, lockerRooms: [], note: '', seriesId: null, createdAt: 0, updatedAt: 0, ...extra,
    };
  };
  // Faste treningstider: HBKs vinterplan, lagt inn med samme logikk som importskriptet.
  const lib = { atLocal, addDays, weekdayOf, slotIds, overlaps, partsOverlap };
  const winter = { start: atLocal(addDays(today, -30), '00:00'), end: atLocal(addDays(today, 110), '00:00') };
  const closures = ['stadion', 'gress-3a', 'gress-3b', 'gress-5c', 'gress-5d', 'gress-7b', 'gress-7c'].map((fieldId) => ({ fieldId, parts: [], ...winter, reason: 'Vintersesong' }));
  const rows = parseCsv(trainingsCsv).map((r) => normalizeTrainingRow(r, { fields: hbkFields, teams: hbkTeams }));
  // Eksempler som ikke står i vinterplanen: en hjemmekamp, en forespørsel og en booking som må flyttes.
  const saturday = addDays(today, (5 - weekdayOf(today) + 7) % 7 || 7);
  const friday = addDays(today, (4 - weekdayOf(today) + 7) % 7 || 7);
  const extras = [
    [saturday, 'hbk-banen', [0, 1, 2, 3], 'g12-1', 'Hønefoss G12 – Ringerike', '12:00', '14:00', { kind: 'match', source: 'fiks', lockerRooms: ['3', '4'] }],
    [friday, 'hbk-banen', [0, 2], 'j17-1', 'J17-1', '18:30', '20:00', { status: 'pending', note: 'Ekstraøkt før cup' }],
    [today, 'moterom', [0], null, 'Styremøte', '19:00', '21:00', { kind: 'event' }],
  ];
  const slotOwner = new Map();
  for (const [day, fieldId, parts, , title, from, to] of extras) for (const id of slotIds(fieldId, parts, atLocal(day, from), atLocal(day, to))) slotOwner.set(id, title);
  for (const p of planTrainings(rows, { slotOwner, seriesDays: new Map(), closures }, today, lib)) {
    for (const x of p.create) s[`${c}/bookings/b${++n}`] = { ...x.booking, createdAt: 0, updatedAt: 0 };
  }
  for (const [day, ...rest] of extras) b(day, ...rest);
  b(addDays(today, 2), 'aka-arena', [0, 2], 'g12-1', 'G12-1', '15:30', '17:00', { status: 'conflict', conflictReason: 'Kamp fra fotball.no: Hønefoss J16 – Hokksund 15:30–17:30' });
  const pub = [
    { id: 'om', kind: 'text', title: 'Om laget', visibility: 'public', pos: 0,
      body: 'G12-1 er for gutter født 2014. Vi trener tre ganger i uka gjennom vinteren, og spiller seriekamper og to cuper i sesongen.\n\nHusk drikkeflaske og leggskinn på alle treninger. Spørsmål går til lagleder i lagets gruppe i appen.' },
    { id: 'dugnad', kind: 'dates', title: 'Dugnader', visibility: 'public', pos: 1, dates: [
      { day: addDays(today, -20), from: '10:00', to: '14:00', title: 'Loppemarked', place: 'Klubbhuset' },
      { day: addDays(today, 4), from: '16:00', to: '21:00', title: 'Kioskvakt på seniorkamp', place: 'Kiosken, Aka Arena', note: '4 foreldre' },
      { day: addDays(today, 11), from: '09:00', to: '12:00', title: 'Rydding og snømåking rundt banen', place: 'Aka Arena' },
      { day: addDays(today, 40), from: '08:00', to: '18:00', title: 'Vaktliste vintercup', place: 'Schionghallen', note: '2 vakter per familie' },
    ] },
    { id: 'mote', kind: 'dates', title: 'Foreldremøter og arrangementer', visibility: 'public', pos: 2, dates: [
      { day: addDays(today, 9), from: '19:00', to: '20:00', title: 'Foreldremøte før vintersesongen', place: 'Klubbhus - liten sal' },
      { day: addDays(today, 30), title: 'Juleavslutning', place: 'Klubbhuset' },
    ] },
    { id: 'lenker', kind: 'links', title: 'Nyttige lenker', visibility: 'public', pos: 3, links: [
      { label: 'Terminliste på fotball.no', url: 'https://www.fotball.no/' },
      { label: 'Klubbens nettside', url: 'https://example.no/' },
    ] },
  ];
  const internal = [
    { id: 'intern', kind: 'text', title: 'Internt for trenere og lagledere', visibility: 'internal', pos: 4,
      body: 'Nøkkel til ballbuen henger i klubbhuset. Meld fra til baneansvarlig hvis noe er ødelagt.' },
  ];
  s[`${c}/teamPages/g12-1`] = { sections: pub, updatedAt: Date.now(), updatedBy: 'demo-admin' };
  s[`${c}/teamPagesInternal/g12-1`] = { sections: internal, updatedAt: Date.now(), updatedBy: 'demo-admin' };
  for (const x of closures) s[`${c}/closures/vinter-${x.fieldId}`] = { ...x, createdBy: 'x', createdAt: 0 };
  s[`${c}/meta/sync`] = { lastRunAt: atLocal(today, '03:00'), ok: true, teams: 4, events: 38, created: 0, updated: 2, removed: 0, conflicts: 1, errors: [] };
  s[`${c}/log/l1`] = { at: Date.now() - 3600e3, action: 'create', text: 'Kari Nordmann importerte vinterplanen: 105 faste treningstider' };
  s[`${c}/log/l2`] = { at: Date.now() - 7200e3, action: 'sync', text: 'Kamper fra fotball.no: 0 nye, 2 endret, 0 fjernet, 1 konflikter.' };
  s['users/demo-admin/notifications/n1'] = { title: 'Kamp kolliderer med booking', body: 'Hønefoss J16 – Hokksund er lagt på Aka Arena. G12-1 (halv a 15:30–17:00) må flyttes.', clubId: 'hbk', createdAt: Date.now() - 5 * 3600e3, read: false };
  s['users/demo-admin/notifications/n2'] = { title: 'Endring i kampoppsettet', body: 'Hønefoss G12 – Ringerike: flyttet til lørdag 12:00–14:00, Kunstgress - HBK Banen', clubId: 'hbk', createdAt: Date.now() - 26 * 3600e3, read: true };
  return s;
}
