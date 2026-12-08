// Testdata for demoklubben HBK: baner og lag slik klubben har dem i dag.
// Brukes av demoen (web/preview/seed.js) og emulatoren (scripts/seed-emulator.mjs).
// Bare vanlig JavaScript her, så filen kan lastes både i nettleser og i Node.

/** [id, navn, deler, kampnavn fra fotball.no, favoritt] */
const FIELDS = [
  ['aka-arena', 'Aka Arena', 4, ['Aka Arena', 'AKA Arena'], true],
  ['hbk-banen', 'Kunstgress - HBK Banen', 4, ['HBK Banen', 'HBK-banen'], true],
  ['sb1-7er', 'Kunstgress - Sparebank 1 7er', 2, ['Sparebank 1 7er'], true],
  ['schionghallen', 'Kunstgress - Schionghallen', 1, ['Schionghallen'], true],
  ['stadion', 'Hønefoss Gress 1 - stadion', 2, ['Hønefoss Gress 1', 'Hønefoss stadion'], false],
  ['hov-7er', 'Kunstgress - Hov 7er (disponibel kl. 17.00-20.00 man-tor)', 1, [], false],
  ['gress-3a', 'Gress 3A', 1, ['Gress 3A'], false],
  ['gress-3b', 'Gress 3B', 1, ['Gress 3B'], false],
  ['gress-5c', 'Gress 5C', 1, ['Gress 5C'], false],
  ['gress-5d', 'Gress 5D', 1, ['Gress 5D'], false],
  ['gress-7b', 'Gress 7B', 1, ['Gress 7B'], false],
  ['gress-7c', 'Gress 7C', 1, ['Gress 7C'], false],
  ['benterudhallen', 'Idrettshall - Benterudhallen', 1, [], false],
  ['hovhallen', 'Idrettshall - Hovhallen', 1, [], false],
  ['ringerikshallen', 'Idrettshall - Ringerikshallen', 1, [], false],
  ['ulleralhallen', 'Idrettshall - Ullerålhallen', 1, [], false],
  ['veienmarka', 'Idrettshall Veienmarka U-Skole', 1, [], false],
  ['veien-skole', 'Idrettshall - Veien skole', 1, [], false],
  ['liten-sal', 'Klubbhus - liten sal', 1, [], false],
  ['moterom', 'Klubbhuset - møterom', 1, [], false],
  ['kiosk', 'Kiosk', 1, [], false],
  ['garderobe-2', 'Garderobe 2 kommunal', 1, [], false],
  ['garderobe-3', 'Garderobe 3 kommunal', 1, [], false],
];

export const hbkFields = FIELDS.map(([id, name, parts, matchNames, favorite], i) => ({
  id, data: { name, parts, order: i + 1, matchNames, active: true, favorite },
}));

const GROUPS = {
  Barn: ['G6 Grønn', 'G6 Hvit', 'G6 Sort', 'G7 Hvit', 'J7 Hvit', 'J7 Sort', 'G8 Hvit', 'G8 Sort', 'G9 Hvit', 'G9 Sort',
    'G10 Hvit', 'G10 Sort', 'J10-1', 'J10 Sort', 'G11 Grønn', 'G11 Hvit', 'G11 Sort', 'G12-1'],
  Ungdom: ['G13-1', 'J13-1', 'G14-1', 'G14-2', 'J15-1', 'G16-1', 'J16-1', 'J17-1', 'J17-2', 'G19-1'],
  Voksen: ['Menn Senior A', 'Menn 2', 'Kvinner senior A', 'Kvinner 2', 'FFU Bulldogs', 'FFU Tigers', 'Trening'],
};

const slug = (s) => s.toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const hbkTeams = Object.entries(GROUPS).flatMap(([group, names], g) => names.map((name, i) => ({
  id: slug(name),
  data: {
    name, group, icalUrl: '', active: true, order: (g + 1) * 100 + i,
    // Barnefotball (3er/5er/7er) bruker en del av banen og kortere tid.
    matchBlockMinutes: group === 'Barn' ? 75 : 120,
    warmupMinutes: group === 'Barn' ? 15 : 30,
    matchParts: group === 'Barn' ? [0] : [],
  },
})));
