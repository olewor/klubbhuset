// Testdata for demoklubben HBK: baner og lag slik klubben har dem i dag.
// Kilden er oppsettfilen scripts/oppsett/hbk.json, den samme som brukes med importskriptet
// (scripts/import-setup.mjs). Brukes av demoen (web/preview/seed.js) og emulatoren
// (scripts/seed-emulator.mjs). Bare vanlig JavaScript her, så filen kan lastes både i nettleser og i Node.
import setup from '../../scripts/oppsett/hbk.json' with { type: 'json' };

export const hbkFields = setup.fields.map((f, i) => ({
  id: f.id,
  data: { name: f.name, group: f.group ?? '', parts: f.parts, order: i + 1, matchNames: f.matchNames ?? [], active: f.active ?? true, favorite: !!f.favorite,
    ...(f.externalBooking ? { externalBooking: true } : {}), ...(f.rental ? { rental: f.rental } : {}) },
}));

export const hbkTeams = setup.teams.map((t, i) => ({
  id: t.id,
  data: {
    name: t.name, group: t.group ?? '', colorGroup: t.colorGroup ?? '', icalUrl: t.icalUrl ?? '', active: t.active ?? true, order: i + 1,
    matchBlockMinutes: t.matchBlockMinutes ?? 120, warmupMinutes: t.warmupMinutes ?? 30, matchParts: t.matchParts ?? [],
    ...(t.external ? { external: true, ...(t.org ? { org: t.org } : {}) } : {}),
  },
}));

/** Klubbens farger per gruppe, fra samme oppsettfil. */
export const hbkGroupColors = setup.groupColors ?? {};
