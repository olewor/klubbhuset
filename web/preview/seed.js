import { atLocal, osloDay, addDays } from '@shared/time';
import { hbkFields, hbkTeams } from './hbk-data.js';

export function seed() {
  const c = 'clubs/hbk';
  const today = osloDay(Date.now());
  const s = {};
  s[c] = { name: 'Hønefoss BK', shortName: 'HBK', primaryColor: '#2B6E1F', logoUrl: import.meta.env.BASE_URL + 'demo-logo.png', bookingMode: 'direct', lockerRooms: ['1', '2', '3', '4', 'Dommer'], dayStartHour: 15, dayEndHour: 22, reminders: true };
  for (const f of hbkFields) s[`${c}/fields/${f.id}`] = f.data;
  for (const t of hbkTeams) s[`${c}/teams/${t.id}`] = { ...t.data, icalUrl: t.data.group === 'Barn' ? '' : 'webcal://www.fotball.no/…' };
  s[`${c}/members/demo-admin`] = { role: 'admin', teamIds: ['g14-1'], name: 'Kari Nordmann', email: 'baneansvarlig@example.no', createdAt: 0 };
  s[`${c}/members/u2`] = { role: 'leader', teamIds: ['g16-1', 'j17-1'], name: 'Ola Hansen', email: 'ola@example.no', createdAt: 0 };
  s[`${c}/invites/per@example.no`] = { email: 'per@example.no', role: 'leader', teamIds: ['j13-1'], name: 'Per Olsen', createdAt: 0 };
  s['users/demo-admin'] = { email: 'baneansvarlig@example.no', name: 'Kari Nordmann', clubs: { hbk: 'admin' } };

  let n = 0;
  const b = (day, fieldId, parts, teamId, title, from, to, extra = {}) => {
    s[`${c}/bookings/b${++n}`] = {
      fieldId, parts, teamId, title, kind: 'training', source: 'manual', status: 'confirmed',
      start: atLocal(day, from), end: atLocal(day, to), day, lockerRooms: [], note: '', seriesId: null, createdAt: 0, updatedAt: 0, ...extra,
    };
  };
  for (const day of [today, addDays(today, 2), addDays(today, 7)]) {
    b(day, 'aka-arena', [0, 2], 'g10-hvit', 'G10 Hvit', '16:00', '17:30');
    b(day, 'aka-arena', [1, 3], 'g10-sort', 'G10 Sort', '16:00', '17:30');
    b(day, 'aka-arena', [0, 1, 2, 3], 'menn-senior-a', 'Menn Senior A', '19:00', '21:00');
    b(day, 'hbk-banen', [0, 2], 'j13-1', 'J13-1', '17:00', '18:30');
    b(day, 'hbk-banen', [1, 3], 'g13-1', 'G13-1', '17:00', '18:30');
    b(day, 'sb1-7er', [0], 'g9-hvit', 'G9 Hvit', '16:30', '17:30');
    b(day, 'sb1-7er', [1], 'g9-sort', 'G9 Sort', '16:30', '17:30');
    b(day, 'sb1-7er', [0, 1], 'g11-gronn', 'G11 Grønn', '17:30', '18:45');
    b(day, 'schionghallen', [0], 'j10-1', 'J10-1', '16:00', '17:00');
    b(day, 'schionghallen', [0], 'g8-hvit', 'G8 Hvit', '17:00', '18:00');
    b(day, 'schionghallen', [0], 'kvinner-senior-a', 'Kvinner senior A', '19:30', '21:00');
    b(day, 'benterudhallen', [0], 'g7-hvit', 'G7 Hvit', '17:00', '18:00');
  }
  // G14-1: to faste treninger i uka i ti uker (ukentlige serier).
  for (let w = 0; w < 10; w++) {
    b(addDays(today, 7 * w), 'aka-arena', [0, 1, 2, 3], 'g14-1', 'G14-1', '17:30', '19:00', { seriesId: 'g14-a', lockerRooms: ['2'] });
    b(addDays(today, 7 * w + 2), 'sb1-7er', [0, 1], 'g14-1', 'G14-1', '18:45', '20:00', { seriesId: 'g14-b' });
  }
  const pub = [
    { id: 'om', kind: 'text', title: 'Om laget', visibility: 'public', pos: 0,
      body: 'G14-1 er for gutter født 2012 som vil satse litt ekstra. Vi trener to ganger i uka hele året, og spiller seriekamper og to cuper i sesongen.\n\nHusk drikkeflaske og leggskinn på alle treninger. Spørsmål går til lagleder i lagets gruppe i appen.' },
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
  s[`${c}/teamPages/g14-1`] = { sections: pub, updatedAt: Date.now(), updatedBy: 'demo-admin' };
  s[`${c}/teamPagesInternal/g14-1`] = { sections: internal, updatedAt: Date.now(), updatedBy: 'demo-admin' };
  b(today, 'moterom', [0], null, 'Styremøte', '19:00', '21:00', { kind: 'event' });
  b(today, 'hbk-banen', [0, 1, 2, 3], 'g16-1', 'Hønefoss G16 – Jevnaker', '18:30', '20:30', { kind: 'match', source: 'fiks', lockerRooms: ['3', '4'], kickoff: atLocal(today, '19:00') });
  b(today, 'hbk-banen', [1, 3], 'j17-1', 'J17-1', '20:30', '22:00', { status: 'pending', note: 'Ekstraøkt før cup' });
  b(addDays(today, 7), 'aka-arena', [0, 1, 2, 3], 'g14-1', 'Hønefoss G14 – Ringerike', '12:30', '14:30', { kind: 'match', source: 'fiks' });
  b(addDays(today, 2), 'hbk-banen', [0, 2], 'g14-1', 'G14-1', '18:00', '19:30', { status: 'conflict', conflictReason: 'Kamp fra fotball.no: Hønefoss J16 – Hokksund 18:00–20:00' });
  for (const id of ['stadion', 'gress-3a', 'gress-3b', 'gress-5c', 'gress-5d', 'gress-7b', 'gress-7c']) {
    s[`${c}/closures/vinter-${id}`] = { fieldId: id, parts: [], start: atLocal(addDays(today, -30), '00:00'), end: atLocal(addDays(today, 110), '00:00'), reason: 'Vintersesong', createdBy: 'x', createdAt: 0 };
  }
  s[`${c}/meta/sync`] = { lastRunAt: atLocal(today, '03:00'), ok: true, teams: 4, events: 38, created: 0, updated: 2, removed: 0, conflicts: 1, errors: [] };
  s[`${c}/log/l1`] = { at: Date.now() - 3600e3, action: 'create', text: 'Kari Nordmann booket G14-1, Aka Arena hel, 10 uker' };
  s[`${c}/log/l2`] = { at: Date.now() - 7200e3, action: 'sync', text: 'Kamper fra fotball.no: 0 nye, 2 endret, 0 fjernet, 1 konflikter.' };
  s['users/demo-admin/notifications/n1'] = { title: 'Kamp kolliderer med booking', body: 'Hønefoss J16 – Hokksund er lagt på Kunstgress - HBK Banen. G14-1 (halv a 18:00–19:30) må flyttes.', clubId: 'hbk', createdAt: Date.now() - 5 * 3600e3, read: false };
  s['users/demo-admin/notifications/n2'] = { title: 'Endring i kampoppsettet', body: 'Hønefoss G14 – Ringerike: flyttet til søndag 12:30–14:30, Aka Arena', clubId: 'hbk', createdAt: Date.now() - 26 * 3600e3, read: true };
  return s;
}
