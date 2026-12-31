// Testdata for en oppdiktet klubb, «Eksempel IL». Brukes i den åpne demoen og på hjemmesiden,
// så løsningen kan vises frem uten data fra en ekte klubb. Alle navn, lag og personer er oppdiktet.
// HBK-demoen (seed.js) bygges med DEMO_CLUB=hbk.
import { atLocal, osloDay, addDays, weekdayOf } from '@shared/time';
import { slotIds } from '@shared/slots';

export const DEMO_CLUB_ID = 'demo';

// Enkel logo: skjold med klubbens forbokstaver.
const LOGO = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M32 3 57 11v20c0 15-11 25-25 30C18 56 7 46 7 31V11z" fill="#1d4f91"/>'
  + '<path d="M32 8 52 14v17c0 12-9 20-20 25-11-5-20-13-20-25V14z" fill="#fff"/><path d="M32 12 48 17v14c0 10-7 17-16 21-9-4-16-11-16-21V17z" fill="#1d4f91"/>'
  + '<path d="M16 34h32" stroke="#f2b632" stroke-width="5"/><text x="32" y="30" font-family="Arial,sans-serif" font-weight="700" font-size="13" text-anchor="middle" fill="#fff">EIL</text></svg>');

const F = (id, name, group, parts, order, extra = {}) => ({ id, data: { name, group, parts, order, matchNames: [name], active: true, favorite: false, ...extra } });
const fields = [
  F('kg1', 'Kunstgress 1', 'Kunstgress', 4, 1, { favorite: true }),
  F('kg2', 'Kunstgress 2', 'Kunstgress', 2, 2, { favorite: true }),
  F('sju', '7er-banen', 'Kunstgress', 2, 3),
  F('hallen', 'Hallen', 'Hall', 1, 4, { favorite: true, externalBooking: true }),
  F('gress', 'Gressbanen', 'Gress', 2, 5),
  F('motesal', 'Møterommet', 'Klubbhuset', 1, 6),
  F('festsal', 'Festsalen', 'Klubbhuset', 1, 7, { rental: { enabled: true, capacity: 60, priceNote: 'Festsal med kjøkken, bord, stoler, dekketøy og glass.',
    options: [
      { id: 'helg', label: 'Lørdag eller søndag', amount: 2500, weekdays: [5, 6] },
      { id: 'kveld', label: 'Helgekveld', amount: 2000, weekdays: [4, 5], from: '17:00', to: '24:00', maxDaysAhead: 21 },
      { id: 'ukedag', label: 'Ukedag', amount: 250, perHour: true, minAmount: 500, weekdays: [0, 1, 2, 3, 4] },
    ] } }),
];

const T = (id, name, group, order, extra = {}) => ({ id, data: { name, group, colorGroup: '', icalUrl: group === 'Barn' ? '' : 'webcal://www.fotball.no/…', active: true, order, matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], ...extra } });
const teams = [
  T('g2016', 'G2016', 'Barn', 1, { matchBlockMinutes: 75, matchParts: [0] }),
  T('j2016', 'J2016', 'Barn', 2, { matchBlockMinutes: 75, matchParts: [1] }),
  T('g2015', 'G2015', 'Barn', 3, { matchBlockMinutes: 75, matchParts: [0] }),
  T('j2015', 'J2015', 'Barn', 4, { matchBlockMinutes: 75, matchParts: [1] }),
  T('g2014', 'G2014', 'Barn', 5, { matchBlockMinutes: 90, matchParts: [0, 2] }),
  T('j2014', 'J2014', 'Barn', 6, { matchBlockMinutes: 90, matchParts: [1, 3] }),
  T('g13', 'G13', 'Ungdom', 7, { matchParts: [0, 1] }),
  T('j13', 'J13', 'Ungdom', 8, { matchParts: [2, 3] }),
  T('g15', 'G15', 'Ungdom', 9),
  T('j15', 'J15', 'Ungdom', 10),
  T('g16', 'G16', 'Ungdom', 11),
  T('damer', 'A-lag damer', 'Voksen', 12),
  T('herrer', 'A-lag herrer', 'Voksen', 13),
  T('senior2', 'Herrer 2', 'Voksen', 14),
  T('nabo-j12', 'Nabo IL J12', 'Eksterne lag', 15, { external: true, org: 'Nabo IL', icalUrl: '' }),
  T('nabo-g16', 'Nabo IL G16', 'Eksterne lag', 16, { external: true, org: 'Nabo IL', icalUrl: '' }),
];

// Faste treningstider: [ukedager, fra, til, bane, deler, lag]. Lagt opp så det er ledige tider igjen å booke.
const plan = [
  [[0, 2], '17:00', '18:15', 'kg1', [0], 'g2014'], [[0, 2], '17:00', '18:15', 'kg1', [1], 'j2014'],
  [[0, 2], '17:00', '18:15', 'kg1', [2], 'g2015'], [[0, 2], '17:00', '18:15', 'kg1', [3], 'j2015'],
  [[0, 2], '18:15', '19:45', 'kg1', [0, 1], 'g13'], [[0, 2], '18:15', '19:45', 'kg1', [2, 3], 'j13'],
  [[0, 2], '19:45', '21:15', 'kg1', [0, 1, 2, 3], 'g16'],
  [[1, 3], '17:00', '18:30', 'kg1', [0, 1], 'g15'], [[1, 3], '17:00', '18:30', 'kg1', [2, 3], 'j15'],
  [[1, 3], '18:30', '20:00', 'kg1', [0, 1, 2, 3], 'damer'], [[1, 3, 4], '20:00', '21:30', 'kg1', [0, 1, 2, 3], 'herrer'],
  [[1, 3], '17:00', '18:00', 'kg2', [0], 'g2016'], [[1, 3], '17:00', '18:00', 'kg2', [1], 'j2016'],
  [[0, 2], '19:30', '21:00', 'kg2', [0, 1], 'senior2'],
  [[0], '16:00', '17:00', 'hallen', [0], 'g2016'], [[2], '16:00', '17:00', 'hallen', [0], 'j2016'],
  [[3], '19:00', '20:00', 'hallen', [0], 'nabo-j12'], [[1], '20:00', '21:30', 'hallen', [0], 'nabo-g16'],
  [[4], '17:00', '18:30', 'sju', [0], 'g2014'], [[4], '17:00', '18:30', 'sju', [1], 'j2014'],
];

export function seed() {
  const c = `clubs/${DEMO_CLUB_ID}`;
  const today = osloDay(Date.now());
  const s = {};
  const season = Number(today.slice(5, 7)) >= 7 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  s[c] = {
    name: 'Eksempel IL', shortName: 'EIL', primaryColor: '#1D4F91', logoUrl: LOGO, bookingMode: 'direct',
    lockerRooms: ['1', '2', '3', '4', 'Dommer'], dayStartHour: 12, dayEndHour: 22, reminders: true, groupColors: {},
    dugnadKeepDays: 365,
    suggestionBox: { enabled: true },
    dugnadTemplates: [
      { id: 'herrer', name: 'Kamp A-lag herrer', teamId: 'herrer', arriveMinutes: 90, doneMinutes: 120, roles: [{ label: 'Billettsalg', count: 3 }, { label: 'Kiosk', count: 4 }, { label: 'Vakt', count: 4 }] },
      { id: 'damer', name: 'Kamp A-lag damer', teamId: 'damer', arriveMinutes: 75, doneMinutes: 120, roles: [{ label: 'Billettsalg', count: 2 }, { label: 'Kiosk', count: 3 }, { label: 'Vakt', count: 2 }] },
    ],
    rental: {
      intro: 'Festsalen i klubbhuset har plass til 60 personer, og egner seg til selskaper, kurs og møter. Leien inkluderer kjøkken med dekketøy og glass.',
      terms: [
        'Medlemsrabatt: Medlemmer får 20 % rabatt på ordinær leiepris.',
        '',
        '• Lokalet er booket når leien er betalt.',
        '• Rigging og rydding skjer innenfor leieperioden.',
        '• Leietaker rydder og vasker etter bruk. Mangelfull rengjøring etterfaktureres.',
        '• Skader meldes til klubben så snart som mulig.',
      ].join('\n'),
      paymentInfo: 'Leien betales på forhånd. Du får betalingsinformasjon sammen med bekreftelsen.',
      memberDiscount: 20, updatedAt: 1,
    },
    usageReport: { fieldIds: ['hallen', 'kg1'], periods: [
      { label: `Høst ${season}`, from: `${season}-10-19`, to: `${season}-12-31` },
      { label: `Vinter ${season + 1}`, from: `${season + 1}-01-01`, to: `${season + 1}-04-01` },
    ] },
    rosterChecks: [{ id: 'dep', label: 'Depositum drakt betalt' }, { id: 'drakt', label: 'Drakt levert' }, { id: 'avg', label: 'Treningsavgift betalt' }],
    refereeFees: [{ id: 'f5', label: '5er-kamp', amount: 200 }, { id: 'f7', label: '7er-kamp', amount: 300 }, { id: 'f9', label: '9er-kamp', amount: 400 }, { id: 'f11', label: '11er-kamp', amount: 600 }],
  };
  for (const f of fields) s[`${c}/fields/${f.id}`] = f.data;
  for (const t of teams) s[`${c}/teams/${t.id}`] = t.data;
  const teamName = (id) => teams.find((t) => t.id === id)?.data.name ?? id;

  // Personer (oppdiktet). Samme brukere som i demostripen (fake-auth.js).
  s[`${c}/members/demo-admin`] = { role: 'admin', teamIds: ['g2014'], name: 'Kari Nordmann', email: 'baneansvarlig@example.no', createdAt: 0, titles: ['Lagleder'] };
  s[`${c}/members/u2`] = { role: 'leader', teamIds: ['g16', 'j15'], name: 'Ola Hansen', email: 'ola@example.no', createdAt: 0, titles: ['Trener'] };
  s[`${c}/members/u3`] = { role: 'leader', teamIds: ['nabo-j12', 'nabo-g16'], name: 'Eva Berg', email: 'eva@example.no', createdAt: 0 };
  s[`${c}/members/u4`] = { role: 'leader', teamIds: ['g2014'], name: 'Lars Moen', email: 'lars@example.no', createdAt: 0, titles: ['Trener'] };
  s[`${c}/members/u5`] = { role: 'leader', teamIds: ['g2014', 'g16'], name: 'Hilde Strand', email: 'hilde@example.no', createdAt: 0, titles: ['Dugnadsansvarlig'] };
  // Speilingen som Cloud Functions lager (onMemberWrite): navn og roller, uten e-post.
  for (const [k, m] of Object.entries(s)) {
    if (!k.startsWith(`${c}/members/`)) continue;
    s[`${c}/staff/${k.split('/').pop()}`] = { name: m.name, teamIds: m.teamIds, titles: m.titles ?? [], role: m.role };
  }
  s[`${c}/invites/per@example.no`] = { email: 'per@example.no', role: 'leader', teamIds: ['j13'], name: 'Per Olsen', createdAt: 0 };
  s['users/demo-admin'] = { email: 'baneansvarlig@example.no', name: 'Kari Nordmann', clubs: { [DEMO_CLUB_ID]: 'admin' } };
  s['users/u2'] = { email: 'ola@example.no', name: 'Ola Hansen', clubs: { [DEMO_CLUB_ID]: 'leader' } };
  s['users/u3'] = { email: 'eva@example.no', name: 'Eva Berg', clubs: { [DEMO_CLUB_ID]: 'leader' } };

  let n = 0;
  const b = (day, fieldId, parts, teamId, title, from, to, extra = {}) => {
    const id = `b${++n}`;
    s[`${c}/bookings/${id}`] = {
      fieldId, parts, teamId, title, kind: 'training', source: 'manual', status: 'confirmed',
      start: atLocal(day, from), end: atLocal(day, to), day, lockerRooms: [], note: '', seriesId: null, createdAt: 0, updatedAt: 0, ...extra,
    };
    return id;
  };

  // Forslagskassen
  s[`${c}/suggestions/f1`] = { message: 'Kan vi få en tavle i klubbhuset som viser hvilke garderober lagene har i dag?', name: '', email: '', status: 'new', deleteAfter: addDays(today, 365), createdAt: Date.now() - 86400000, updatedAt: Date.now() - 86400000 };
  s[`${c}/suggestions/f2`] = { message: 'Fint om foreldre kunne få påminnelse dagen før dugnaden.', name: 'Ola Foreldre', email: 'ola@example.no', status: 'read', deleteAfter: addDays(today, 365), createdAt: Date.now() - 5 * 86400000, updatedAt: Date.now() - 4 * 86400000 };

  const saturday = addDays(today, (5 - weekdayOf(today) + 7) % 7 || 7);
  const friday = addDays(today, (4 - weekdayOf(today) + 7) % 7 || 7);
  const extras = [
    [saturday, 'kg1', [0, 2], 'g2014', 'Eksempel G2014 – Nabo IL', '12:00', '13:30', { kind: 'match', source: 'fiks', lockerRooms: ['3', '4'] }],
    [saturday, 'kg1', [1, 3], 'j2014', 'Eksempel J2014 – Sørby', '12:00', '13:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
    [friday, 'kg2', [0], 'j15', 'J15', '18:30', '20:00', { status: 'pending', note: 'Ekstraøkt før cup' }],
    [today, 'motesal', [0], null, 'Styremøte', '19:00', '21:00', { kind: 'event' }],
    [addDays(today, 3), 'hallen', [0], 'nabo-j12', 'Nabo IL J12', '20:00', '21:00', { status: 'pending', note: 'Ekstra økt før cup' }],
    [addDays(today, 10), 'kg1', [0, 1, 2, 3], 'herrer', 'Eksempel – Vestby (treningskamp)', '17:30', '19:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
    [addDays(today, 17), 'kg1', [0, 1, 2, 3], 'damer', 'Eksempel – Østli (treningskamp)', '13:30', '15:30', { kind: 'match', source: 'fiks', lockerRooms: ['1', '2'] }],
  ];
  const taken = new Set();
  for (const [day, fieldId, parts, , , from, to] of extras) for (const id of slotIds(fieldId, parts, atLocal(day, from), atLocal(day, to))) taken.add(id);
  // Conflict: en trening som må flyttes fordi en kamp er lagt på samme tid.
  const conflictDay = addDays(today, 2);
  for (const id of slotIds('kg2', [0, 1], atLocal(conflictDay, '15:30'), atLocal(conflictDay, '17:00'))) taken.add(id);

  // Ukentlige serier, fra to uker tilbake til fire måneder fram.
  const first = addDays(today, -14);
  plan.forEach(([days, from, to, fieldId, parts, teamId], i) => {
    for (const wd of days) {
      const seriesId = `serie${i}-${wd}`;
      let day = first;
      while (weekdayOf(day) !== wd) day = addDays(day, 1);
      for (; day <= addDays(today, 120); day = addDays(day, 7)) {
        const ids = slotIds(fieldId, parts, atLocal(day, from), atLocal(day, to));
        if (ids.some((x) => taken.has(x))) continue;
        ids.forEach((x) => taken.add(x));
        b(day, fieldId, parts, teamId, teamName(teamId), from, to, { seriesId });
      }
    }
  });
  const extraIds = extras.map(([day, ...rest]) => b(day, ...rest));
  b(conflictDay, 'kg2', [0, 1], 'g2015', 'G2015', '15:30', '17:00', { status: 'conflict', conflictReason: 'Kamp fra fotball.no: Eksempel J16 – Vestby 15:30–17:30' });

  // Gressbanen er stengt for vinteren.
  s[`${c}/closures/vinter-gress`] = { fieldId: 'gress', parts: [], start: atLocal(addDays(today, -30), '00:00'), end: atLocal(addDays(today, 110), '00:00'), reason: 'Vintersesong', createdBy: 'x', createdAt: 0 };

  // Dugnader
  const barn = teams.filter((t) => t.data.group === 'Barn').map((t) => t.id);
  const dg = (id, d) => { s[`${c}/dugnads/${id}`] = { createdBy: 'demo-admin', createdAt: 0, updatedAt: 0, ...d }; };
  dg('d1', { kind: 'sale', title: 'Salg av dopapir og kaffe', day: addDays(today, 21), teamIds: barn,
    note: 'Hver spiller selger 10 pakker. Varene hentes i klubbhuset.' });
  dg('d2', { kind: 'match', title: 'Kampdugnad: Eksempel – Vestby (treningskamp)', day: addDays(today, 10), from: '16:00', to: '20:00', place: 'Kunstgress 1',
    teamIds: ['g2014', 'j13', 'g2016'], perTeam: { g2014: 4, j13: 4, g2016: 3 }, roles: [{ label: 'Billettsalg', count: 3 }, { label: 'Kiosk', count: 4 }, { label: 'Vakt', count: 4 }],
    matchBookingId: extraIds[5], templateId: 'herrer', note: 'Oppmøte ved kiosken. Vester ligger i boden.' });
  dg('d3', { kind: 'other', title: 'Rydding av garderober og klubbhus', day: addDays(today, 5), from: '09:00', to: '12:00', place: 'Klubbhuset',
    teamIds: ['g2014', 'g15', 'g16'], perTeam: { g2014: 4, g15: 4, g16: 4 }, note: 'Vaskemidler og søppelsekker står i boden.' });
  dg('d4', { kind: 'match', title: 'Kampdugnad: Eksempel – Østli (seriekamp)', day: addDays(today, 3), from: '17:00', to: '21:00', place: 'Kunstgress 1',
    teamIds: ['g16', 'j15'], perTeam: { g16: 6, j15: 6 }, roles: [{ label: 'Kiosk', count: 4 }, { label: 'Billettsalg', count: 3 }, { label: 'Vakt', count: 5 }],
    templateId: 'herrer', note: 'Oppmøte i kiosken. Ta med varme klær.' });
  const su = (id, dugnadId, teamId, role, name, attended) => {
    const d = s[`${c}/dugnads/${dugnadId}`];
    s[`${c}/dugnadSignups/${id}`] = { dugnadId, day: d.day, teamId, role, name, tokenHash: 'demo', deleteAfter: addDays(d.day, 365), createdAt: Date.now() - 86400e3, ...(attended !== undefined ? { attended } : {}) };
    d.taken = { ...d.taken, [role]: (d.taken?.[role] ?? 0) + 1 };
    d.takenByTeam = { ...d.takenByTeam, [teamId]: (d.takenByTeam?.[teamId] ?? 0) + 1 };
  };
  su('s1', 'd4', 'g16', 'Kiosk', 'Mona Berg');
  su('s2', 'd4', 'g16', 'Kiosk', 'Trond Lie');
  su('s3', 'd4', 'j15', 'Vakt', 'Siri Dahl');
  su('s4', 'd4', 'g16', 'Billettsalg', 'Jon Moen');
  su('s5', 'd2', 'g2014', 'Kiosk', 'Line Haug');
  su('s6', 'd2', 'j13', 'Vakt', 'Per Strand');
  su('s7', 'd3', 'g16', '', 'Eva Bakke');
  dg('d5', { kind: 'match', title: 'Kampdugnad: Eksempel – Nordvik', day: addDays(today, -9), from: '16:00', to: '20:00', place: 'Kunstgress 1',
    teamIds: ['g16', 'j15', 'g2014'], perTeam: { g16: 4, j15: 4, g2014: 4 }, roles: [{ label: 'Kiosk', count: 6 }, { label: 'Vakt', count: 6 }], templateId: 'herrer' });
  su('s8', 'd5', 'g16', 'Kiosk', 'Mona Berg', true);
  su('s9', 'd5', 'g16', 'Vakt', 'Trond Lie', true);
  su('s10', 'd5', 'g16', 'Vakt', 'Jon Moen', false);
  su('s11', 'd5', 'j15', 'Kiosk', 'Siri Dahl', true);
  su('s12', 'd5', 'j15', 'Kiosk', 'Anne Holm');
  su('s13', 'd5', 'g2014', 'Vakt', 'Line Haug', true);

  // Forespørsel om leie
  const rd = addDays(today, 12);
  s[`${c}/rentalRequests/r1`] = { fieldId: 'festsal', start: atLocal(rd, '15:00'), end: atLocal(rd, '18:00'), day: rd, name: 'Eksempel Eksempelsen', email: 'eksempel@example.no',
    purpose: 'Bursdag for 15 barn (10 år). Trenger kjøkkenet.', ...(weekdayOf(rd) < 5 ? { option: 'Ukedag', price: 750 } : { option: 'Lørdag eller søndag', price: 2000, member: true }),
    termsVersion: 1, status: 'new', deleteAfter: addDays(rd, 90), createdAt: Date.now() - 3 * 3600e3, updatedAt: Date.now() - 3 * 3600e3 };

  // Lagside
  s[`${c}/teamPages/g2014`] = { updatedAt: Date.now(), updatedBy: 'demo-admin', sections: [
    { id: 'om', kind: 'text', title: 'Om laget', visibility: 'public', pos: 0,
      body: 'G2014 er for gutter født 2014. Vi trener tre ganger i uka gjennom vinteren, og spiller seriekamper og to cuper i sesongen.\n\nHusk drikkeflaske og leggskinn på alle treninger.' },
    { id: 'mote', kind: 'dates', title: 'Foreldremøter og arrangementer', visibility: 'public', pos: 1, dates: [
      { day: addDays(today, 9), from: '19:00', to: '20:00', title: 'Foreldremøte før vintersesongen', place: 'Møterommet' },
      { day: addDays(today, 30), title: 'Juleavslutning', place: 'Klubbhuset' },
    ] },
    { id: 'lenker', kind: 'links', title: 'Nyttige lenker', visibility: 'public', pos: 2, links: [{ label: 'Terminliste på fotball.no', url: 'https://www.fotball.no/' }] },
  ] };
  s[`${c}/teamPagesInternal/g2014`] = { updatedAt: Date.now(), updatedBy: 'demo-admin', sections: [
    { id: 'intern', kind: 'text', title: 'Internt for trenere og lagledere', visibility: 'internal', pos: 3, body: 'Nøkkel til ballbuen henger i klubbhuset.' },
  ] };

  // Sponsorer (oppdiktede firmaer) og samkjøring til bortekamper
  const svg = (text, color) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96"><rect width="240" height="96" rx="12" fill="${color}"/><text x="120" y="60" font-family="Arial" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">${text}</text></svg>`);
  [['sp1', 'Elektro Demo', svg('ELEKTRO', '#1d4f91'), [], 0], ['sp2', 'Bakeriet', svg('Bakeriet', '#b5532a'), [], 1], ['sp3', 'Rørlegger Hansen', svg('RØR', '#2b6e1f'), ['g2014'], 2]]
    .forEach(([id, name, logoUrl, teamIds, order]) => { s[`${c}/sponsors/${id}`] = { name, logoUrl, url: 'https://example.com', teamIds, active: true, order, createdAt: Date.now(), updatedAt: Date.now() }; });
  const away = (id, teamId, title, location, days, time) => {
    const day = addDays(today, days);
    s[`${c}/awayMatches/${id}`] = { teamId, title, location, kickoff: atLocal(day, time), day, deleteAfter: addDays(day, 1), updatedAt: Date.now() };
  };
  away('a1', 'g2014', 'Nabo IL – G2014', 'Nabo kunstgress', 3, '12:00');
  away('a2', 'g2014', 'Fjellby – G2014', 'Fjellby stadion', 10, '11:00');
  away('a3', 'g13', 'Vestby – G13', 'Vestby arena', 5, '14:30');
  [['r1', 'a1', 'offer', 'Lise', 3, 'Kjører fra skolen kl. 10.45'], ['r2', 'a1', 'need', 'Ahmed', 1, ''], ['r3', 'a1', 'offer', 'Per', 2, '']]
    .forEach(([id, matchId, kind, name, seats, note]) => { s[`${c}/rides/${id}`] = { matchId, teamId: 'g2014', kind, name, seats, note, kickoff: 0, deleteAfter: addDays(today, 30), tokenHash: 'demo', createdAt: Date.now() - 3600e3 }; });

  s[`${c}/meta/sync`] = { lastRunAt: atLocal(today, '03:00'), ok: true, teams: 8, events: 42, created: 2, updated: 1, removed: 0, conflicts: 1, errors: [] };
  s[`${c}/log/l1`] = { at: Date.now() - 3600e3, action: 'create', text: 'Kari Nordmann la inn vinterplanen som faste treningstider' };
  s[`${c}/log/l2`] = { at: Date.now() - 7200e3, action: 'sync', text: 'Kamper fra fotball.no: 2 nye, 1 endret, 0 fjernet, 1 konflikt.' };
  s['users/demo-admin/notifications/n1'] = { title: 'Kamp kolliderer med booking', body: 'Eksempel J16 – Vestby er lagt på Kunstgress 2. G2015 må flyttes.', clubId: DEMO_CLUB_ID, createdAt: Date.now() - 5 * 3600e3, read: false };
  s['users/u2/notifications/n1'] = { title: 'Venter på godkjenning', body: 'J15 på Kunstgress 2 fredag 18:30–20:00. Du får beskjed når baneansvarlig har svart.', clubId: DEMO_CLUB_ID, createdAt: Date.now() - 2 * 3600e3, read: false };

  // Spillere og dommere (oppdiktet)
  const fn = ['Emma', 'Noah', 'Nora', 'Jakob', 'Sofie', 'Filip', 'Ella', 'Lucas', 'Olivia', 'Emil', 'Maja', 'Oskar', 'Ingrid', 'Aksel', 'Frida', 'William'];
  const ln = ['Hansen', 'Johansen', 'Olsen', 'Larsen', 'Andersen', 'Pedersen', 'Nilsen', 'Kristiansen', 'Jensen', 'Karlsen', 'Berg', 'Haugen'];
  let pn = 0;
  const roster = (teamId, count, birthYear, special = {}) => {
    for (let i = 0; i < count; i++) {
      const k = pn++;
      s[`${c}/players/p${k}`] = { teamId, name: `${fn[(k * 7) % fn.length]} ${ln[(k * 5) % ln.length]}`, birthYear,
        checks: { dep: k % 5 !== 0, drakt: k % 4 !== 0, avg: k % 3 !== 0 }, updatedAt: 0, ...(special[i] ?? {}) };
    }
  };
  roster('g2014', 14, 2014, { 0: { position: 'Keeper' }, 1: { position: 'Forsvar' }, 2: { position: 'Midtbane', out: true }, 3: { request: 'remove', requestNote: 'Har sluttet' } });
  roster('g16', 18, 2010);
  roster('j15', 16, 2011, { 0: { request: 'add', requestNote: 'Ny fra januar', checks: {} } });
  const refs = [['r1', 'Thomas Lie', '12345678008'], ['r2', 'Sara Moen', '98765432006'], ['r3', 'Jonas Dahl', '15032220018'], ['r4', 'Hanna Bakke', '22801150008']];
  for (const [id, name, accountNo] of refs) s[`${c}/referees/${id}`] = { name, accountNo, active: true };
  s[`${c}/internal/referees`] = { list: refs.map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'nb')) };
  const past = [
    [addDays(today, -3), 'kg1', [0, 1, 2, 3], 'g16', 'Eksempel G16 – Vestby', '18:00', '19:45'],
    [addDays(today, -6), 'kg1', [0, 1], 'j15', 'Eksempel J15 – Nordvik', '12:00', '13:30'],
    [addDays(today, -10), 'kg1', [2, 3], 'g2014', 'Eksempel G2014 – Sørby', '13:00', '14:15'],
    [addDays(today, -13), 'kg1', [0, 1, 2, 3], 'g16', 'Eksempel G16 – Østli', '17:00', '18:45'],
  ].map(([day, fieldId, parts, teamId, title, from, to]) => b(day, fieldId, parts, teamId, title, from, to, { kind: 'match', source: 'fiks' }));
  const pm = (id, i, extra) => {
    const bk = s[`${c}/bookings/${past[i]}`];
    s[`${c}/refereePayouts/${id}`] = { teamId: bk.teamId, bookingId: past[i], match: bk.title, day: bk.day, createdBy: 'u2', createdAt: 0, updatedAt: 0, ...extra };
  };
  pm('rp1', 0, { refereeId: 'r1', name: 'Thomas Lie', feeLabel: '11er-kamp', amount: 600, status: 'new' });
  pm('rp2', 3, { refereeId: 'r1', name: 'Thomas Lie', feeLabel: '11er-kamp', amount: 600, status: 'approved' });
  pm('rp3', 2, { name: 'Mats Engen', accountNo: '30001230006', feeLabel: '7er-kamp', amount: 300, note: 'Dommer fra Sørby', status: 'approved', createdBy: 'demo-admin' });

  // Treningsønsker for neste periode
  const rf = addDays(today, 30);
  s[`${c}/trainingRounds/var`] = {
    title: 'Treningstider våren', from: rf, to: addDays(rf, 120), deadline: addDays(today, 10),
    intro: 'Kunstgresset er åpent hele våren. Hallen er forbeholdt de yngste lagene på hverdager før kl. 18. Send ønsker innen fristen.',
    teamIds: ['g2014', 'j2014', 'g13', 'j13', 'g15', 'j15', 'g16'], fieldIds: ['kg1', 'kg2', 'sju', 'hallen'],
    priorities: 3, maxSessions: 3, status: 'open', sentAt: Date.now() - 3 * 86400000, createdAt: Date.now() - 4 * 86400000, updatedAt: Date.now() - 3 * 86400000,
  };
  const ws = (weekday, start, end, fieldId, share) => ({ weekday, start, end, fieldId, share });
  const wish = (teamId, sessions, options, note = '') => {
    s[`${c}/trainingWishes/var_${teamId}`] = { roundId: 'var', teamId, sessions, options: options.map((slots) => ({ slots })), note, updatedAt: Date.now() - 86400000, updatedBy: 'demo' };
  };
  wish('g16', 3, [
    [ws(0, '18:00', '19:30', 'kg1', 2), ws(2, '18:00', '19:30', 'kg1', 2), ws(3, '18:00', '19:30', 'kg1', 2)],
    [ws(0, '19:30', '21:00', 'kg1', 2), ws(2, '19:30', '21:00', 'kg1', 2), ws(3, '19:30', '21:00', 'kg2', 1)],
  ], 'Onsdag kan byttes med tirsdag ved behov.');
  wish('g15', 3, [
    [ws(0, '18:00', '19:30', 'kg1', 2), ws(2, '18:00', '19:30', 'kg1', 2), ws(3, '18:00', '19:30', 'kg1', 2)],
    [ws(1, '18:00', '19:30', 'kg1', 2), ws(2, '18:00', '19:30', 'kg2', 1), ws(3, '18:00', '19:30', 'kg2', 1)],
  ]);
  wish('g13', 2, [
    [ws(0, '18:00', '19:30', 'kg1', 2), ws(3, '18:00', '19:30', 'kg1', 2)],
    [ws(1, '17:00', '18:30', 'kg2', 2), ws(3, '17:00', '18:30', 'kg2', 2)],
    [ws(1, '17:00', '18:30', 'sju', 1), ws(4, '17:00', '18:30', 'sju', 1)],
  ]);
  wish('g2014', 2, [
    [ws(1, '17:00', '18:15', 'kg1', 4), ws(3, '17:00', '18:15', 'kg1', 4)],
    [ws(1, '17:00', '18:15', 'sju', 2), ws(3, '17:00', '18:15', 'sju', 2)],
  ]);
  wish('j13', 2, [[ws(1, '17:00', '18:15', 'kg1', 2), ws(3, '17:00', '18:15', 'kg1', 2)]], 'Deler gjerne bane med G2014.');
  wish('j2014', 2, [
    [ws(0, '17:00', '18:15', 'hallen', 1), ws(2, '17:00', '18:15', 'hallen', 1)],
    [ws(1, '16:00', '17:15', 'hallen', 1), ws(4, '16:00', '17:15', 'hallen', 1)],
  ]);
  return s;
}
