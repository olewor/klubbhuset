// Abonnement og fakturagrunnlag for klubbene. Ren logikk uten Firebase, så den kan testes.
// Alle beløp er inkludert mva. Det legges aldri mva på toppen noe sted.

import { addDays, addMonths, monthRange, parseDay } from './time';

export const PRICE_MONTH = 249;
export const PRICE_HALFYEAR = 1245;
/** Sluttdato for gratisperioden for klubber som registrerer seg selv. Driftssiden kan endre den per klubb. */
export const DEFAULT_TRIAL_ENDS = '2027-06-30';
/** Klubben må si fra så mange dager før gratisperioden slutter hvis de ikke vil fortsette. */
export const TRIAL_NOTICE_DAYS = 15;
/** E-post om at gratisperioden snart er slutt sendes så mange dager før. */
export const TRIAL_REMINDER_DAYS = 30;

/** free: varig gratis avtale satt på driftssiden (f.eks. pilotklubb). Faktureres aldri og får ikke varsel. */
export type SubscriptionStatus = 'trial' | 'active' | 'cancelled' | 'free';
export type Plan = 'month' | 'halfyear';

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  trial: 'Prøveperiode',
  active: 'Aktiv',
  cancelled: 'Oppsagt',
  free: 'Gratis avtale',
};
export const PLAN_LABEL: Record<Plan, string> = {
  month: 'Månedlig, 249 kr',
  halfyear: 'Halvår, 1.245 kr',
};

/** Abonnementet og fakturakontakten til en klubb. Lagres i billing/{clubId}, ikke på det offentlige klubbdokumentet. */
export interface Billing {
  status: SubscriptionStatus;
  /** YYYY-MM-DD: siste dag i gratisperioden. Settes som fast dato ved oppretting. */
  trialEnds: string;
  plan: Plan | null;
  /** YYYY-MM: første måned klubben betaler for */
  billingFrom: string | null;
  /** YYYY-MM-DD: ved oppsigelse, siste dag med full tilgang. Deretter bare lesetilgang. */
  accessUntil: string | null;
  cancelledAt: number | null;
  contactName: string;
  contactEmail: string;
  orgNumber: string;
  /** Intern merknad på driftssiden */
  note?: string;
  /** Satt på driftssiden: klubben kan bruke Lagtids nøkkel til «Forslag fra Claude» når den ikke har egen. */
  platformAi?: boolean;
  /** trialEnds som varselet om slutt på gratisperioden er sendt for */
  trialReminderFor?: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Sjekker et norsk organisasjonsnummer (9 siffer, kontrollsiffer modulus 11). */
export function validOrgNumber(v: string): boolean {
  const s = v.replace(/\s/g, '');
  if (!/^\d{9}$/.test(s)) return false;
  const w = [3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((acc, x, i) => acc + x * Number(s[i]), 0);
  const rest = 11 - (sum % 11);
  const check = rest === 11 ? 0 : rest;
  return check !== 10 && check === Number(s[8]);
}

export const cleanOrgNumber = (v: string) => v.replace(/\s/g, '');
export const formatOrgNumber = (v: string) => cleanOrgNumber(v).replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');

/** Halvåret dagen ligger i: 1. mars–31. august eller 1. september–28./29. februar. */
export function halfYearOf(day: string): { start: string; end: string } {
  const { year, month } = parseDay(day);
  if (month >= 3 && month <= 8) return { start: `${year}-03-01`, end: `${year}-08-31` };
  const y = month >= 9 ? year : year - 1;
  return { start: `${y}-09-01`, end: addDays(`${y + 1}-03-01`, -1) };
}

/** Siste dag i fristen for å si opp et halvår: én måned før periodeslutt. */
export function halfYearDeadline(periodEnd: string): string {
  return addMonths(periodEnd, -1);
}

/**
 * Hvor lenge klubben har full tilgang når den sier opp i dag.
 * Prøveperiode: ut gratisperioden. Månedlig: ut måneden. Halvår: ut perioden hvis
 * oppsigelsen kommer senest én måned før periodeslutt, ellers ut neste periode.
 */
export function accessUntilOnCancel(b: Pick<Billing, 'status' | 'plan' | 'trialEnds'>, today: string): string {
  if (b.status === 'trial' || !b.plan) return b.trialEnds >= today ? b.trialEnds : monthRange(today).last;
  if (b.plan === 'month') return monthRange(today).last;
  const cur = halfYearOf(today);
  if (today <= halfYearDeadline(cur.end)) return cur.end;
  return halfYearOf(addDays(cur.end, 1)).end;
}

/** Siste dag klubben kan si fra om at de ikke vil fortsette etter gratisperioden. */
export function trialNoticeDate(trialEnds: string): string {
  return addDays(trialEnds, -TRIAL_NOTICE_DAYS);
}

/** Om klubben bare skal ha lesetilgang (oppsagt og perioden er ute). Prøveperioden alene sperrer aldri. */
export function isReadOnly(b: Pick<Billing, 'status' | 'accessUntil'>, today: string): boolean {
  return b.status === 'cancelled' && !!b.accessUntil && today > b.accessUntil;
}

export interface InvoiceLine {
  clubId: string;
  club: string;
  contactName: string;
  contactEmail: string;
  orgNumber: string;
  periodFrom: string;
  periodTo: string;
  amount: number;
  plan: Plan;
}

const monthOf = (day: string) => day.slice(0, 7);

/**
 * Fakturagrunnlag for en måned (YYYY-MM). Faktureres forskuddsvis:
 * månedlig for måneden, halvår når perioden starter (mars og september).
 * Starter et halvårsabonnement midt i en periode, faktureres resten av perioden med månedspris.
 */
export function invoiceLines(clubs: { id: string; name: string; billing: Billing }[], month: string): InvoiceLine[] {
  const first = `${month}-01`;
  const lines: InvoiceLine[] = [];
  for (const { id, name, billing: b } of clubs) {
    if (b.status === 'trial' || b.status === 'free' || !b.plan || !b.billingFrom || month < b.billingFrom) continue;
    if (b.accessUntil && first > b.accessUntil) continue;
    const base = { clubId: id, club: name, contactName: b.contactName, contactEmail: b.contactEmail, orgNumber: b.orgNumber, plan: b.plan };
    if (b.plan === 'month') {
      lines.push({ ...base, periodFrom: first, periodTo: monthRange(first).last, amount: PRICE_MONTH });
      continue;
    }
    const period = halfYearOf(first);
    if (period.start === first) {
      lines.push({ ...base, periodFrom: first, periodTo: period.end, amount: PRICE_HALFYEAR });
    } else if (b.billingFrom === month) {
      const months = monthsBetween(first, period.end);
      lines.push({ ...base, periodFrom: first, periodTo: period.end, amount: Math.min(PRICE_HALFYEAR, months * PRICE_MONTH) });
    }
  }
  return lines.sort((a, b) => a.club.localeCompare(b.club, 'nb'));
}

/** Antall hele kalendermåneder fra og med første dag til og med siste dag. */
function monthsBetween(from: string, to: string): number {
  const a = parseDay(from), b = parseDay(to);
  return (b.year - a.year) * 12 + (b.month - a.month) + 1;
}

/** Beløp per år inkl. mva for en betalingsform. */
export function yearlyAmount(plan: Plan): number {
  return plan === 'month' ? PRICE_MONTH * 12 : PRICE_HALFYEAR * 2;
}

export interface IncomeForecast {
  /** Aktive klubber som betaler nå */
  paying: { clubs: number; perYear: number };
  /** Klubber i prøveperioden. Uten valgt betaling regnes de som spenn mellom halvår (lavest) og månedlig (høyest). */
  trial: { clubs: number; min: number; max: number };
  /** Klubber med varig gratis avtale */
  free: number;
  /** Oppsagt, regnes ikke med */
  cancelled: number;
  /** Klubber uten registrert abonnement */
  missing: number;
  /** Aktive + prøveperiode per år */
  total: { min: number; max: number };
}

/** Potensiell årlig inntekt inkl. mva hvis aktive fortsetter og alle i prøveperioden går over til betaling. */
export function incomeForecast(billings: (Pick<Billing, 'status' | 'plan'> | null | undefined)[]): IncomeForecast {
  const f: IncomeForecast = { paying: { clubs: 0, perYear: 0 }, trial: { clubs: 0, min: 0, max: 0 }, free: 0, cancelled: 0, missing: 0, total: { min: 0, max: 0 } };
  for (const b of billings) {
    if (!b) f.missing++;
    else if (b.status === 'free') f.free++;
    else if (b.status === 'cancelled') f.cancelled++;
    else if (b.status === 'active') {
      f.paying.clubs++;
      f.paying.perYear += yearlyAmount(b.plan ?? 'month');
    } else {
      f.trial.clubs++;
      f.trial.min += b.plan ? yearlyAmount(b.plan) : yearlyAmount('halfyear');
      f.trial.max += b.plan ? yearlyAmount(b.plan) : yearlyAmount('month');
    }
  }
  f.total = { min: f.paying.perYear + f.trial.min, max: f.paying.perYear + f.trial.max };
  return f;
}

/** Første måned å fakturere etter gratisperioden. */
export function firstBillingMonth(trialEnds: string): string {
  return monthOf(addDays(trialEnds, 1));
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Fakturagrunnlaget som CSV (semikolon, for norsk Excel). */
export function invoiceCsv(lines: InvoiceLine[]): string {
  const head = ['Klubb', 'Kontaktperson', 'E-post', 'Organisasjonsnummer', 'Periode fra', 'Periode til', 'Beløp inkl. mva'];
  const rows = lines.map((l) => [l.club, l.contactName, l.contactEmail, l.orgNumber, l.periodFrom, l.periodTo, l.amount]);
  return [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

/** Teksten i e-posten som sendes før gratisperioden er slutt. */
export function trialReminderText(club: string, trialEnds: string, formatDay: (d: string) => string): { subject: string; text: string } {
  return {
    subject: `Gratisperioden for ${club} i Lagtid slutter ${formatDay(trialEnds)}`,
    text:
      `Hei!\n\nGratisperioden for ${club} i Lagtid varer til og med ${formatDay(trialEnds)}.\n\n` +
      `Hva skjer videre:\n` +
      `- Dere fortsetter som før, og alt dere har lagt inn blir liggende.\n` +
      `- Prisen er ${PRICE_MONTH} kr i måneden, eller ${PRICE_HALFYEAR.toLocaleString('nb-NO')} kr for et halvår: betal for fem måneder, få seks. Alle priser er inkludert mva.\n` +
      `- Alle funksjoner er med, uansett hvor stor klubben er.\n` +
      `- Faktura sendes forskuddsvis på e-post.\n\n` +
      `Vil dere ikke fortsette, si fra innen ${formatDay(trialNoticeDate(trialEnds))}. Det gjør dere under Admin → Innstillinger → Abonnement, eller ved å svare på denne e-posten.\n\n` +
      `Hilsen Lagtid\n`,
  };
}

export type AiProvider = 'anthropic' | 'openai' | 'gemini';
export const AI_PROVIDERS: AiProvider[] = ['anthropic', 'openai', 'gemini'];
export const AI_PROVIDER_LABEL: Record<AiProvider, string> = {
  anthropic: 'Claude (Anthropic)',
  openai: 'ChatGPT (OpenAI)',
  gemini: 'Gemini (Google)',
};
/** Kort navn til knapper og meldinger */
export const AI_PROVIDER_SHORT: Record<AiProvider, string> = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };
/** Standardmodell per leverandør. Klubben kan velge en annen modell selv. */
export const AI_DEFAULT_MODEL: Record<AiProvider, string> = {
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-5',
  gemini: 'gemini-2.5-pro',
};
/** Der klubben lager nøkkelen */
export const AI_KEY_URL: Record<AiProvider, string> = {
  anthropic: 'https://console.anthropic.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  gemini: 'https://aistudio.google.com/apikey',
};

export const isAiProvider = (v: unknown): v is AiProvider => typeof v === 'string' && (AI_PROVIDERS as string[]).includes(v);

/** aiSettings/{clubId}: det baneansvarlig ser om klubbens AI-nøkkel. Selve nøkkelen ligger i clubSecrets/{clubId}. */
export interface AiSettings {
  provider: AiProvider;
  /** De fire siste tegnene i nøkkelen */
  keyHint: string;
  /** Modell klubben har valgt, null = standard for leverandøren */
  model: string | null;
  updatedAt: number;
}

/** Enkel formsjekk av en API-nøkkel. Om den virker, ser vi først ved bruk. */
export function validAiKey(v: string, provider: AiProvider = 'anthropic'): boolean {
  const k = v.trim();
  if (provider === 'anthropic') return /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(k);
  if (provider === 'openai') return /^sk-(?!ant-)[A-Za-z0-9_-]{20,300}$/.test(k);
  return /^AIza[A-Za-z0-9_-]{30,40}$/.test(k);
}

/** Modellnavn klubben selv skriver inn: bare tegn som brukes i modellnavn. */
export const validModelName = (v: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{1,80}$/.test(v.trim());

/** Det som vises om nøkkelen: bare de fire siste tegnene. */
export const aiKeyHint = (v: string) => `…${v.trim().slice(-4)}`;
