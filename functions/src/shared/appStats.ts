// Anonym bruksstatistikk per klubb (appStats): bare tellere per funksjon og dag, ingen personer og ingen
// informasjonskapsler. Telles i Cloud Functions når funksjonen brukes, og vises på driftssiden.

export const USAGE_KEYS = {
  okter: 'Økter i appen',
  booking: 'Bookinger',
  flytting: 'Flyttet booking',
  dugnad: 'Dugnadspåmeldinger',
  bestilling: 'Bestillinger fra salg',
  utleie: 'Forespørsler om leie',
  provetrening: 'Prøvetrening',
  samkjoring: 'Samkjøring',
  invitasjon: 'Invitasjoner sendt',
  ai: 'AI-verktøy',
  forslag: 'Forslag til klubben',
} as const;
export type UsageKey = keyof typeof USAGE_KEYS;

/** usageStats/{clubId}_{YYYY-MM} */
export interface UsageMonth {
  clubId: string;
  month: string;
  total: Partial<Record<UsageKey, number>>;
  /** Per dag i måneden ("01"–"31") */
  days: Record<string, Partial<Record<UsageKey, number>>>;
  updatedAt: number;
}

export const usageDocId = (clubId: string, osloDay: string) => `${clubId}_${osloDay.slice(0, 7)}`;

/** Summerer flere måneder per klubb, og antall dager med aktivitet. */
export function summarizeUsage(docs: UsageMonth[]): Map<string, { total: Partial<Record<UsageKey, number>>; activeDays: number }> {
  const out = new Map<string, { total: Partial<Record<UsageKey, number>>; activeDays: number }>();
  for (const d of docs) {
    const cur = out.get(d.clubId) ?? { total: {}, activeDays: 0 };
    for (const [k, v] of Object.entries(d.total ?? {}) as [UsageKey, number][]) cur.total[k] = (cur.total[k] ?? 0) + v;
    cur.activeDays += Object.values(d.days ?? {}).filter((x) => Object.values(x).some((n) => (n ?? 0) > 0)).length;
    out.set(d.clubId, cur);
  }
  return out;
}
