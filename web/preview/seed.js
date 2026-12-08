import { atLocal, osloDay, addDays, weekdayOf } from '@shared/time';
import { slotIds, overlaps, partsOverlap } from '@shared/slots';
import { parseCsv } from '../../scripts/lib/setup.mjs';
import { normalizeTrainingRow, planTrainings } from '../../scripts/lib/trainings.mjs';
import trainingsCsv from '../../scripts/oppsett/hbk-treningstider-vinter.csv?raw';
import { hbkFields, hbkTeams, hbkGroupColors } from './hbk-data.js';

export function seed() {
  const c = 'clubs/hbk';
  const today = osloDay(Date.now());
  const s = {};
  s[c] = { name: 'Hønefoss BK', shortName: 'HBK', primaryColor: '#2B6E1F', logoUrl: import.meta.env.BASE_URL + 'demo-logo.png', bookingMode: 'direct', lockerRooms: ['1', '2', '3', '4', 'Dommer'], dayStartHour: 8, dayEndHour: 23, reminders: true, groupColors: hbkGroupColors,
    dugnadTemplates: [
      { id: 'herrer', name: 'Kamp herrer A-lag', teamId: 'hsa', arriveMinutes: 90, doneMinutes: 120, roles: [{ label: 'Billettsalg', count: 4 }, { label: 'Kiosk', count: 4 }, { label: 'Vakt', count: 6 }, { label: 'Parkering', count: 2 }] },
      { id: 'damer', name: 'Kamp damer A-lag', teamId: 'ksa', arriveMinutes: 75, doneMinutes: 120, roles: [{ label: 'Billettsalg', count: 2 }, { label: 'Kiosk', count: 3 }, { label: 'Vakt', count: 3 }] },
    ] };
  // Utleie i demoen: oppdiktede priser og vilkår.
  s[c].dugnadKeepDays = 365;
  s[c].rental = {
    intro: 'Klubbhuset og møterommene kan leies til bursdager, møter og kurs. Send en forespørsel, så svarer vi på e-post innen et par dager.',
    terms: '• Leien betales med faktura etter arrangementet.\n• Avbestilling senest 7 dager før, ellers betales halv pris.\n• Leietaker rydder og vasker etter seg, og leverer nøkkelen samme kveld.\n• Ingen alkohol ved arrangementer for barn.\n• Leietaker er ansvarlig for skader på lokaler og utstyr.',
    updatedAt: 1,
  };
  const rentals = {
    'liten-sal': { enabled: true, pricePerHour: 300, pricePerDay: 1500, capacity: 40, priceNote: 'Med kjøkken og servise' },
    moterom: { enabled: true, pricePerHour: 200, capacity: 12, priceNote: 'Skjerm og whiteboard' },
    'aka-losjen': { enabled: true, pricePerHour: 600, pricePerDay: 3500, capacity: 60 },
  };
  for (const f of hbkFields) s[`${c}/fields/${f.id}`] = rentals[f.id] ? { ...f.data, rental: rentals[f.id] } : f.data;
  for (const t of hbkTeams) s[`${c}/teams/${t.id}`] = { ...t.data, icalUrl: t.data.group === 'Barn' ? '' : 'webcal://www.fotball.no/…' };
  s[`${c}/members/demo-admin`] = { role: 'admin', teamIds: ['g2014'], name: 'Kari Nordmann', email: 'baneansvarlig@example.no', createdAt: 0 };
  s[`${c}/members/u2`] = { role: 'leader', teamIds: ['u16', 'j15'], name: 'Ola Hansen', email: 'ola@example.no', createdAt: 0 };
  s[`${c}/invites/per@example.no`] = { email: 'per@example.no', role: 'leader', teamIds: ['j13'], name: 'Per Olsen', createdAt: 0 };
  s['users/demo-admin'] = { email: 'baneansvarlig@example.no', name: 'Kari Nordmann', clubs: { hbk: 'admin' } };
  s['users/u2'] = { email: 'ola@example.no', name: 'Ola Hansen', clubs: { hbk: 'leader' } };

  let n = 0;
  const b = (day, fieldId, parts, teamId, title, from, to, extra = {}) => {
    const id = `b${++n}`;
    s[`${c}/bookings/${id}`] = {
      fieldId, parts, teamId, title, kind: 'training', source: 'manual', status: 'confirmed',
      start: atLocal(day, from), end: atLocal(day, to), day, lockerRooms: [], note: '', seriesId: null, createdAt: 0, updatedAt: 0, ...extra,
    };
    return id;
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
    [saturday, 'hbk-banen', [0, 1, 2, 3], 'g2014', 'Hønefoss G2014 – Ringerike', '12:00', '14:00', { kind: 'match', source: 'fiks', lockerRooms: ['3', '4'] }],
    [friday, 'hbk-banen', [0, 2], 'j15', 'J15 HBK', '18:30', '20:00', { status: 'pending', note: 'Ekstraøkt før cup' }],
    [today, 'moterom', [0], null, 'Styremøte', '19:00', '21:00', { kind: 'event' }],
    // A-lagskamper (banen holdes av 30 min før avspark)
    [addDays(today, 10), 'aka-arena', [0, 1, 2, 3], 'hsa', 'Hønefoss – Strømmen (treningskamp)', '17:30', '19:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
    [addDays(today, 17), 'aka-arena', [0, 1, 2, 3], 'ksa', 'Hønefoss – Kolbotn (treningskamp)', '13:30', '15:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
    [addDays(today, 24), 'aka-arena', [0, 1, 2, 3], 'hsa', 'Hønefoss – Lyn (treningskamp)', '17:30', '19:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
  ];
  const slotOwner = new Map();
  for (const [day, fieldId, parts, , title, from, to] of extras) for (const id of slotIds(fieldId, parts, atLocal(day, from), atLocal(day, to))) slotOwner.set(id, title);
  for (const p of planTrainings(rows, { slotOwner, seriesDays: new Map(), closures }, today, lib)) {
    for (const x of p.create) s[`${c}/bookings/b${++n}`] = { ...x.booking, createdAt: 0, updatedAt: 0 };
  }
  const extraIds = extras.map(([day, ...rest]) => b(day, ...rest));
  // Dugnader fra klubben
  const barn = hbkTeams.filter((t) => t.data.group === 'Barn').map((t) => t.id);
  const dg = (id, d) => { s[`${c}/dugnads/${id}`] = { createdBy: 'demo-admin', createdAt: 0, updatedAt: 0, ...d }; };
  dg('d1', { kind: 'sale', title: 'Salg av dopapir og kaffe', day: addDays(today, 21), teamIds: barn,
    note: 'Hver spiller selger 10 pakker. Bestillingsskjema og betalingsinfo kommer fra lagleder. Varene hentes i klubbhuset.' });
  dg('d2', { kind: 'match', title: 'Kampdugnad: Hønefoss – Strømmen (treningskamp)', day: addDays(today, 10), from: '16:30', to: '20:00', place: 'Aka Arena',
    teamIds: ['g2014', 'j13', 'g2016'], perTeam: { g2014: 6, j13: 5, g2016: 5 }, roles: [{ label: 'Billettsalg', count: 4 }, { label: 'Kiosk', count: 4 }, { label: 'Vakt', count: 6 }, { label: 'Parkering', count: 2 }],
    matchBookingId: extraIds[3], templateId: 'herrer', note: 'Oppmøte ved hovedinngangen. Vester og kassaapparat ligger i kiosken.' });
  dg('d3', { kind: 'other', title: 'Rydding av garderober og klubbhus', day: addDays(today, 5), from: '09:00', to: '12:00', place: 'Klubbhuset',
    teamIds: ['g2014', 'u15', 'u16'], perTeam: { g2014: 4, u15: 4, u16: 4 }, note: 'Vaskemidler og søppelsekker står i boden.' });
  dg('d4', { kind: 'match', title: 'Kampdugnad: Hønefoss – Lyn (seriekamp)', day: addDays(today, 3), from: '17:00', to: '21:00', place: 'Aka Arena',
    teamIds: ['u16', 'j15'], perTeam: { u16: 6, j15: 6 }, roles: [{ label: 'Kiosk', count: 4 }, { label: 'Billettsalg', count: 3 }, { label: 'Vakt', count: 5 }],
    templateId: 'herrer', note: 'Oppmøte i kiosken. Ta med varme klær.' });
  // Påmeldinger fra foreldre (oppdiktede navn). Tellerne på dugnaden regnes ut under.
  const su = (id, dugnadId, teamId, role, name, attended) => {
    const d = s[`${c}/dugnads/${dugnadId}`];
    s[`${c}/dugnadSignups/${id}`] = { dugnadId, day: d.day, teamId, role, name, tokenHash: 'demo', deleteAfter: addDays(d.day, 365), createdAt: Date.now() - 86400e3, ...(attended !== undefined ? { attended } : {}) };
    d.taken = { ...d.taken, [role]: (d.taken?.[role] ?? 0) + 1 };
    d.takenByTeam = { ...d.takenByTeam, [teamId]: (d.takenByTeam?.[teamId] ?? 0) + 1 };
  };
  su('s1', 'd4', 'u16', 'Kiosk', 'Mona Berg');
  su('s2', 'd4', 'u16', 'Kiosk', 'Trond Lie');
  su('s3', 'd4', 'j15', 'Vakt', 'Siri Dahl');
  su('s4', 'd4', 'u16', 'Billettsalg', 'Jon Moen');
  su('s5', 'd2', 'g2014', 'Kiosk', 'Line Haug');
  su('s6', 'd2', 'j13', 'Vakt', 'Per Strand');
  su('s7', 'd3', 'u16', '', 'Eva Bakke');
  // En dugnad som har vært, med oppmøte (til rapporten og «Registrer oppmøte»).
  dg('d5', { kind: 'match', title: 'Kampdugnad: Hønefoss – Kongsvinger', day: addDays(today, -9), from: '16:00', to: '20:00', place: 'Aka Arena',
    teamIds: ['u16', 'j15', 'g2014'], perTeam: { u16: 4, j15: 4, g2014: 4 }, roles: [{ label: 'Kiosk', count: 6 }, { label: 'Vakt', count: 6 }], templateId: 'herrer' });
  su('s8', 'd5', 'u16', 'Kiosk', 'Mona Berg', true);
  su('s9', 'd5', 'u16', 'Vakt', 'Trond Lie', true);
  su('s10', 'd5', 'u16', 'Vakt', 'Jon Moen', false);
  su('s11', 'd5', 'j15', 'Kiosk', 'Siri Dahl', true);
  su('s12', 'd5', 'j15', 'Kiosk', 'Anne Holm');
  su('s13', 'd5', 'g2014', 'Vakt', 'Line Haug', true);
  su('s14', 'd5', 'g2014', 'Kiosk', 'Per Strand', true);
  // Forespørsel om leie (oppdiktet person)
  const rd = addDays(today, 12);
  s[`${c}/rentalRequests/r1`] = { fieldId: 'liten-sal', start: atLocal(rd, '15:00'), end: atLocal(rd, '18:00'), day: rd, name: 'Eksempel Eksempelsen', email: 'eksempel@example.no',
    purpose: 'Bursdag for 15 barn (10 år). Trenger kjøkkenet.', price: 900, termsVersion: 1, status: 'new', deleteAfter: addDays(rd, 90), createdAt: Date.now() - 3 * 3600e3, updatedAt: Date.now() - 3 * 3600e3 };
  b(addDays(today, 2), 'aka-arena', [0, 2], 'g2014', 'G2014 HBK', '15:30', '17:00', { status: 'conflict', conflictReason: 'Kamp fra fotball.no: Hønefoss J16 – Hokksund 15:30–17:30' });
  const pub = [
    { id: 'om', kind: 'text', title: 'Om laget', visibility: 'public', pos: 0,
      body: 'G2014 HBK er for gutter født 2014. Vi trener tre ganger i uka gjennom vinteren, og spiller seriekamper og to cuper i sesongen.\n\nHusk drikkeflaske og leggskinn på alle treninger. Spørsmål går til lagleder i lagets gruppe i appen.' },
    { id: 'dugnad', kind: 'dates', title: 'Lagets egne dugnader', visibility: 'public', pos: 1, dates: [
      { day: addDays(today, -20), from: '10:00', to: '14:00', title: 'Loppemarked', place: 'Klubbhuset' },
      { day: addDays(today, 11), from: '09:00', to: '12:00', title: 'Rydding og snømåking rundt banen', place: 'Aka Arena' },
      { day: addDays(today, 40), from: '08:00', to: '18:00', title: 'Vaktliste vintercup', place: 'Kunstgresshallen', note: '2 vakter per familie' },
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
  s[`${c}/teamPages/g2014`] = { sections: pub, updatedAt: Date.now(), updatedBy: 'demo-admin' };
  s[`${c}/teamPagesInternal/g2014`] = { sections: internal, updatedAt: Date.now(), updatedBy: 'demo-admin' };
  for (const x of closures) s[`${c}/closures/vinter-${x.fieldId}`] = { ...x, createdBy: 'x', createdAt: 0 };
  s[`${c}/meta/sync`] = { lastRunAt: atLocal(today, '03:00'), ok: true, teams: 4, events: 38, created: 0, updated: 2, removed: 0, conflicts: 1, errors: [] };
  s[`${c}/log/l1`] = { at: Date.now() - 3600e3, action: 'create', text: 'Kari Nordmann importerte vinterplanen: 105 faste treningstider' };
  s[`${c}/log/l2`] = { at: Date.now() - 7200e3, action: 'sync', text: 'Kamper fra fotball.no: 0 nye, 2 endret, 0 fjernet, 1 konflikter.' };
  s['users/demo-admin/notifications/n1'] = { title: 'Kamp kolliderer med booking', body: 'Hønefoss J16 – Hokksund er lagt på Aka Arena. G2014 HBK (halv a 15:30–17:00) må flyttes.', clubId: 'hbk', createdAt: Date.now() - 5 * 3600e3, read: false };
  s['users/demo-admin/notifications/n2'] = { title: 'Endring i kampoppsettet', body: 'Hønefoss G2014 – Ringerike: flyttet til lørdag 12:00–14:00, HBK-banen', clubId: 'hbk', createdAt: Date.now() - 26 * 3600e3, read: true };
  s['users/u2/notifications/n1'] = { title: 'Venter på godkjenning', body: 'J15 HBK på HBK-banen, halv a fredag 18:30–20:00. Du får beskjed når baneansvarlig har svart.', clubId: 'hbk', createdAt: Date.now() - 2 * 3600e3, read: false };
  return s;
}
