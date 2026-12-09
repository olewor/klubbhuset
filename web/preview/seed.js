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
  s[c].dugnadKeepDays = 365;
  // Utleie: priser og regler fra klubbens utleiereglement (prisene ligger på lokalet i hbk.json).
  // Kontaktperson og Vipps-nummer er bevisst utelatt fra demoen.
  s[c].rental = {
    intro: 'Festsalen i 2. etasje i klubbhuset har plass til 44 personer, og egner seg til selskaper, kurs og møter. Leien inkluderer kjøkken, entré og to toaletter i 2. etasje, med bord, stoler, dekketøy og glass. Aka Arena 2. og 3. etasje leies ut etter avtale.',
    terms: [
      'Medlemsrabatt: Medlemmer får 20 % rabatt på ordinær leiepris. Rabatten gjelder ikke gebyrer eller erstatning.',
      '',
      'Bestilling og leieperiode',
      '• Lokalet regnes som booket når leien er betalt. Betaling skjer på forhånd. Kode til døren gis etter avtale.',
      '• Start- og sluttidspunkt avtales ved bestilling der tidspunkt ikke er oppgitt. Rigging, pynting, rydding og rengjøring skal skje innenfor leieperioden.',
      '• Leie kun for helgekveld kan tidligst bookes 21 dager før, dersom lokalet fortsatt er ledig.',
      '',
      'Rydding og rengjøring',
      '• Leietaker rydder og vasker lokalet etter bruk: benker, bord, alle gulv i 2. etasje og begge toaletter. Rengjøringsutstyr finnes i bøttekottet i gangen i 1. etasje.',
      '• Dekketøy og glass vaskes og settes på plass. Bord, stoler og annet inventar settes tilbake slik det stod ved ankomst.',
      '• Alt søppel kastes i søppeldunkene bak klubbhuset.',
      '• Mangelfull rengjøring etterfaktureres med minimum 1 500 kr, eller den faktiske kostnaden om den er høyere.',
      '',
      'Ansvar og avslutning',
      '• Leietaker er ansvarlig for lokalet og sine gjester. Skadet eller manglende inventar erstattes av leietaker. Skader meldes til klubben så snart som mulig.',
      '• Ved avreise slås lys av, vinduer lukkes og dører låses.',
    ].join('\n'),
    paymentInfo: 'Leien betales på forhånd med Vipps. Lokalet er booket når leien er betalt. Du får betalingsinformasjon sammen med bekreftelsen.',
    memberDiscount: 20,
    updatedAt: 1,
  };
  // Banebruk: treninger på HBK-banen og i Kunstgresshallen, fordelt på høst og vinter.
  const season = Number(today.slice(5, 7)) >= 7 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  s[c].usageReport = { fieldIds: ['hbk-banen', 'schionghallen'], periods: [
    { label: `Høst ${season}`, from: `${season}-10-19`, to: `${season}-12-31` },
    { label: `Vinter ${season + 1}`, from: `${season + 1}-01-01`, to: `${season + 1}-04-01` },
  ] };
  for (const f of hbkFields) s[`${c}/fields/${f.id}`] = f.data;
  for (const t of hbkTeams) s[`${c}/teams/${t.id}`] = { ...t.data, icalUrl: t.data.group === 'Barn' ? '' : 'webcal://www.fotball.no/…' };
  s[`${c}/members/demo-admin`] = { role: 'admin', teamIds: ['g2014'], name: 'Kari Nordmann', email: 'baneansvarlig@example.no', createdAt: 0 };
  s[`${c}/members/u2`] = { role: 'leader', teamIds: ['u16', 'j15'], name: 'Ola Hansen', email: 'ola@example.no', createdAt: 0 };
  s[`${c}/invites/per@example.no`] = { email: 'per@example.no', role: 'leader', teamIds: ['j13'], name: 'Per Olsen', createdAt: 0 };
  s['users/demo-admin'] = { email: 'baneansvarlig@example.no', name: 'Kari Nordmann', clubs: { hbk: 'admin' } };
  s['users/u2'] = { email: 'ola@example.no', name: 'Ola Hansen', clubs: { hbk: 'leader' } };
  // Kontaktperson for en ekstern klubb (oppdiktet): lagleder for klubbens lag som leier tid hos HBK.
  s[`${c}/members/u3`] = { role: 'leader', teamIds: ['hif-j12', 'hif-g16'], name: 'Eva Berg', email: 'eva@example.no', createdAt: 0 };
  s['users/u3'] = { email: 'eva@example.no', name: 'Eva Berg', clubs: { hbk: 'leader' } };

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
    [today, 'klubbhuset-2-etg', [0], null, 'Styremøte', '19:00', '21:00', { kind: 'event' }],
    // Ekstern klubb som har søkt om ekstra tid (må godkjennes)
    [addDays(today, 3), 'schionghallen', [0], 'hif-j12', 'HIF J12', '20:00', '21:00', { status: 'pending', note: 'Ekstra økt før cup' }],
    // A-lagskamper (banen holdes av 30 min før avspark)
    [addDays(today, 10), 'aka-arena', [0, 1, 2, 3], 'hsa', 'Hønefoss – Strømmen (treningskamp)', '17:30', '19:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
    [addDays(today, 17), 'aka-arena', [0, 1, 2, 3], 'ksa', 'Hønefoss – Kolbotn (treningskamp)', '13:30', '15:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
    [addDays(today, 24), 'aka-arena', [0, 1, 2, 3], 'hsa', 'Hønefoss – Lyn (treningskamp)', '17:30', '19:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
  ];
  const slotOwner = new Map();
  for (const [day, fieldId, parts, , title, from, to] of extras) for (const id of slotIds(fieldId, parts, atLocal(day, from), atLocal(day, to))) slotOwner.set(id, title);
  // Fra to uker tilbake, så Min side og banebruken også har treninger som har vært.
  for (const p of planTrainings(rows, { slotOwner, seriesDays: new Map(), closures }, addDays(today, -14), lib)) {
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
  s[`${c}/rentalRequests/r1`] = { fieldId: 'klubbhuset-2-etg', start: atLocal(rd, '15:00'), end: atLocal(rd, '18:00'), day: rd, name: 'Eksempel Eksempelsen', email: 'eksempel@example.no',
    purpose: 'Bursdag for 15 barn (10 år). Trenger kjøkkenet.', ...(weekdayOf(rd) < 5 ? { option: 'Ukedag', price: 750 } : { option: 'Lørdag eller søndag', price: 2000, member: true }), termsVersion: 1, status: 'new', deleteAfter: addDays(rd, 90), createdAt: Date.now() - 3 * 3600e3, updatedAt: Date.now() - 3 * 3600e3 };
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
      { day: addDays(today, 9), from: '19:00', to: '20:00', title: 'Foreldremøte før vintersesongen', place: 'Klubbhuset 2. etg' },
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

  // Spillerlister og dommerhonorar. Alle navn og kontonumre er oppdiktet.
  s[c].rosterChecks = [
    { id: 'dep', label: 'Depositum drakt betalt' },
    { id: 'drakt', label: 'Drakt levert' },
    { id: 'avg', label: 'Treningsavgift betalt' },
  ];
  s[c].refereeFees = [
    { id: 'f5', label: '5er-kamp', amount: 200 },
    { id: 'f7', label: '7er-kamp', amount: 300 },
    { id: 'f9', label: '9er-kamp', amount: 400 },
    { id: 'f11', label: '11er-kamp', amount: 600 },
  ];
  const first = ['Emma', 'Noah', 'Nora', 'Jakob', 'Sofie', 'Filip', 'Ella', 'Lucas', 'Olivia', 'Emil', 'Maja', 'Oskar', 'Ingrid', 'Aksel', 'Frida', 'William'];
  const last = ['Hansen', 'Johansen', 'Olsen', 'Larsen', 'Andersen', 'Pedersen', 'Nilsen', 'Kristiansen', 'Jensen', 'Karlsen', 'Berg', 'Haugen'];
  let pn = 0;
  const roster = (teamId, count, birthYear, special = {}) => {
    for (let i = 0; i < count; i++) {
      const k = pn++;
      const checks = { dep: k % 5 !== 0, drakt: k % 4 !== 0, avg: k % 3 !== 0 };
      s[`${c}/players/p${k}`] = { teamId, name: `${first[(k * 7) % first.length]} ${last[(k * 5) % last.length]}`, birthYear, checks, updatedAt: 0, ...(special[i] ?? {}) };
    }
  };
  roster('g2014', 14, 2014, { 3: { request: 'remove', requestNote: 'Har sluttet' } });
  roster('u16', 18, 2010);
  roster('j15', 16, 2011, { 0: { request: 'add', requestNote: 'Ny fra januar', checks: {} } });
  const refs = [
    ['r1', 'Thomas Lie', '12345678008'], ['r2', 'Sara Moen', '98765432006'], ['r3', 'Jonas Dahl', '15032220018'], ['r4', 'Hanna Bakke', '22801150008'],
  ];
  for (const [id, name, accountNo] of refs) s[`${c}/referees/${id}`] = { name, accountNo, active: true };
  s[`${c}/internal/referees`] = { list: refs.map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'nb')) };
  // Hjemmekamper som har vært, så lagleder kan registrere dommer.
  const pastMatches = [
    [addDays(today, -3), 'hbk-banen', [0, 1, 2, 3], 'u16', 'Hønefoss G16 – Jevnaker', '18:00', '19:45'],
    [addDays(today, -6), 'hbk-banen', [0, 1], 'j15', 'Hønefoss J15 – Hole/Tyrifjord', '12:00', '13:30'],
    [addDays(today, -10), 'hbk-banen', [2, 3], 'g2014', 'Hønefoss G2014 – Ringerike', '13:00', '14:15'],
    [addDays(today, -13), 'hbk-banen', [0, 1, 2, 3], 'u16', 'Hønefoss G16 – Åssiden', '17:00', '18:45'],
  ].map(([day, fieldId, parts, teamId, title, from, to]) => b(day, fieldId, parts, teamId, title, from, to, { kind: 'match', source: 'fiks' }));
  const pm = (id, bookingIdx, extra) => {
    const bk = s[`${c}/bookings/${pastMatches[bookingIdx]}`];
    s[`${c}/refereePayouts/${id}`] = { teamId: bk.teamId, bookingId: pastMatches[bookingIdx], match: bk.title, day: bk.day, createdBy: 'u2', createdAt: 0, updatedAt: 0, ...extra };
  };
  pm('rp1', 0, { refereeId: 'r1', name: 'Thomas Lie', feeLabel: '11er-kamp', amount: 600, status: 'new' });
  pm('rp2', 3, { refereeId: 'r1', name: 'Thomas Lie', feeLabel: '11er-kamp', amount: 600, status: 'approved' });
  pm('rp3', 2, { name: 'Mats Engen', accountNo: '30001230006', feeLabel: '5er-kamp', amount: 200, note: 'Dommer fra Ringerike', status: 'approved', createdBy: 'demo-admin' });
  // Treningsønsker: en åpen runde for neste periode, der noen lag har svart.
  const rf = addDays(today, 30);
  s[`${c}/trainingRounds/vinter`] = {
    title: 'Treningstider vintersesongen', from: rf, to: addDays(rf, 120), deadline: addDays(today, 10),
    intro: 'Kunstgresset er åpent hele vinteren. Hallen er forbeholdt de yngste lagene på hverdager før kl. 18. Send ønsker innen fristen, så fordeler vi og legger tidene inn i kalenderen.',
    teamIds: ['g2014', 'g2013', 'g2012', 'j13', 'u13-14', 'u15', 'u16', 'j15'], fieldIds: ['aka-arena', 'hbk-banen', 'sb1-7er', 'schionghallen'],
    priorities: 3, maxSessions: 3, status: 'open', sentAt: Date.now() - 3 * 86400000, createdAt: Date.now() - 4 * 86400000, updatedAt: Date.now() - 3 * 86400000,
  };
  const ws = (weekday, start, end, fieldId, share) => ({ weekday, start, end, fieldId, share });
  const wish = (teamId, sessions, options, note = '') => {
    s[`${c}/trainingWishes/vinter_${teamId}`] = { roundId: 'vinter', teamId, sessions, options: options.map((slots) => ({ slots })), note, updatedAt: Date.now() - 86400000, updatedBy: 'demo' };
  };
  wish('u16', 3, [
    [ws(0, '18:00', '19:30', 'aka-arena', 2), ws(2, '18:00', '19:30', 'aka-arena', 2), ws(3, '18:00', '19:30', 'aka-arena', 2)],
    [ws(0, '19:30', '21:00', 'aka-arena', 2), ws(2, '19:30', '21:00', 'aka-arena', 2), ws(3, '19:30', '21:00', 'hbk-banen', 2)],
  ], 'Spillere går på skole i Oslo onsdag, så onsdag kan byttes med tirsdag ved behov.');
  wish('u15', 3, [
    [ws(0, '18:00', '19:30', 'aka-arena', 2), ws(2, '18:00', '19:30', 'aka-arena', 2), ws(3, '18:00', '19:30', 'aka-arena', 2)],
    [ws(1, '18:00', '19:30', 'aka-arena', 2), ws(2, '18:00', '19:30', 'hbk-banen', 2), ws(3, '18:00', '19:30', 'hbk-banen', 2)],
  ]);
  wish('g2012', 2, [
    [ws(0, '18:00', '19:30', 'aka-arena', 2), ws(3, '18:00', '19:30', 'aka-arena', 2)],
    [ws(1, '17:00', '18:30', 'hbk-banen', 2), ws(3, '17:00', '18:30', 'hbk-banen', 2)],
    [ws(1, '17:00', '18:30', 'sb1-7er', 1), ws(4, '17:00', '18:30', 'sb1-7er', 1)],
  ]);
  wish('g2013', 2, [
    [ws(1, '17:00', '18:15', 'hbk-banen', 4), ws(3, '17:00', '18:15', 'hbk-banen', 4)],
    [ws(1, '17:00', '18:15', 'sb1-7er', 2), ws(3, '17:00', '18:15', 'sb1-7er', 2)],
  ]);
  wish('j13', 2, [
    [ws(1, '17:00', '18:15', 'hbk-banen', 2), ws(3, '17:00', '18:15', 'hbk-banen', 2)],
  ], 'Deler gjerne bane med G2013.');
  wish('u13-14', 2, [
    [ws(0, '17:00', '18:15', 'schionghallen', 1), ws(2, '17:00', '18:15', 'schionghallen', 1)],
    [ws(1, '16:00', '17:15', 'schionghallen', 1), ws(4, '16:00', '17:15', 'schionghallen', 1)],
    [ws(0, '17:00', '18:15', 'hbk-banen', 4), ws(2, '17:00', '18:15', 'hbk-banen', 4)],
  ]);
  return s;
}
