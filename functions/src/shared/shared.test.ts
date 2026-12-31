import { describe, it, expect } from 'vitest';
import { fromOslo, osloDay, osloTime, atLocal, addDays, weekdayOf, formatDayLong } from './time';
import { normalizeParts, partsLabel, slotIds, validateRange, displayOrder, SLOT_MS } from './slots';
import { parseIcal, buildIcal } from './ical';
import { planMatches, matchField, matchBookingId } from './fixtures';
import type { Field, Team } from './model';
import { GROUP_PALETTE, assignGroupColors, groupsInOrder, contrast } from './colors';
import { rentalPrice, validateRental, optionPrice, withDiscount, rentalTimes, optionErrors, splitByDay, describeOption } from './rental';
import { atLocal as at2 } from './time';
import { splitCount, totalNeeded, dugnadFromMatch, templateFor, validateDugnad, spotsLeft, hasSignup, validateSignup, keepDays, attendanceByTeam } from './dugnad';
import { usageByTeam, usageRange, formatHours } from './usage';
import { validAccountNo, formatAccountNo, groupPayouts, parsePlayerList } from './referee';

describe('tid i Oslo', () => {
  it('regner vintertid (UTC+1)', () => {
    const ms = fromOslo(2026, 11, 12, 18, 0);
    expect(new Date(ms).toISOString()).toBe('2026-11-12T17:00:00.000Z');
    expect(osloDay(ms)).toBe('2026-11-12');
    expect(osloTime(ms)).toBe('18:00');
  });
  it('regner sommertid (UTC+2)', () => {
    expect(new Date(fromOslo(2026, 6, 1, 18, 0)).toISOString()).toBe('2026-06-01T16:00:00.000Z');
  });
  it('holder klokkeslettet over sommertid-skiftet', () => {
    // Siste søndag i mars 2027 er 28. mars.
    const before = atLocal('2027-03-25', '18:00');
    const after = atLocal(addDays('2027-03-25', 7), '18:00');
    expect(osloTime(before)).toBe('18:00');
    expect(osloTime(after)).toBe('18:00');
    expect(after - before).toBe(7 * 24 * 3600 * 1000 - 3600 * 1000);
  });
  it('ukedager og formatering', () => {
    expect(weekdayOf('2026-11-12')).toBe(3);
    expect(formatDayLong('2026-11-12')).toBe('torsdag 12. november');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('banedeler og luker', () => {
  it('normaliserer banedeler', () => {
    expect(normalizeParts(4, [])).toEqual([0, 1, 2, 3]);
    expect(normalizeParts(4, [2, 0, 2])).toEqual([0, 2]);
    expect(() => normalizeParts(2, [2])).toThrow();
  });
  it('gir lesbare navn', () => {
    expect(partsLabel(4, [0, 2])).toBe('Halv A');
    expect(partsLabel(4, [1, 3])).toBe('Halv B');
    expect(partsLabel(4, [3])).toBe('Kvart B nedre');
    expect(partsLabel(4, [0, 1, 2, 3])).toBe('Hel');
    expect(partsLabel(2, [1])).toBe('Halv B');
    expect(displayOrder(4)).toEqual([0, 2, 1, 3]);
  });
  it('lager én luke per kvarter per banedel', () => {
    const start = atLocal('2026-11-12', '17:30');
    const end = atLocal('2026-11-12', '19:00');
    const ids = slotIds('kg1', [0, 2], start, end);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
    expect(ids[0]).toBe(`kg1_0_${start / SLOT_MS}`);
  });
  it('to bookinger på samme banedel og tid får samme luker', () => {
    const s = atLocal('2026-11-12', '18:00');
    const a = slotIds('kg1', [0, 1, 2, 3], s, s + 2 * SLOT_MS);
    const b = slotIds('kg1', [1, 3], s + SLOT_MS, s + 3 * SLOT_MS);
    expect(a.filter((x) => b.includes(x))).toHaveLength(2);
  });
  it('avviser ugyldige tider', () => {
    const s = atLocal('2026-11-12', '18:00');
    expect(() => validateRange(s, s)).toThrow();
    expect(() => validateRange(s + 60000, s + SLOT_MS)).toThrow();
    expect(() => validateRange(s, s + SLOT_MS)).not.toThrow();
  });
});

const SAMPLE = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//NFF//Fotball.no//NO',
  'BEGIN:VEVENT',
  'UID:kamp-123456@fotball.no',
  'DTSTART;TZID=Europe/Oslo:20261115T130000',
  'DTEND;TZID=Europe/Oslo:20261115T143000',
  'SUMMARY:Hønefoss G14 - Ringerike G14',
  'LOCATION:AKA Arena\\, Kunstgress 1',
  'DESCRIPTION:Seriekamp\\nTurnering: G14 1. div',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:kamp-654321@fotball.no',
  'DTSTART:20261121T110000Z',
  'DURATION:PT1H30M',
  'SUMMARY:Jevnaker G14 - Hønefoss G14',
  'LOCATION:Jevnaker kunstgress',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:kamp-999@fotball.no',
  'DTSTART:20261128T110000Z',
  'SUMMARY:Avlyst kamp',
  'LOCATION:AKA Arena',
  'STATUS:CANCELLED',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:lang-linje@fotball.no',
  'DTSTART:20261129T120000',
  'SUMMARY:En veldig lang tittel som er brettet over flere linjer slik kalende',
  ' rprogrammer gjør det',
  'LOCATION:Kunstgress 2',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('iCal', () => {
  it('leser kamper fra fotball.no-format', () => {
    const ev = parseIcal(SAMPLE);
    expect(ev).toHaveLength(4);
    expect(ev[0].summary).toBe('Hønefoss G14 - Ringerike G14');
    expect(ev[0].location).toBe('AKA Arena, Kunstgress 1');
    expect(ev[0].description).toContain('\n');
    expect(new Date(ev[0].start).toISOString()).toBe('2026-11-15T12:00:00.000Z');
    expect(ev[1].end! - ev[1].start).toBe(90 * 60000);
    expect(ev[2].cancelled).toBe(true);
    expect(ev[3].summary).toContain('kalenderprogrammer');
    expect(osloTime(ev[3].start)).toBe('12:00');
  });
  it('skriver gyldig iCal som kan leses tilbake', () => {
    const s = atLocal('2026-11-12', '17:30');
    const out = buildIcal('G14 – HBK', [
      { uid: 'b1@klubbhuset', start: s, end: s + 90 * 60000, summary: 'G14, trening; hel', location: 'Kunstgress 1', description: 'Garderobe: 2\nHusk vester' },
    ]);
    expect(out).toContain('BEGIN:VCALENDAR');
    expect(out).toContain('SUMMARY:G14\\, trening\\; hel');
    const long = buildIcal('x', [{ uid: 'u', start: s, end: s + SLOT_MS, summary: 'Æøå '.repeat(40) }]);
    for (const line of long.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(parseIcal(long)[0].summary).toBe('Æøå '.repeat(40).trim());
    const back = parseIcal(out);
    expect(back[0].start).toBe(s);
    expect(back[0].summary).toBe('G14, trening; hel');
    expect(back[0].description).toBe('Garderobe: 2\nHusk vester');
  });
});

describe('kamper til bookinger', () => {
  const fields: Array<{ id: string; field: Field }> = [
    { id: 'kg1', field: { name: 'Kunstgress 1', parts: 4, order: 1, matchNames: ['AKA Arena', 'Kunstgress 1'], active: true } },
    { id: 'kg2', field: { name: 'Kunstgress 2', parts: 4, order: 2, matchNames: ['Kunstgress 2'], active: true } },
  ];
  const team: Team = { name: 'G14', icalUrl: 'x', matchBlockMinutes: 120, warmupMinutes: 30, active: true, order: 1 };

  it('finner riktig bane ut fra stedet', () => {
    expect(matchField('AKA Arena, Kunstgress 1', fields)?.id).toBe('kg1');
    expect(matchField('aka arena', fields)?.id).toBe('kg1');
    expect(matchField('Jevnaker kunstgress', fields)).toBeNull();
    expect(matchField('Kunstgress 2', fields)?.id).toBe('kg2');
  });
  it('legger bare inn hjemmekamper, med oppvarming, og hopper over avlyste', () => {
    const now = Date.UTC(2026, 10, 10);
    const plan = planMatches(parseIcal(SAMPLE), team, fields, { now, horizonDays: 60 });
    expect(plan.map((p) => p.fieldId)).toEqual(['kg1', 'kg2']);
    expect(osloTime(plan[0].start)).toBe('12:30');
    expect(osloTime(plan[0].end)).toBe('14:30');
    expect(plan[0].parts).toEqual([0, 1, 2, 3]);
  });
  it('bruker bare valgte banedeler for småbanekamper', () => {
    const now = Date.UTC(2026, 10, 10);
    const plan = planMatches(parseIcal(SAMPLE), { ...team, matchParts: [0, 2] }, fields, { now, horizonDays: 60 });
    expect(plan[0].parts).toEqual([0, 2]);
  });
  it('begrenser urimelige kamplengder', () => {
    const now = Date.UTC(2026, 10, 10);
    const plan = planMatches(parseIcal(SAMPLE), { ...team, matchBlockMinutes: -30, warmupMinutes: -5 }, fields, { now, horizonDays: 60 });
    expect(plan[0].end - plan[0].start).toBe(15 * 60000);
  });
  it('lager stabile id-er som er gyldige i Firestore', () => {
    const a = matchBookingId('g14', 'kamp-123456@fotball.no');
    expect(a).toBe(matchBookingId('g14', 'kamp-123456@fotball.no'));
    expect(a).not.toBe(matchBookingId('g14', 'kamp-123457@fotball.no'));
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

import { weeklySchedule } from './schedule';
import type { Booking } from './model';

describe('faste treningstider', () => {
  const mk = (day: string, from: string, to: string, extra: Partial<Booking> = {}): Booking => ({
    fieldId: 'kg1', parts: [0, 2], teamId: 'g14', title: 'G14', kind: 'training', source: 'manual', status: 'confirmed',
    start: atLocal(day, from), end: atLocal(day, to), day, lockerRooms: [], createdBy: null, createdAt: 0, updatedAt: 0, seriesId: 's1', ...extra,
  });
  it('slår sammen en serie til én rad per ukedag, også over sommertid', () => {
    // 2026-03-24 og 2026-03-31 er tirsdager, på hver sin side av skiftet til sommertid.
    const rows = weeklySchedule([
      mk('2026-03-31', '17:30', '19:00'),
      mk('2026-03-24', '17:30', '19:00'),
      mk('2026-03-26', '18:00', '19:30', { seriesId: 's2', status: 'pending' }),
      mk('2026-03-27', '18:00', '19:30', { seriesId: null }),
      mk('2026-03-28', '18:00', '19:30', { seriesId: 's3', status: 'cancelled' }),
      mk('2026-03-29', '12:00', '14:00', { seriesId: 's4', kind: 'match' }),
    ]);
    expect(rows.map((r) => [r.seriesId, r.weekday, r.from, r.to, r.firstDay, r.lastDay, r.count, r.pending])).toEqual([
      ['s1', 1, '17:30', '19:00', '2026-03-24', '2026-03-31', 2, false],
      ['s2', 3, '18:00', '19:30', '2026-03-26', '2026-03-26', 1, true],
    ]);
  });
});

import { weekStart, isoWeek, monthRange, addMonths, formatMonth } from './time';

describe('uker og måneder', () => {
  it('uke starter mandag og har ISO-ukenummer', () => {
    expect(weekStart('2026-12-08')).toBe('2026-12-07');
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
    expect(isoWeek('2026-12-08')).toBe(50);
    expect(isoWeek('2027-01-01')).toBe(53); // 2026 har 53 uker
    expect(isoWeek('2027-01-04')).toBe(1);
    expect(isoWeek('2027-02-22')).toBe(8);
  });
  it('måneder', () => {
    expect(monthRange('2027-02-10')).toEqual({ first: '2027-02-01', last: '2027-02-28' });
    expect(monthRange('2026-12-31')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
    expect(formatMonth('2026-12-08')).toBe('desember 2026');
  });
});

describe('gruppefarger', () => {
  it('har lesbar tekst på alle farger', () => {
    for (const c of GROUP_PALETTE) expect(contrast(c.bg, c.ink), c.key).toBeGreaterThanOrEqual(4.5);
  });
  it('bruker fargegruppe foran gruppe', () => {
    expect(groupsInOrder([{ group: 'Barn', colorGroup: '6–7 år' }, { group: 'Barn' }, { group: 'Voksen', colorGroup: ' ' }])).toEqual(['6–7 år', 'Barn', 'Voksen']);
  });
  it('finner grupper i rekkefølge uten tomme', () => {
    expect(groupsInOrder([{ group: 'Barn' }, { group: '' }, {}, { group: 'Ungdom' }, { group: 'Barn ' }])).toEqual(['Barn', 'Ungdom']);
  });
  it('bruker klubbens valg og deler ut resten uten å gjenta', () => {
    const m = assignGroupColors(['Barn', 'Ungdom', 'Voksen'], { Ungdom: 'gronn', Ukjent: 'bla', Voksen: 'finnes-ikke' });
    expect(m.get('Ungdom')!.key).toBe('gronn');
    expect(m.get('Barn')!.key).toBe('bla');
    expect(m.get('Voksen')!.key).toBe('oransje');
  });
  it('unngår farger som lagene bruker når banene får automatisk farge', () => {
    const teams = assignGroupColors(['Barn', 'Ungdom']);
    const fields = assignGroupColors(['Kunstgress', 'Gress'], { Gress: 'gronn' }, teams.values());
    expect(fields.get('Gress')!.key).toBe('gronn');
    expect(fields.get('Kunstgress')!.key).toBe('oransje');
  });
  it('går rundt når paletten er brukt opp', () => {
    const groups = Array.from({ length: GROUP_PALETTE.length + 2 }, (_, i) => `G${i}`);
    expect(assignGroupColors(groups).size).toBe(groups.length);
  });
});

describe('dugnader', () => {
  it('fordeler personer jevnt på lag', () => {
    expect(splitCount(10, ['a', 'b', 'c'])).toEqual({ a: 4, b: 3, c: 3 });
    expect(splitCount(0, ['a'])).toEqual({});
    expect(splitCount(5, [])).toEqual({});
  });
  it('summerer oppgaver', () => {
    expect(totalNeeded([{ label: 'Kiosk', count: 3 }, { label: 'Billett', count: 2 }])).toBe(5);
    expect(totalNeeded(undefined)).toBe(0);
  });
  it('velger mal for laget, ellers felles mal', () => {
    const t = [{ id: 'felles', name: 'Felles', arriveMinutes: 60, doneMinutes: 120, roles: [] },
      { id: 'herrer', name: 'Herrer', teamId: 'menn-a', arriveMinutes: 90, doneMinutes: 120, roles: [] }];
    expect(templateFor(t, 'menn-a')!.id).toBe('herrer');
    expect(templateFor(t, 'g12')!.id).toBe('felles');
    expect(templateFor([], 'g12')).toBeUndefined();
  });
  it('lager kampdugnad fra kamp og mal, regnet fra avspark', () => {
    const start = atLocal('2027-05-01', '17:30'); // banen holdes av 30 min før avspark 18:00
    const match = { fieldId: 'aka', parts: [0, 1, 2, 3], teamId: 'menn-a', title: 'HBK – Lyn', kind: 'match', source: 'fiks', status: 'confirmed', start, end: start + 3 * 3600e3, day: '2027-05-01', createdBy: 'x', createdAt: 0, updatedAt: 0 } as unknown as Parameters<typeof dugnadFromMatch>[0];
    const team = { warmupMinutes: 30 } as Team;
    const d = dugnadFromMatch(match, team, { id: 'herrer', name: 'Herrer', arriveMinutes: 90, doneMinutes: 120, roles: [{ label: 'Kiosk', count: 4 }] });
    expect(d).toMatchObject({ kind: 'match', title: 'Kampdugnad: HBK – Lyn', day: '2027-05-01', from: '16:30', to: '20:00', templateId: 'herrer' });
    expect(d.roles).toEqual([{ label: 'Kiosk', count: 4 }]);
  });
  it('sjekker dugnad før lagring', () => {
    const ok = { title: 'Dopapir', day: '2027-01-10', teamIds: ['a'] };
    expect(validateDugnad(ok)).toEqual([]);
    expect(validateDugnad({ ...ok, title: ' ', teamIds: [] })).toHaveLength(2);
    expect(validateDugnad({ ...ok, from: '18:00', to: '17:00' })).toEqual(['Til-tiden må være etter fra-tiden.']);
    expect(validateDugnad({ ...ok, roles: [{ label: 'Kiosk', count: 0 }] })[0]).toMatch(/Kiosk/);
    expect(validateDugnad({ ...ok, perTeam: { b: 2 } })[0]).toMatch(/ikke er valgt/);
  });
});

describe('dugnadspåmelding', () => {
  const d = { roles: [{ label: 'Kiosk', count: 3 }, { label: 'Billett', count: 2 }], perTeam: { a: 2 }, taken: { Kiosk: 2 }, takenByTeam: { a: 1 } };
  it('teller ledige plasser per oppgave og lag', () => {
    expect(spotsLeft(d, 'Kiosk', 'b')).toBe(1);
    expect(spotsLeft(d, 'Billett', 'a')).toBe(1);
    expect(spotsLeft({ ...d, takenByTeam: { a: 2 } }, 'Billett', 'a')).toBe(0);
    expect(spotsLeft(d, 'Ukjent', 'a')).toBe(0);
  });
  it('uten oppgaver styrer antall per lag', () => {
    expect(spotsLeft({ perTeam: { a: 4 }, takenByTeam: { a: 1 } }, '', 'a')).toBe(3);
    expect(spotsLeft({ perTeam: { a: 4 } }, 'Kiosk', 'a')).toBe(0);
    expect(hasSignup({ perTeam: { a: 4 } })).toBe(true);
    expect(hasSignup({})).toBe(false);
  });
  it('sjekker navnet', () => {
    expect(validateSignup({ name: 'Kari N', role: '', teamId: 'a' })).toEqual([]);
    expect(validateSignup({ name: 'K', role: '', teamId: 'a' })).toHaveLength(1);
    expect(validateSignup({ name: 'Kari', role: '', teamId: '' })).toHaveLength(1);
  });
  it('lagringstid har standard og grenser', () => {
    expect(keepDays(undefined)).toBe(30);
    expect(keepDays({ dugnadKeepDays: 365 })).toBe(365);
    expect(keepDays({ dugnadKeepDays: 3 })).toBe(30);
    expect(keepDays({ dugnadKeepDays: 5000 })).toBe(30);
  });
  it('teller oppmøte per lag', () => {
    const rows = attendanceByTeam([{ teamIds: ['a', 'b'] }, { teamIds: ['a'] }], [
      { teamId: 'a', attended: true }, { teamId: 'a', attended: false }, { teamId: 'a' }, { teamId: 'b', attended: true },
    ]);
    expect(rows).toEqual([
      { teamId: 'a', dugnads: 2, signedUp: 3, attended: 1, noShow: 1 },
      { teamId: 'b', dugnads: 1, signedUp: 1, attended: 1, noShow: 0 },
    ]);
  });
});

describe('utleie', () => {
  const h = 3600e3;
  it('regner pris per time med dagspris som tak', () => {
    expect(rentalPrice({ enabled: true, pricePerHour: 300 }, 0, 2.5 * h)).toBe(750);
    expect(rentalPrice({ enabled: true, pricePerHour: 300, pricePerDay: 1500 }, 0, 8 * h)).toBe(1500);
    expect(rentalPrice({ enabled: true, pricePerDay: 1500 }, 0, 2 * h)).toBe(1500);
    expect(rentalPrice({ enabled: true }, 0, 2 * h)).toBeNull();
  });
  const helg = { id: 'helg', label: 'Hel helg', amount: 4500, weekdays: [4], from: '16:00', to: '18:00', days: 3 };
  const kveld = { id: 'kveld', label: 'Helgekveld', amount: 2000, weekdays: [4, 5], from: '17:00', to: '24:00', maxDaysAhead: 21 };
  const ukedag = { id: 'ukedag', label: 'Ukedag', amount: 250, perHour: true, minAmount: 500, weekdays: [0, 1, 2, 3, 4] };
  it('prispakker: fast pris, timepris med minstepris og rabatt', () => {
    expect(optionPrice(helg, 0, 50 * h)).toBe(4500);
    expect(optionPrice(ukedag, 0, 1 * h)).toBe(500);
    expect(optionPrice(ukedag, 0, 3 * h)).toBe(750);
    expect(withDiscount(4500, 20)).toBe(3600);
    expect(withDiscount(4500, 0)).toBe(4500);
  });
  it('faste tider og flere dager', () => {
    // 2027-01-08 er en fredag
    const t = rentalTimes('2027-01-08', '10:00', '12:00', helg);
    expect(t.start).toBe(at2('2027-01-08', '16:00'));
    expect(t.end).toBe(at2('2027-01-10', '18:00'));
    expect(rentalTimes('2027-01-08', '', '', kveld).end).toBe(at2('2027-01-09', '00:00'));
    expect(splitByDay(t.start, t.end).map((x) => x.day)).toEqual(['2027-01-08', '2027-01-09', '2027-01-10']);
    expect(describeOption(helg)).toBe('fredag 16:00 – søndag 18:00');
  });
  it('pakken må passe med ukedag og hvor langt fram', () => {
    expect(optionErrors(helg, '2027-01-08', '2027-01-01')).toEqual([]);
    expect(optionErrors(helg, '2027-01-09', '2027-01-01')).toHaveLength(1);
    expect(optionErrors(kveld, '2027-01-29', '2027-01-01')).toHaveLength(1);
  });
  it('sjekker forespørselen', () => {
    const ok = { name: 'Kari', email: 'kari@example.no', purpose: 'Bursdag', acceptTerms: true };
    expect(validateRental(ok)).toEqual([]);
    expect(validateRental({ ...ok, email: 'kari' })).toHaveLength(1);
    expect(validateRental({ ...ok, acceptTerms: false })).toHaveLength(1);
    expect(validateRental({ ...ok, phone: '+47 900 00 000' })).toEqual([]);
  });
});

describe('banebruk', () => {
  const s = { fieldIds: ['hbk', 'hall'], periods: [{ label: 'Høst', from: '2026-10-19', to: '2026-12-31' }, { label: 'Vinter', from: '2027-01-01', to: '2027-04-01' }] };
  const b = (o: Partial<import('./model').Booking>) => ({
    fieldId: 'hbk', parts: [0, 1, 2, 3], start: atLocal('2026-11-02', '18:00'), end: atLocal('2026-11-02', '19:30'), day: '2026-11-02',
    teamId: 'ext', title: 'x', kind: 'training', source: 'manual', status: 'confirmed', lockerRooms: [], createdBy: 'u', createdAt: 0, updatedAt: 0, ...o,
  }) as import('./model').Booking;
  const parts = (id: string) => (id === 'hall' ? 2 : 4) as 2 | 4;

  it('teller bekreftede treninger per lag og periode', () => {
    const rows = usageByTeam([
      b({}),
      b({ parts: [0, 2], day: '2027-01-05', start: atLocal('2027-01-05', '17:00'), end: atLocal('2027-01-05', '19:00') }),
      b({ status: 'cancelled' }),
      b({ kind: 'match' }),
      b({ fieldId: 'annen' }),
      b({ teamId: null }),
      b({ day: '2027-04-02' }),
      b({ teamId: 'ext2', fieldId: 'hall', parts: [0] }),
    ], s, parts);
    const ext = rows.find((r) => r.teamId === 'ext')!;
    expect(ext.periods[0]).toEqual({ sessions: 1, hours: 1.5, fieldHours: 1.5 });
    expect(ext.periods[1]).toEqual({ sessions: 1, hours: 2, fieldHours: 1 });
    expect(ext.total.sessions).toBe(2);
    expect(rows.find((r) => r.teamId === 'ext2')!.total.fieldHours).toBe(0.75);
    expect(rows).toHaveLength(2);
  });

  it('dekker fra første til siste dag', () => {
    const r = usageRange(s)!;
    expect(osloDay(r.start)).toBe('2026-10-19');
    expect(osloDay(r.end)).toBe('2027-04-02');
    expect(formatHours(1.25)).toBe('1,3');
  });
});

describe('dommere og spillerlister', () => {
  it('sjekker kontonummer', () => {
    expect(validAccountNo('1234 56 78903')).toBe(true);
    expect(validAccountNo('12345678904')).toBe(false);
    expect(validAccountNo('1234')).toBe(false);
    expect(formatAccountNo('12345678903')).toBe('1234 56 78903');
  });
  it('samler utbetalinger per dommer', () => {
    const p = (o: Partial<import('./model').RefereePayout>) => ({ teamId: 't', match: 'm', day: '2027-01-02', name: 'Ola', feeLabel: 'x', amount: 200, status: 'approved', createdBy: 'u', createdAt: 0, updatedAt: 0, ...o }) as import('./model').RefereePayout;
    const g = groupPayouts([
      { id: '1', p: p({ refereeId: 'r1', day: '2027-01-05' }) },
      { id: '2', p: p({ refereeId: 'r1', amount: 300 }) },
      { id: '3', p: p({ name: 'Kari', accountNo: '12345678903' }) },
    ], () => '11112233334');
    expect(g.map((x) => [x.name, x.total, x.accountNo])).toEqual([['Kari', 200, '12345678903'], ['Ola', 500, '11112233334']]);
    expect(g[1].items[0].id).toBe('2');
  });
  it('leser spillerliste fra Excel', () => {
    const r = parsePlayerList('Fornavn\tEtternavn\tFødselsdato\tLag\nOla\tNordmann\t12.03.2014\tG14\nKari\tHansen\t2014\tG14\n');
    expect(r.rows).toEqual([{ name: 'Ola Nordmann', birthYear: 2014, team: 'G14' }, { name: 'Kari Hansen', birthYear: 2014, team: 'G14' }]);
    expect(parsePlayerList('Per Olsen\nLise Berg').rows.map((x) => x.name)).toEqual(['Per Olsen', 'Lise Berg']);
    expect(parsePlayerList('Navn;År\nAnne;2013').rows).toEqual([{ name: 'Anne', birthYear: 2013 }]);
  });
});

import { partBlocks, suggestPlan, planConflicts, seriesFor, wishErrors, type FieldInfo , isLockedDay } from './allocation';
import type { TrainingWish } from './model';

describe('fordeling av treningstider', () => {
  const fields = new Map<string, FieldInfo>([['a', { id: 'a', name: 'Aka', parts: 4 }], ['h', { id: 'h', name: 'Hall', parts: 1 }]]);
  const wish = (teamId: string, options: TrainingWish['options'], sessions = options[0].slots.length): TrainingWish => ({ roundId: 'r', teamId, sessions, options, updatedAt: 0 });
  const s = (weekday: number, start: string, end: string, fieldId = 'a', share: 1 | 2 | 4 = 2) => ({ weekday, start, end, fieldId, share });

  it('banedeler per andel', () => {
    expect(partBlocks(4, 2)).toEqual([[0, 1], [2, 3]]);
    expect(partBlocks(4, 4)).toEqual([[0], [1], [2], [3]]);
    expect(partBlocks(1, 2)).toEqual([[0]]);
  });

  it('gir 1. prioritet når det er plass, ellers 2.', () => {
    const w = new Map([
      ['t1', wish('t1', [{ slots: [s(0, '17:00', '18:30', 'a', 1)] }])],
      ['t2', wish('t2', [{ slots: [s(0, '18:00', '19:00', 'a', 2)] }, { slots: [s(1, '18:00', '19:00', 'a', 2)] }])],
      ['t3', wish('t3', [{ slots: [s(0, '18:00', '19:00', 'h', 1)] }])],
    ]);
    const r = suggestPlan(['t1', 't2', 't3'], w, fields, 3);
    expect(r.plan.t1).toEqual([{ weekday: 0, start: '17:00', end: '18:30', fieldId: 'a', parts: [0, 1, 2, 3], priority: 1 }]);
    expect(r.plan.t2[0]).toMatchObject({ weekday: 1, priority: 2 });
    expect(r.plan.t3[0]).toMatchObject({ fieldId: 'h', priority: 1 });
    expect(r.short).toEqual([]);
    expect(planConflicts(r.plan)).toEqual([]);
  });

  it('to halve baner deler banen, den tredje får delvis', () => {
    const w = new Map(['x', 'y', 'z'].map((t) => [t, wish(t, [{ slots: [s(2, '17:00', '18:00')] }])] as const));
    const r = suggestPlan(['x', 'y', 'z'], w, fields, 1);
    expect(r.plan.x[0].parts).toEqual([0, 1]);
    expect(r.plan.y[0].parts).toEqual([2, 3]);
    expect(r.plan.z).toEqual([]);
    expect(r.short).toEqual(['z']);
  });

  it('finner overlapp i en redigert fordeling', () => {
    const plan = { x: [{ weekday: 0, start: '17:00', end: '18:00', fieldId: 'a', parts: [0, 1] }], y: [{ weekday: 0, start: '17:30', end: '18:30', fieldId: 'a', parts: [1, 2] }] };
    expect(planConflicts(plan)).toHaveLength(1);
  });

  it('serie fra første riktige ukedag', () => {
    expect(seriesFor(2, '2027-01-04', '2027-01-31')).toEqual({ first: '2027-01-06', weeks: 4 });
    expect(seriesFor(6, '2027-01-04', '2027-01-05')).toBeNull();
  });

  it('kontrollerer ønsket', () => {
    const round = { fieldIds: ['a'], maxSessions: 3, priorities: 3 };
    expect(wishErrors(wish('t', [{ slots: [s(0, '17:00', '18:00')] }]), round)).toEqual([]);
    expect(wishErrors(wish('t', [{ slots: [s(0, '18:00', '17:00'), s(0, '17:00', '18:00', 'b')] }]), round).length).toBeGreaterThanOrEqual(3);
  });
});

describe('bookingsperre', () => {
  it('gjelder bare dager i perioden', () => {
    const lock = { from: '2027-01-04', to: '2027-04-30' };
    expect(isLockedDay(lock, '2027-01-03')).toBe(false);
    expect(isLockedDay(lock, '2027-01-04')).toBe(true);
    expect(isLockedDay(lock, '2027-04-30')).toBe(true);
    expect(isLockedDay(lock, '2027-05-01')).toBe(false);
    expect(isLockedDay({ from: '2027-01-04' }, '2030-01-01')).toBe(true);
    expect(isLockedDay(null, '2027-02-01')).toBe(false);
  });
});

import { parsePeople, matchTeams } from './people';

describe('import av personer', () => {
  const teams = [{ id: 'g14', name: 'G14 HBK' }, { id: 'u13-14', name: 'U13/14 HBK' }, { id: 'j15', name: 'J15 HBK' }];
  it('kjenner igjen lag med og uten kortnavn, og flere lag', () => {
    expect(matchTeams('G14', teams, 'HBK').ids).toEqual(['g14']);
    expect(matchTeams('U13/14', teams, 'HBK').ids).toEqual(['u13-14']);
    expect(matchTeams('G14, J15 HBK', teams, 'HBK').ids).toEqual(['g14', 'j15']);
    expect(matchTeams('G99', teams, 'HBK').unknown).toEqual(['G99']);
  });
  it('leser overskrifter og slår sammen samme e-post', () => {
    const r = parsePeople('Lag\tTrener\tTelefon\tE-post\nG14\tOla Nordmann\t99999999\tOla@Example.no\nJ15\tOla Nordmann\t99999999\tola@example.no\nG99\tKari\t\tkari@example.no\nJ15\tUten\t\tikke-epost', teams, 'HBK');
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ email: 'ola@example.no', name: 'Ola Nordmann', role: 'leader', teamIds: ['g14', 'j15'] });
    expect(r.rows[1].unknownTeams).toEqual(['G99']);
    expect(r.errors).toHaveLength(1);
  });
  it('gjetter kolonner uten overskrift', () => {
    const r = parsePeople('Kari Hansen;kari@example.no;U13/14\n', teams, 'HBK');
    expect(r.rows[0]).toMatchObject({ name: 'Kari Hansen', email: 'kari@example.no', teamIds: ['u13-14'] });
  });
  it('rolle baneansvarlig blir admin', () => {
    const r = parsePeople('Navn,E-post,Rolle\nIna,ina@example.no,Baneansvarlig', teams);
    expect(r.rows[0].role).toBe('admin');
  });
});

import { parseContact } from './contact';

describe('kontaktskjema', () => {
  it('godtar en vanlig henvendelse og rydder i feltene', () => {
    const r = parseContact({ name: ' Kari ', email: 'Kari@Eksempel.no', club: 'Eksempel IL', message: 'Vi vil vite mer.' });
    expect(r).toEqual({ ok: true, value: { name: 'Kari', email: 'kari@eksempel.no', club: 'Eksempel IL', message: 'Vi vil vite mer.' } });
  });
  it('avviser manglende navn, ugyldig e-post og tom melding', () => {
    expect(parseContact({ email: 'a@b.no', message: 'Hei der' })).toMatchObject({ ok: false });
    expect(parseContact({ name: 'A', email: 'ikke-epost', message: 'Hei der' })).toMatchObject({ ok: false });
    expect(parseContact({ name: 'A', email: 'a@b.no', message: '' })).toMatchObject({ ok: false });
    expect(parseContact(null)).toMatchObject({ ok: false });
  });
  it('kjenner igjen roboter som fyller ut fellefeltet', () => {
    expect(parseContact({ name: 'A', email: 'a@b.no', message: 'Hei der', website: 'http://spam' })).toEqual({ ok: 'spam' });
  });
  it('kutter for lange felt', () => {
    const r = parseContact({ name: 'A', email: 'a@b.no', message: 'x'.repeat(5000) });
    expect(r.ok === true && r.value.message.length).toBe(4000);
  });
});

import { parseClubSuggestion } from './clubSuggestion';
import { parseAdminList, parseNewClub, parseSuggestion, parseTicket, cleanChat, chatWindow, nextUsage, HELP_MAX_TURNS } from './platform';

describe('plattform', () => {
  it('leser listen over driftsansvarlige', () => {
    expect(parseAdminList(' A@Eksempel.no, b@eksempel.no;ikke-epost ')).toEqual(['a@eksempel.no', 'b@eksempel.no']);
    expect(parseAdminList(undefined)).toEqual([]);
  });
  it('sjekker ny klubb', () => {
    const ok = parseNewClub({ id: 'EIL', name: 'Eksempel IL', adminEmail: 'Leder@Eksempel.no' });
    expect(ok).toEqual({ ok: true, value: { id: 'eil', name: 'Eksempel IL', shortName: 'Eksempel IL', primaryColor: '#2B6E1F', adminEmail: 'leder@eksempel.no', adminName: '' } });
    expect(parseNewClub({ id: 'e', name: 'X', adminEmail: 'a@b.no' })).toMatchObject({ ok: false });
    expect(parseNewClub({ id: 'eil', name: '', adminEmail: 'a@b.no' })).toMatchObject({ ok: false });
    expect(parseNewClub({ id: 'eil', name: 'X', adminEmail: 'a@b.no', primaryColor: 'rød' })).toMatchObject({ ok: false });
    expect(parseNewClub({ id: 'eil', name: 'X', adminEmail: 'nei' })).toMatchObject({ ok: false });
  });
  it('bruker innlogget e-post på supportsaker', () => {
    const r = parseTicket({ email: 'annen@b.no', message: 'Får ikke booket' }, 'Meg@b.no');
    expect(r.ok && r.value.email).toBe('meg@b.no');
    expect(parseTicket({ message: 'Får ikke booket' }, null)).toMatchObject({ ok: false });
    expect(parseTicket({ email: 'a@b.no', message: 'x' }, null)).toMatchObject({ ok: false });
  });
  it('tar imot forslag med eller uten e-post', () => {
    const r = parseSuggestion({ email: 'annen@b.no', message: 'Kalender i Outlook', area: 'baner' }, 'Meg@b.no');
    expect(r.ok && r.value).toMatchObject({ email: 'meg@b.no', area: 'baner' });
    const anon = parseSuggestion({ email: 'a@b.no', name: 'Ola', message: 'Mørk modus', reply: false, area: 'tull' }, 'meg@b.no');
    expect(anon.ok && anon.value).toMatchObject({ email: '', name: '', area: 'annet' });
    expect(parseSuggestion({ message: 'Uten svar ønsket' }, null)).toMatchObject({ ok: true });
    expect(parseSuggestion({ email: 'nei', message: 'Mørk modus' }, null)).toMatchObject({ ok: false });
    expect(parseSuggestion({ message: 'x' }, null)).toMatchObject({ ok: false });
  });
  it('tar imot forslag til klubben, også anonymt', () => {
    const r = parseClubSuggestion({ message: 'Flere søppelkasser ved banen', name: 'Kari', email: 'Kari@B.no' }, '2026-12-18', 1);
    expect(r.ok && r.value).toMatchObject({ name: 'Kari', email: 'kari@b.no', status: 'new', deleteAfter: '2027-12-18' });
    const anon = parseClubSuggestion({ message: 'Flere søppelkasser ved banen', name: 'Kari', email: 'kari@b.no', anonymous: true }, '2026-12-18', 1);
    expect(anon.ok && anon.value).toMatchObject({ name: '', email: '' });
    expect(parseClubSuggestion({ message: 'Hei' }, '2026-12-18', 1)).toMatchObject({ ok: false });
    expect(parseClubSuggestion({ message: 'Flere søppelkasser', email: 'nei' }, '2026-12-18', 1)).toMatchObject({ ok: false });
  });
  it('rydder samtalen fra klienten', () => {
    const chat = cleanChat([{ role: 'user', content: 'Hei' }, { role: 'system', content: 'x' }, { role: 'assistant', content: 1 }, null]);
    expect(chat).toEqual([{ role: 'user', content: 'Hei' }]);
    expect(cleanChat('nei')).toEqual([]);
  });
  it('lager et gyldig utdrag av samtalen til modellen', () => {
    const h = [{ role: 'assistant' as const, content: 'a' }, { role: 'user' as const, content: 'b' }, { role: 'user' as const, content: 'c' }];
    expect(chatWindow(h, 'd')).toEqual([{ role: 'user', content: 'b\n\nc\n\nd' }]);
    const long = Array.from({ length: 60 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: String(i) }));
    const w = chatWindow(long, 'siste');
    expect(w[0].role).toBe('user');
    expect(w.length).toBeLessThanOrEqual(HELP_MAX_TURNS * 2);
    expect(w[w.length - 1].content.endsWith('siste')).toBe(true);
  });
  it('teller spørsmål per dag', () => {
    expect(nextUsage(undefined, '2026-12-17')).toEqual({ day: '2026-12-17', count: 1 });
    expect(nextUsage({ day: '2026-12-16', count: 40 }, '2026-12-17')).toEqual({ day: '2026-12-17', count: 1 });
    expect(nextUsage({ day: '2026-12-17', count: 40 }, '2026-12-17')).toBeNull();
  });
});

import { validOrgNumber, halfYearOf, accessUntilOnCancel, isReadOnly, invoiceLines, invoiceCsv, trialNoticeDate, firstBillingMonth, incomeForecast, yearlyAmount, validAiKey, validModelName, aiKeyHint, PRICE_HALFYEAR, PRICE_MONTH, type Billing } from './subscription';

describe('abonnement', () => {
  const base: Billing = {
    status: 'active', trialEnds: '2027-06-30', plan: 'month', billingFrom: '2027-07', accessUntil: null, cancelledAt: null,
    contactName: 'Kari', contactEmail: 'kari@eksempel.no', orgNumber: '974760673', createdAt: 0, updatedAt: 0,
  };
  it('sjekker organisasjonsnummer', () => {
    expect(validOrgNumber('974 760 673')).toBe(true);
    expect(validOrgNumber('974760674')).toBe(false);
    expect(validOrgNumber('12345')).toBe(false);
  });
  it('finner halvåret etter sesongen', () => {
    expect(halfYearOf('2027-05-10')).toEqual({ start: '2027-03-01', end: '2027-08-31' });
    expect(halfYearOf('2027-11-02')).toEqual({ start: '2027-09-01', end: '2028-02-29' });
    expect(halfYearOf('2027-01-15')).toEqual({ start: '2026-09-01', end: '2027-02-28' });
  });
  it('regner ut hvor lenge oppsagte klubber har full tilgang', () => {
    expect(accessUntilOnCancel({ status: 'trial', plan: null, trialEnds: '2027-06-30' }, '2027-06-10')).toBe('2027-06-30');
    expect(accessUntilOnCancel({ status: 'active', plan: 'month', trialEnds: '2027-06-30' }, '2027-09-14')).toBe('2027-09-30');
    expect(accessUntilOnCancel({ status: 'active', plan: 'halfyear', trialEnds: '2027-06-30' }, '2027-07-31')).toBe('2027-08-31');
    expect(accessUntilOnCancel({ status: 'active', plan: 'halfyear', trialEnds: '2027-06-30' }, '2027-08-01')).toBe('2028-02-29');
  });
  it('sperrer aldri i prøveperioden, bare etter oppsagt periode', () => {
    expect(isReadOnly({ status: 'trial', accessUntil: null }, '2030-01-01')).toBe(false);
    expect(isReadOnly({ status: 'cancelled', accessUntil: '2027-09-30' }, '2027-09-30')).toBe(false);
    expect(isReadOnly({ status: 'cancelled', accessUntil: '2027-09-30' }, '2027-10-01')).toBe(true);
  });
  it('lager fakturagrunnlag forskuddsvis', () => {
    const clubs = [
      { id: 'a', name: 'Alfa IL', billing: base },
      { id: 'b', name: 'Beta IL', billing: { ...base, plan: 'halfyear' as const, billingFrom: '2027-07' } },
      { id: 'c', name: 'Gamma IL', billing: { ...base, status: 'trial' as const } },
      { id: 'd', name: 'Delta IL', billing: { ...base, status: 'cancelled' as const, accessUntil: '2027-07-31' } },
    ];
    const jul = invoiceLines(clubs, '2027-07');
    expect(jul.map((l) => [l.clubId, l.amount, l.periodTo])).toEqual([['a', PRICE_MONTH, '2027-07-31'], ['b', 2 * PRICE_MONTH, '2027-08-31'], ['d', PRICE_MONTH, '2027-07-31']]);
    expect(invoiceLines(clubs, '2027-08').map((l) => l.clubId)).toEqual(['a']);
    const sep = invoiceLines(clubs, '2027-09');
    expect(sep.find((l) => l.clubId === 'b')).toMatchObject({ amount: PRICE_HALFYEAR, periodFrom: '2027-09-01', periodTo: '2028-02-29' });
    expect(invoiceLines(clubs, '2027-06')).toEqual([]);
    expect(invoiceCsv(jul).split('\r\n')[0]).toBe('Klubb;Kontaktperson;E-post;Organisasjonsnummer;Periode fra;Periode til;Beløp inkl. mva');
  });
  it('frist og første fakturamåned etter gratisperioden', () => {
    expect(trialNoticeDate('2027-06-30')).toBe('2027-06-15');
    expect(firstBillingMonth('2027-06-30')).toBe('2027-07');
  });
});

import { validateShop, parseOrder, shopIsOpen, summarizeOrders, ordersCsv } from './dugnadShop';
import type { DugnadShop } from './model';

describe('salgsdugnad', () => {
  const shop: DugnadShop = { open: true, payment: 'Vipps til laget', products: [{ id: 'a', name: 'Tennbriketter', price: 150 }, { id: 'b', name: 'Dopapir', price: 300 }] };
  it('sjekker oppsettet', () => {
    expect(validateShop(shop)).toEqual([]);
    expect(validateShop({ ...shop, products: [] }).length).toBe(1);
    expect(validateShop({ ...shop, payment: ' ', products: [{ id: 'x', name: '', price: 1.5 }] }).length).toBe(3);
  });
  it('tar prisen fra dugnaden og sjekker kjøperen', () => {
    const r = parseOrder({ buyerName: 'Nabo', buyerPhone: '400 00 000', qty: { a: 2, b: 0, zz: 5 }, price: 1 }, shop);
    expect(r).toEqual({ ok: true, value: { buyerName: 'Nabo', buyerPhone: '400 00 000', buyerEmail: '', comment: '', lines: [{ productId: 'a', name: 'Tennbriketter', price: 150, qty: 2 }], total: 300 } });
    expect(parseOrder({ buyerName: 'Nabo', qty: { a: 1 } }, shop)).toMatchObject({ ok: false });
    expect(parseOrder({ buyerName: 'Nabo', buyerEmail: 'n@b.no', qty: {} }, shop)).toMatchObject({ ok: false });
    expect(parseOrder({ buyerName: 'Nabo', buyerEmail: 'n@b.no', qty: { a: 1.5 } }, shop)).toMatchObject({ ok: false });
    expect(parseOrder({ buyerName: 'Nabo', buyerEmail: 'n@b.no', qty: { a: 100 } }, shop)).toMatchObject({ ok: false });
  });
  it('er åpen til fristen', () => {
    const d = { kind: 'sale' as const, day: '2027-03-01', shop };
    expect(shopIsOpen(d, '2027-03-01')).toBe(true);
    expect(shopIsOpen(d, '2027-03-02')).toBe(false);
    expect(shopIsOpen({ ...d, shop: { ...shop, closesDay: '2027-03-10' } }, '2027-03-05')).toBe(true);
    expect(shopIsOpen({ ...d, shop: { ...shop, open: false } }, '2027-02-01')).toBe(false);
  });
  it('summerer per produkt og selger', () => {
    const orders = [
      { sellerId: 's1', sellerName: 'Emma', status: 'new' as const, total: 450, lines: [{ productId: 'a', name: 'Tennbriketter', price: 150, qty: 1 }, { productId: 'b', name: 'Dopapir', price: 300, qty: 1 }] },
      { sellerId: 's1', sellerName: 'Emma', status: 'paid' as const, total: 300, lines: [{ productId: 'a', name: 'Tennbriketter', price: 150, qty: 2 }] },
      { sellerId: null, sellerName: '', status: 'new' as const, total: 150, lines: [{ productId: 'a', name: 'Tennbriketter', price: 150, qty: 1 }] },
    ];
    const s = summarizeOrders(orders);
    expect(s).toMatchObject({ orders: 3, total: 900, unpaid: 600 });
    expect(s.byProduct).toEqual([{ productId: 'a', name: 'Tennbriketter', qty: 4, total: 600 }, { productId: 'b', name: 'Dopapir', qty: 1, total: 300 }]);
    expect(s.bySeller[0]).toEqual({ sellerId: 's1', name: 'Emma', qty: 4, total: 750 });
    expect(s.bySeller[1].name).toBe('Uten selger');
    const csv = ordersCsv(orders.map((o) => ({ ...o, createdAt: 0, buyerName: 'K', buyerPhone: '', buyerEmail: '', comment: 'Ring; på' })), shop.products);
    expect(csv.split('\r\n')[1]).toContain('"Ring; på"');
  });
});

describe('gratis avtale og inntektsprognose', () => {
  const base = { trialEnds: '2027-06-30', billingFrom: '2027-07', accessUntil: null, cancelledAt: null, contactName: 'K', contactEmail: 'k@x.no', orgNumber: '', createdAt: 0, updatedAt: 0 };
  it('fakturerer aldri en klubb med gratis avtale', () => {
    const clubs = [{ id: 'g', name: 'Gratis', billing: { ...base, status: 'free', plan: 'month' } as Billing }];
    expect(invoiceLines(clubs, '2027-09')).toEqual([]);
  });
  it('regner aktive, prøveperiode og gratis hver for seg', () => {
    const f = incomeForecast([
      { status: 'active', plan: 'month' },
      { status: 'active', plan: 'halfyear' },
      { status: 'trial', plan: null },
      { status: 'trial', plan: 'month' },
      { status: 'free', plan: null },
      { status: 'cancelled', plan: 'month' },
      null,
    ]);
    expect(yearlyAmount('month')).toBe(2988);
    expect(yearlyAmount('halfyear')).toBe(2490);
    expect(f.paying).toEqual({ clubs: 2, perYear: 2988 + 2490 });
    expect(f.trial).toEqual({ clubs: 2, min: 2490 + 2988, max: 2988 + 2988 });
    expect(f.free).toBe(1);
    expect(f.cancelled).toBe(1);
    expect(f.missing).toBe(1);
    expect(f.total).toEqual({ min: 2988 + 2490 + 2490 + 2988, max: 2988 + 2490 + 2988 + 2988 });
  });
});

describe('klubbens nøkkel til Claude', () => {
  it('godtar bare nøkler som ser ut som fra Claude Console', () => {
    expect(validAiKey('sk-ant-api03-' + 'a'.repeat(40))).toBe(true);
    expect(validAiKey('  sk-ant-api03-' + 'a'.repeat(40) + '\n')).toBe(true);
    expect(validAiKey('sk-proj-abc')).toBe(false);
    expect(validAiKey('sk-ant-kort')).toBe(false);
    expect(validAiKey('sk-ant-api03-' + 'a'.repeat(30) + ' mellomrom')).toBe(false);
  });
  it('sjekker nøkler fra ChatGPT og Gemini', () => {
    expect(validAiKey('sk-proj-' + 'a'.repeat(40), 'openai')).toBe(true);
    expect(validAiKey('sk-ant-api03-' + 'a'.repeat(40), 'openai')).toBe(false);
    expect(validAiKey('AIza' + 'B'.repeat(35), 'gemini')).toBe(true);
    expect(validAiKey('sk-proj-' + 'a'.repeat(40), 'gemini')).toBe(false);
    expect(validModelName('gpt-5')).toBe(true);
    expect(validModelName('models/../x')).toBe(false);
  });
  it('viser bare de fire siste tegnene', () => {
    expect(aiKeyHint('sk-ant-api03-xxxxxxxxxxxxxxxxxxxxabcd')).toBe('…abcd');
  });
});

describe('AI-verktøy', () => {
  it('fjerner e-post og telefonnumre, men ikke årstall og klokkeslett', async () => {
    const { redactPersonal } = await import('./aiTools');
    const r = redactPersonal('G2012;Kari Nordmann;kari@eksempel.no;+47 912 34 567\nJ14 trener tirsdag 17:30–19:00, 2025, tlf 91234567');
    expect(r.text).not.toContain('kari@eksempel.no');
    expect(r.text).not.toContain('912 34 567');
    expect(r.text).not.toContain('91234567');
    expect(r.text).toContain('G2012');
    expect(r.text).toContain('17:30–19:00, 2025');
    expect(r.removed).toBe(3);
  });
  it('rydder importerte lag og merker dem som finnes', async () => {
    const { cleanTeamImport } = await import('./aiTools');
    const r = cleanTeamImport({ note: 'ok', rows: [
      { name: ' G14 ', group: 'Ungdom', external: false, org: 'x' },
      { name: 'g14', group: 'Barn', external: false, org: '' },
      { name: 'Senior', group: 'Rart', external: true, org: 'Nabo IL' },
      { name: '', group: '', external: false, org: '' },
    ] }, ['Senior']);
    expect(r.rows).toEqual([
      { name: 'G14', group: 'Ungdom', external: false, org: '', exists: false },
      { name: 'Senior', group: '', external: true, org: 'Nabo IL', exists: true },
    ]);
    expect(cleanTeamImport(null, []).rows).toEqual([]);
  });
  it('rydder importerte baner og godtar bare 1, 2 eller 4 deler', async () => {
    const { cleanFieldImport } = await import('./aiTools');
    const r = cleanFieldImport({ rows: [{ name: 'Kunstgress 1', group: 'Kunstgress', parts: 4 }, { name: 'Hall', group: 'Hall', parts: 3 }] }, []);
    expect(r.rows.map((x) => x.parts)).toEqual([4, 1]);
  });
  it('regner belegg per bane, ukedag og time', async () => {
    const { occupancy } = await import('./aiTools');
    const { atLocal } = await import('./time');
    // 2027-01-04 er en mandag. Én uke, åpent 17–21 (4 timer per dag, 28 timer i uka).
    const b = (day: string, s: string, e: string, parts: number[]) => ({ fieldId: 'k1', parts, start: atLocal(day, s), end: atLocal(day, e), day, status: 'confirmed' as const });
    const occ = occupancy({
      bookings: [b('2027-01-04', '17:00', '19:00', [0, 1, 2, 3]), b('2027-01-05', '18:00', '19:00', [0, 1]), { ...b('2027-01-06', '17:00', '21:00', [0]), status: 'cancelled' as never }],
      fields: [{ id: 'k1', name: 'Kunstgress 1', parts: 4 }],
      from: '2027-01-04', to: '2027-01-10', startHour: 17, endHour: 21,
    })[0];
    expect(occ.bookedHours).toBe(2.5);
    expect(occ.availableHours).toBe(28);
    expect(occ.byWeekday[0]).toBeCloseTo(0.5);
    expect(occ.byWeekday[1]).toBeCloseTo(0.125);
    expect(occ.byWeekday[2]).toBe(0);
    expect(occ.byHour[17]).toBeCloseTo(1 / 7);
    expect(occ.byHour[18]).toBeCloseTo(1.5 / 7);
  });
  it('rydder AI-oppsummeringen', async () => {
    const { cleanUsageSummary } = await import('./aiTools');
    expect(cleanUsageSummary({ summary: ' Kort. ', points: ['a', '', 3, 'b'] })).toEqual({ summary: 'Kort.', points: ['a', 'b'] });
  });
});

describe('nøkler', () => {
  it('gir riktig status og sjekker skjemaet', async () => {
    const { keyState, validateKey, keysCsv } = await import('./keys');
    expect(keyState({ returnedDay: null, dueDay: '2027-01-01' }, '2027-02-01')).toBe('overdue');
    expect(keyState({ returnedDay: null, dueDay: '2027-03-01' }, '2027-02-01')).toBe('out');
    expect(keyState({ returnedDay: '2027-01-05', dueDay: '2027-01-01' }, '2027-02-01')).toBe('returned');
    expect(validateKey({ label: 'Garderobe 3', holderName: 'Kari', issuedDay: '2027-01-01' })).toEqual([]);
    expect(validateKey({ label: '', holderName: '', issuedDay: '' }).length).toBe(3);
    expect(validateKey({ label: 'Bod', holderName: 'Ola', issuedDay: '2027-02-01', dueDay: '2027-01-01' })).toEqual(['Fristen må være etter utleveringen.']);
    const csv = keysCsv([{ label: 'Bod; A', holderName: 'Ola', issuedDay: '2027-01-01', createdAt: 0, updatedAt: 0 }], () => '', '2027-01-02');
    expect(csv.split('\r\n')[1]).toBe('"Bod; A";;Ola;;2027-01-01;;;Utlevert;');
  });
});

describe('prøvetrening', () => {
  it('sjekker skjemaet', async () => {
    const { parseTrial } = await import('./trial');
    const ok = parseTrial({ childName: ' Emma ', birthYear: '2017', gender: 'jente', parentName: 'Kari', phone: '912 34 567', consent: true }, 2027);
    expect(ok.errors).toEqual([]);
    expect(ok.value).toMatchObject({ childName: 'Emma', birthYear: 2017, gender: 'jente', email: '' });
    const bad = parseTrial({ childName: '', birthYear: 1990, parentName: '', consent: false }, 2027);
    expect(bad.errors).toHaveLength(5);
    expect(parseTrial({ childName: 'A', birthYear: 2017, parentName: 'B', email: 'feil', consent: true }, 2027).errors).toEqual(['E-postadressen ser ikke riktig ut.']);
  });
  it('finner lag etter årskull og kjønn', async () => {
    const { matchTrialTeams, parseBirthYears } = await import('./trial');
    const teams = [
      { id: 'g17', active: true, birthYears: [2017], gender: 'gutt' as const },
      { id: 'j17', active: true, birthYears: [2017], gender: 'jente' as const },
      { id: 'mix', active: true, birthYears: [2016, 2017] },
      { id: 'old', active: false, birthYears: [2017] },
      { id: 'ext', active: true, external: true, birthYears: [2017] },
    ];
    expect(matchTrialTeams(teams, 2017, 'jente')).toEqual(['j17', 'mix']);
    expect(matchTrialTeams(teams, 2017, '')).toEqual(['g17', 'j17', 'mix']);
    expect(matchTrialTeams(teams, 2010, 'gutt')).toEqual([]);
    expect(parseBirthYears('2016, 2015 2015 x')).toEqual([2015, 2016]);
  });
});

describe('rapport til kommunen', () => {
  it('regner aktivitet per bane og skiller ut eksterne lag', async () => {
    const { activityReport } = await import('./report');
    const { atLocal } = await import('./time');
    const b = (day: string, kind: 'training' | 'match' | 'event', teamId: string, parts: number[], status = 'confirmed') =>
      ({ fieldId: 'k1', parts, start: atLocal(day, '17:00'), end: atLocal(day, '18:30'), day, status: status as 'confirmed', kind, teamId });
    const r = activityReport([
      b('2026-03-02', 'training', 'g14', [0, 1]),
      b('2026-03-03', 'match', 'g14', [0, 1, 2, 3]),
      b('2026-03-04', 'training', 'ext', [0]),
      b('2026-03-05', 'training', 'g14', [0], 'cancelled'),
      b('2027-01-01', 'training', 'g14', [0]),
    ], [{ id: 'k1', name: 'Kunstgress', parts: 4 }], new Set(['ext']), '2026-01-01', '2026-12-31');
    expect(r.total.training).toEqual({ count: 1, hours: 1.5, fieldHours: 0.75 });
    expect(r.total.match).toEqual({ count: 1, hours: 1.5, fieldHours: 1.5 });
    expect(r.total.external.count).toBe(1);
    expect(r.activeTeams).toBe(1);
  });
  it('teller spillere per aldersgruppe', async () => {
    const { playerStats, ageGroup } = await import('./report');
    expect(ageGroup(2014, 2026)).toBe('6–12');
    expect(ageGroup(2013, 2026)).toBe('13–19');
    const s = playerStats([{ teamId: 'a', birthYear: 2015 }, { teamId: 'a', birthYear: 2008 }, { teamId: 'b' }, { teamId: 'b', birthYear: 2015, request: 'remove' }], 2026);
    expect(s.total).toBe(3);
    expect(s.unknownAge).toBe(1);
    expect(s.byAge['6–12']).toBe(1);
    expect(s.byAge['13–19']).toBe(1);
    expect(s.byTeam).toEqual([{ teamId: 'a', count: 2 }, { teamId: 'b', count: 1 }]);
  });
});

describe('sponsorer', () => {
  it('viser lagets sponsorer og klubbens hver for seg', async () => {
    const { sponsorsFor, validSponsorUrl } = await import('./sponsors');
    const list = [
      { id: 'a', teamIds: ['g14'], active: true, order: 2 },
      { id: 'b', teamIds: [], active: true, order: 1 },
      { id: 'c', teamIds: ['g14'], active: false, order: 0 },
      { id: 'd', teamIds: ['j12'], active: true, order: 0 },
    ];
    const r = sponsorsFor(list, 'g14');
    expect(r.team.map((s) => s.id)).toEqual(['a']);
    expect(r.club.map((s) => s.id)).toEqual(['b']);
    expect(sponsorsFor(list).team).toEqual([]);
    expect(validSponsorUrl('https://eksempel.no')).toBe(true);
    expect(validSponsorUrl('javascript:alert(1)')).toBe(false);
    expect(validSponsorUrl('')).toBe(true);
  });
});

describe('samkjøring', () => {
  it('finner bortekamper og sjekker innlegg', async () => {
    const { planAwayMatches, parseRide, rideSummary, awayMatchId } = await import('./rides');
    const now = Date.UTC(2027, 4, 1);
    const fields = [{ id: 'a', field: { name: 'Kunstgress', matchNames: ['AKA Arena kunstgress'], parts: 2, active: true } as never }];
    const ev = (uid: string, location: string, days: number, extra = {}) => ({ uid, summary: uid, location, description: '', start: now + days * 86400000, end: null, allDay: false, cancelled: false, ...extra });
    const r = planAwayMatches([
      ev('hjemme', 'AKA Arena kunstgress', 3), ev('borte', 'Marienlyst', 4), ev('langt', 'X', 90),
      ev('avlyst', 'Y', 2, { cancelled: true }), ev('ukjent', '', 2), ev('gammel', 'Z', -1),
    ], fields, { now });
    expect(r.map((m) => m.externalId)).toEqual(['borte']);
    expect(awayMatchId('g14', 'a/b@c')).toBe(awayMatchId('g14', 'a/b@c'));
    expect(parseRide({ kind: 'offer', name: 'Kari', seats: 3, note: 'Kjører fra Hvalsmoen' }).value?.seats).toBe(3);
    expect(parseRide({ kind: 'offer', name: 'Kari Nordmann Hansen', seats: 3 }).errors).toContain('Skriv bare fornavnet.');
    expect(parseRide({ kind: 'need', name: 'Ola', seats: 1, note: 'ring 912 34 567' }).value).toBeUndefined();
    expect(parseRide({ kind: 'need', name: 'Ola', seats: 0 }).value).toBeUndefined();
    expect(rideSummary([{ kind: 'offer', seats: 3 }, { kind: 'need', seats: 2 }, { kind: 'offer', seats: 1 }])).toEqual({ offered: 4, needed: 2 });
  });
});

describe('invitasjon', () => {
  it('lager tekst med rolle og lag', async () => {
    const { inviteMail } = await import('./invite');
    const m = inviteMail({ clubName: 'Eksempel IL', name: 'Kari', role: 'leader', teamNames: ['G14'], url: 'https://app.example.no/c/eil', inviter: 'Per' });
    expect(m.subject).toBe('Du er invitert til Eksempel IL i Lagtid');
    expect(m.text).toContain('Per har gitt deg tilgang til Eksempel IL i Lagtid som lagleder for G14.');
    expect(m.text).toContain('https://app.example.no/c/eil');
    expect(inviteMail({ clubName: 'X', role: 'admin', teamNames: [], url: 'u' }).text).toContain('som baneansvarlig');
  });
});

describe('bruksstatistikk', () => {
  it('summerer måneder per klubb og teller aktive dager', async () => {
    const { summarizeUsage, usageDocId } = await import('./appStats');
    expect(usageDocId('hbk', '2027-03-05')).toBe('hbk_2027-03');
    const s = summarizeUsage([
      { clubId: 'a', month: '2027-02', total: { booking: 3, okter: 5 }, days: { '01': { booking: 3 }, '02': { okter: 5 } }, updatedAt: 0 },
      { clubId: 'a', month: '2027-03', total: { booking: 1 }, days: { '04': { booking: 1 }, '05': { booking: 0 } }, updatedAt: 0 },
      { clubId: 'b', month: '2027-03', total: { dugnad: 2 }, days: { '04': { dugnad: 2 } }, updatedAt: 0 },
    ]);
    expect(s.get('a')).toEqual({ total: { booking: 4, okter: 5 }, activeDays: 3 });
    expect(s.get('b')?.activeDays).toBe(1);
  });
});

// ---------- Test 2: validering og logg ----------
import { describeChange, pluralizePlayers } from './audit';
import { parseBirth, birthYearError } from './referee';
import { validPhone } from './dugnadShop';
import { validateTeam, validateField, validCalendarUrl } from './validate';
import { validateDugnad as validateDugnad2 } from './dugnad';
import { validateShop as validateShop2 } from './dugnadShop';
import { plural } from './text';

describe('endringslogg', () => {
  const ctx = { who: 'Kari' };
  it('beskriver baner og lag', () => {
    expect(describeChange('fields', null, { name: 'Kunstgress 1' }, ctx)?.text).toBe('Kari opprettet banen «Kunstgress 1».');
    expect(describeChange('fields', { name: 'K1', active: false }, { name: 'K1', active: true }, ctx)?.text).toBe('Kari aktiverte banen «K1».');
    expect(describeChange('teams', { name: 'G14' }, { name: 'G2014' }, ctx)?.text).toBe('Kari endret navn på laget «G14» til «G2014».');
    expect(describeChange('teams', { name: 'G14', order: 1 }, { name: 'G14', order: 2 }, ctx)).toBeNull();
  });
  it('logger åpning av stengt bane, ikke ny stenging (den logges med antall flyttede)', () => {
    expect(describeChange('closures', null, { reason: 'Snø' }, { ...ctx, fieldName: 'K1' })).toBeNull();
    expect(describeChange('closures', { reason: 'Snø' }, null, { ...ctx, fieldName: 'K1' })?.text).toBe('Kari åpnet K1 igjen (Snø).');
  });
  it('skriver ikke spillernavn, og avkrysninger logges ikke', () => {
    const e = describeChange('players', null, { name: 'Ola Nordmann', teamId: 't' }, { ...ctx, teamName: 'G14' });
    expect(e?.text).toBe('Kari la til spiller på G14.');
    expect(e?.text).not.toContain('Ola');
    expect(describeChange('players', { name: 'A', checks: {} }, { name: 'A', checks: { x: true } }, ctx)).toBeNull();
    expect(pluralizePlayers(e!.text, 12)).toBe('Kari la til 12 spillere på G14.');
  });
  it('tilganger og nøkler', () => {
    expect(describeChange('members', { name: 'Per', role: 'leader', teamIds: [] }, { name: 'Per', role: 'admin', teamIds: [] }, ctx)?.text).toBe('Kari endret rollen til Per til baneansvarlig.');
    expect(describeChange('keys', { label: 'Bod', holderName: 'Per' }, { label: 'Bod', holderName: 'Per', returnedDay: '2026-01-01' }, ctx)?.text).toBe('Kari registrerte at nøkkelen «Bod» er levert.');
  });
});

describe('validering fra test 2', () => {
  it('fødselsdato og -år', () => {
    expect(parseBirth('12.03.2014')).toBe(2014);
    expect(parseBirth('31.02.2016')).toBeNull();
    expect(parseBirth('2014-03-12')).toBe(2014);
    expect(parseBirth('12.03.2014 00:00')).toBe(2014);
    expect(birthYearError(1850, 2026)).toMatch(/mellom 1926 og 2026/);
    expect(birthYearError(2014, 2026)).toBeNull();
  });
  it('spillerimport stopper ugyldige datoer og doble linjer', () => {
    const r = parsePlayerList('Navn\tFødselsdato\nOla\t31.02.2016\nKari\t2014\nKari\t2014', 2026);
    expect(r.rows).toEqual([{ name: 'Kari', birthYear: 2014 }]);
    expect(r.errors.length).toBe(2);
  });
  it('telefonnummer', () => {
    expect(validPhone('912 34 567')).toBe(true);
    expect(validPhone('+47 912 34 567')).toBe(true);
    expect(validPhone('00000000')).toBe(false);
    expect(validPhone('12345')).toBe(false);
  });
  it('lag og baner', () => {
    const others = [{ id: 'a', name: 'G14' }];
    const t = { name: 'g14', icalUrl: 'ftp://x.no/a.ics', matchBlockMinutes: -5, warmupMinutes: 30 };
    expect(validateTeam(t, others, 'b')).toHaveLength(3);
    expect(validateTeam({ ...t, name: 'G14' }, others, 'a').some((m) => m.includes('finnes allerede'))).toBe(false);
    expect(validCalendarUrl('webcal://www.fotball.no/x.ics')).toBe(true);
    expect(validCalendarUrl('https://fotball.no/x')).toBe(true);
    expect(validateField({ name: 'Kunstgress 1 ' }, [{ id: 'k', name: 'kunstgress 1' }], '')).toHaveLength(1);
  });
  it('dugnad og salg med dato som har passert', () => {
    const d = { title: 'Rydding', day: '2026-01-01', teamIds: ['a'] };
    expect(validateDugnad2(d, { today: '2026-02-01' })).toHaveLength(1);
    expect(validateDugnad2(d, { today: '2026-02-01', originalDay: '2026-01-01' })).toEqual([]);
    const shop = { open: true, payment: 'Vipps', products: [{ id: 'p', name: 'Brikett', price: 100 }], closesDay: '2026-01-01' };
    expect(validateShop2(shop, { today: '2026-02-01' })).toHaveLength(1);
  });
  it('flertall', () => {
    expect(plural(1, 'spiller', 'spillere')).toBe('1 spiller');
    expect(plural(3, 'spiller', 'spillere')).toBe('3 spillere');
  });
});

// ---------- Roller på lagene ----------
import { cleanTitles, titleText, staffForTeam, teamRoles, DEFAULT_TEAM_ROLES } from './teamRoles';

describe('roller på lagene', () => {
  it('standardliste og rydding', () => {
    expect(teamRoles(null)).toEqual(DEFAULT_TEAM_ROLES);
    expect(teamRoles({ teamRoles: ['Coach'] })).toEqual(['Coach']);
    expect(cleanTitles([' Trener ', 'trener', '', 3, 'Lagleder'])).toEqual(['Trener', 'Lagleder']);
  });
  it('tekst', () => {
    expect(titleText(['Trener', 'Lagleder'])).toBe('Trener og lagleder');
    expect(titleText(['Trener', 'Lagleder', 'Dugnadsansvarlig'])).toBe('Trener, lagleder og dugnadsansvarlig');
    expect(titleText([], 'Lagleder')).toBe('Lagleder');
  });
  it('sorterer etter klubbens rekkefølge og navn', () => {
    const people = [
      { name: 'Åse', titles: ['Dugnadsansvarlig'], teamIds: ['a'] },
      { name: 'Per', titles: ['Lagleder'], teamIds: ['a'] },
      { name: 'Kari', titles: ['Trener'], teamIds: ['a'] },
      { name: 'Ola', titles: ['Trener'], teamIds: ['b'] },
      { name: 'Bo', teamIds: ['a'] },
    ];
    expect(staffForTeam(people, 'a', DEFAULT_TEAM_ROLES).map((p) => p.name)).toEqual(['Kari', 'Per', 'Åse', 'Bo']);
  });
  it('spillerimport leser posisjon', () => {
    expect(parsePlayerList('Navn\tPosisjon\nKari\tKeeper').rows).toEqual([{ name: 'Kari', position: 'Keeper' }]);
  });
});
