// Plattformnivå: driftsside, support og AI-hjelp. Ren logikk uten Firebase, så den kan testes.

/** Status på en henvendelse fra nettsiden eller en supportsak. */
export type CaseStatus = 'new' | 'answered' | 'customer' | 'closed';
export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  new: 'Ny',
  answered: 'Besvart',
  customer: 'Kunde',
  closed: 'Avsluttet',
};

export interface CaseReply {
  text: string;
  at: number;
  by: string;
}

/** Supportsak fra appen (hjelpeknappen eller AI-chatten). Lagres i supportTickets. */
export interface SupportTicket {
  uid: string | null;
  email: string;
  name: string;
  clubId: string | null;
  message: string;
  /** Samtalen med AI-hjelpen, hvis saken ble sendt derfra */
  chat?: HelpMessage[];
  status: CaseStatus;
  replies?: CaseReply[];
  createdAt: number;
  updatedAt: number;
}

/** Områder et forslag kan gjelde. Brukes til å sortere forslagene på driftssiden. */
export const SUGGESTION_AREAS = {
  baner: 'Baner og booking',
  dugnad: 'Dugnad',
  lag: 'Lag og personer',
  kommunikasjon: 'Varsler og e-post',
  annet: 'Annet',
} as const;
export type SuggestionArea = keyof typeof SUGGESTION_AREAS;

/** Forslag til forbedring fra en bruker (forslagskassen). Lagres i suggestions. */
export interface Suggestion {
  uid: string | null;
  /** Tom hvis brukeren ikke ønsker svar */
  email: string;
  name: string;
  clubId: string | null;
  area: SuggestionArea;
  message: string;
  status: CaseStatus;
  replies?: CaseReply[];
  createdAt: number;
  updatedAt: number;
}

export interface HelpMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Samtale med AI-hjelpen. Lagres i helpChats og slettes etter HELP_KEEP_DAYS. */
export interface HelpChat {
  uid: string;
  clubId: string | null;
  role: 'admin' | 'leader' | null;
  messages: HelpMessage[];
  createdAt: number;
  updatedAt: number;
}

export const HELP_KEEP_DAYS = 90;
/** Hvor lenge avsluttede saker og henvendelser beholdes. */
export const CASE_KEEP_DAYS = 365;
export const HELP_DAILY_LIMIT = 40;
export const HELP_MAX_TURNS = 12;
export const HELP_QUESTION_MAX = 1500;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** Plattformadministratorer fra miljøvariabelen PLATFORM_ADMINS (kommaseparerte e-postadresser). */
export function parseAdminList(v: string | undefined): string[] {
  return (v ?? '').split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => EMAIL.test(s));
}

export interface NewClubInput {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  adminEmail: string;
  adminName: string;
}

export function parseNewClub(body: unknown): { ok: true; value: NewClubInput } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const v: NewClubInput = {
    id: text(b.id, 40).toLowerCase(),
    name: text(b.name, 100),
    shortName: text(b.shortName, 30),
    primaryColor: text(b.primaryColor, 7) || '#2B6E1F',
    adminEmail: text(b.adminEmail, 200).toLowerCase(),
    adminName: text(b.adminName, 100),
  };
  if (!/^[a-z0-9-]{2,30}$/.test(v.id)) return { ok: false, error: 'Kortnavnet i adressen må være 2–30 tegn: små bokstaver, tall og bindestrek.' };
  if (!v.name) return { ok: false, error: 'Skriv klubbens navn.' };
  if (!/^#[0-9a-fA-F]{6}$/.test(v.primaryColor)) return { ok: false, error: 'Fargen må være en hex-kode, f.eks. #2B6E1F.' };
  if (!EMAIL.test(v.adminEmail)) return { ok: false, error: 'Skriv en gyldig e-postadresse for baneansvarlig.' };
  if (!v.shortName) v.shortName = v.name;
  return { ok: true, value: v };
}

/** Standardoppsett for en ny klubb. Klubben endrer resten selv under Admin. */
export function newClubDoc(v: NewClubInput, now: number) {
  return {
    name: v.name,
    shortName: v.shortName,
    primaryColor: v.primaryColor,
    logoUrl: '',
    bookingMode: 'direct' as const,
    lockerRooms: ['1', '2', '3', '4', 'Dommer'],
    dayStartHour: 15,
    dayEndHour: 22,
    reminders: true,
    createdAt: now,
  };
}

export function parseTicket(body: unknown, signedInEmail: string | null): { ok: true; value: { email: string; name: string; message: string; clubId: string | null; chat: HelpMessage[] } } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const email = (signedInEmail ?? text(b.email, 200)).toLowerCase();
  const message = text(b.message, 4000);
  const clubId = text(b.clubId, 40) || null;
  if (!EMAIL.test(email)) return { ok: false, error: 'Skriv en gyldig e-postadresse, så vi kan svare deg.' };
  if (message.length < 5) return { ok: false, error: 'Beskriv kort hva du trenger hjelp med.' };
  return { ok: true, value: { email, name: text(b.name, 100), message, clubId, chat: cleanChat(b.chat) } };
}

/** Rydder en samtale fra klienten: bare gyldige roller, begrenset lengde og antall. */
export function cleanChat(v: unknown): HelpMessage[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((m): m is HelpMessage => !!m && typeof m === 'object' && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    .slice(-HELP_MAX_TURNS * 2);
}

/**
 * Meldingene som sendes til modellen: de siste rundene, startet med et brukerspørsmål
 * og med roller som veksler.
 */
export function chatWindow(history: HelpMessage[], question: string): HelpMessage[] {
  const all = [...history, { role: 'user' as const, content: question }].slice(-HELP_MAX_TURNS * 2);
  const out: HelpMessage[] = [];
  for (const m of all) {
    if (out.length === 0 && m.role !== 'user') continue;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1] = { role: m.role, content: `${out[out.length - 1].content}\n\n${m.content}` };
    else out.push(m);
  }
  return out;
}

/** Teller for AI-hjelpen per bruker og dag. Returnerer ny teller, eller null når grensen er nådd. */
export function nextUsage(cur: { day?: string; count?: number } | undefined, today: string, limit = HELP_DAILY_LIMIT): { day: string; count: number } | null {
  const count = cur?.day === today ? (cur.count ?? 0) : 0;
  if (count >= limit) return null;
  return { day: today, count: count + 1 };
}

/**
 * Leser et forslag fra klienten. E-post er valgfri: uten e-post kan vi ikke svare,
 * men forslaget tas likevel imot. Innlogget bruker sender med sin bekreftede adresse.
 */
export function parseSuggestion(body: unknown, signedInEmail: string | null): { ok: true; value: { email: string; name: string; message: string; clubId: string | null; area: SuggestionArea } } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const wantsReply = b.reply !== false;
  const email = wantsReply ? (signedInEmail ?? text(b.email, 200)).toLowerCase() : '';
  const message = text(b.message, 4000);
  const area = (typeof b.area === 'string' && b.area in SUGGESTION_AREAS ? b.area : 'annet') as SuggestionArea;
  if (email && !EMAIL.test(email)) return { ok: false, error: 'E-postadressen ser ikke riktig ut. La feltet stå tomt hvis du ikke trenger svar.' };
  if (message.length < 5) return { ok: false, error: 'Skriv litt om forslaget ditt.' };
  return { ok: true, value: { email, name: wantsReply ? text(b.name, 100) : '', message, clubId: text(b.clubId, 40) || null, area } };
}
