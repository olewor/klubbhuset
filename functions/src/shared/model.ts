// Delte typer for Klubbhuset. Brukes av både Cloud Functions og webappen.
// Ingen Firebase-importer her: filen må kunne kjøres i nettleser og i Node.

/** Alle tider lagres som epoch-millisekunder (UTC). Visning skjer i Europe/Oslo. */
export type EpochMs = number;

export type Role = 'admin' | 'leader';

export type BookingMode = 'direct' | 'approval';

export interface Club {
  name: string;
  shortName?: string;
  /** Hovedfarge i appen, f.eks. "#2B6E1F" */
  primaryColor?: string;
  logoUrl?: string;
  /** direct = lagledere booker rett; approval = alt må godkjennes av admin */
  bookingMode: BookingMode;
  /** Navn på garderober, f.eks. ["1", "2", "3", "Dommer"] */
  lockerRooms: string[];
  /** Kalendervisningen viser dette tidsrommet (timer, lokal tid) */
  dayStartHour: number;
  dayEndHour: number;
  /** Påminnelse til lagledere dagen før (standard på) */
  reminders?: boolean;
  /**
   * Farge per gruppe (nøkkel fra GROUP_PALETTE i colors.ts), f.eks. { teams: { Barn: 'gronn' } }.
   * Grupper uten valg får farge automatisk.
   */
  groupColors?: { teams?: Record<string, string>; fields?: Record<string, string> };
  /** Maler for kampdugnader, f.eks. én for herrenes og én for damenes A-lag */
  dugnadTemplates?: DugnadTemplate[];
  createdAt?: EpochMs;
}

/**
 * En bane deles i 1, 2 eller 4 like deler.
 * 4 deler: 0 = A øvre, 1 = B øvre, 2 = A nedre, 3 = B nedre.
 * Halv A = [0, 2], halv B = [1, 3]. Hel = alle.
 */
export type PartCount = 1 | 2 | 4;

export interface Field {
  name: string;
  parts: PartCount;
  /** Rekkefølge i kalenderen */
  order: number;
  /** Tekster som kan stå i «sted» i kampoppsettet fra fotball.no, f.eks. ["AKA Arena", "Kunstgress 1"] */
  matchNames: string[];
  active: boolean;
  /** Favoritt: de mest brukte banene. Vises i kalenderen og på infoskjermen som standard. */
  favorite?: boolean;
  /** Gruppe, f.eks. «Kunstgress», «Gress» eller «Hall». Tom = ingen gruppe. */
  group?: string;
}

export interface Team {
  name: string;
  /** Kalenderlenke (iCal) fra fotball.no for laget. Tom = ingen kampsynk. */
  icalUrl?: string;
  /** Hvor lenge banen holdes av for en hjemmekamp, i minutter (inkl. oppvarming) */
  matchBlockMinutes: number;
  /** Minutter før avspark banen reserveres fra */
  warmupMinutes: number;
  /** Hvilke banedeler en hjemmekamp bruker. Tom = hele banen. */
  matchParts?: number[];
  active: boolean;
  order: number;
  /** Gruppe i lister, f.eks. «Barn», «Ungdom» eller «Voksen». Tom = ingen gruppe. */
  group?: string;
  /**
   * Fargegruppe, f.eks. «8–9 år» eller «A-lag». Gir laget farge i kalenderen uten å endre sorteringen.
   * Tom = laget får fargen til gruppen.
   */
  colorGroup?: string;
}

export interface Member {
  role: Role;
  teamIds: string[];
  name: string;
  email: string;
  createdAt: EpochMs;
}

export interface Invite {
  email: string;
  role: Role;
  teamIds: string[];
  name?: string;
  createdAt: EpochMs;
  createdBy: string;
}

export type BookingStatus = 'confirmed' | 'pending' | 'conflict' | 'cancelled' | 'rejected';
export type BookingKind = 'training' | 'match' | 'event';
export type BookingSource = 'manual' | 'fiks';

export interface Booking {
  fieldId: string;
  parts: number[];
  teamId: string | null;
  /** Visningsnavn, f.eks. «G14» eller «G16 – Jevnaker» */
  title: string;
  kind: BookingKind;
  source: BookingSource;
  status: BookingStatus;
  start: EpochMs;
  end: EpochMs;
  /** Lokal dato (Europe/Oslo) «YYYY-MM-DD», for spørringer per dag */
  day: string;
  lockerRooms: string[];
  note?: string;
  seriesId?: string | null;
  /** Ekstern id (UID fra fotball.no-kalenderen) for kamper */
  externalId?: string | null;
  /** Hvorfor bookingen er i konflikt, vises til lagleder */
  conflictReason?: string | null;
  createdBy: string | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface Closure {
  fieldId: string;
  /** Tom = hele banen */
  parts: number[];
  start: EpochMs;
  end: EpochMs;
  reason: string;
  createdBy: string;
  createdAt: EpochMs;
}

export interface SyncStatus {
  lastRunAt: EpochMs;
  ok: boolean;
  teams: number;
  events: number;
  created: number;
  updated: number;
  removed: number;
  conflicts: number;
  errors: string[];
}

export interface AppNotification {
  title: string;
  body: string;
  clubId: string;
  bookingId?: string;
  createdAt: EpochMs;
  read: boolean;
}

/** Statuser som holder av banen (sperrer for andre). */
export const BLOCKING_STATUSES: BookingStatus[] = ['confirmed', 'pending'];

export const SLOT_MINUTES = 15;
export const MAX_SERIES_OCCURRENCES = 40;

/**
 * Lagsiden: informasjon laget selv eller klubben legger inn, satt sammen av seksjoner.
 * Offentlige seksjoner ligger i clubs/{clubId}/teamPages/{teamId} (alle kan lese).
 * Interne seksjoner ligger i clubs/{clubId}/teamPagesInternal/{teamId} (bare innloggede i klubben).
 * Nye seksjonstyper kan legges til uten å endre lagringen; appen hopper over typer den ikke kjenner.
 */
export type TeamSectionKind = 'text' | 'links' | 'dates';
export type TeamSectionVisibility = 'public' | 'internal';

export interface TeamDate {
  /** Lokal dato «YYYY-MM-DD» */
  day: string;
  /** «HH:MM», valgfritt */
  from?: string;
  to?: string;
  title: string;
  place?: string;
  note?: string;
}

export interface TeamSection {
  id: string;
  kind: TeamSectionKind;
  title: string;
  visibility: TeamSectionVisibility;
  /** Plass på siden. Offentlige og interne seksjoner lagres hver for seg, så rekkefølgen lagres her. */
  pos?: number;
  /** kind = text: ren tekst. Tomme linjer gir nye avsnitt, og nettadresser blir lenker. */
  body?: string;
  /** kind = links */
  links?: { label: string; url: string }[];
  /** kind = dates: dugnader, foreldremøter, cuper o.l. */
  dates?: TeamDate[];
}

export interface TeamPage {
  sections: TeamSection[];
  updatedAt: EpochMs;
  updatedBy: string;
}

export const TEAM_PAGE_MAX_SECTIONS = 30;

/* ---------- Dugnader ---------- */

/** sale = salgsdugnad, match = kampdugnad, other = annet (rydding, cup, loppemarked …) */
export type DugnadKind = 'sale' | 'match' | 'other';

/** En oppgave og hvor mange som trengs, f.eks. { label: 'Kiosk', count: 3 } */
export interface DugnadRole {
  label: string;
  count: number;
}

/**
 * En dugnad tildelt ett eller flere lag. Inneholder ingen personopplysninger:
 * påmeldingene ligger i dugnadSignups, og her står bare antallet.
 */
export interface Dugnad {
  kind: DugnadKind;
  title: string;
  /** YYYY-MM-DD (Oslo). For salgsdugnader: frist eller oppstart. */
  day: string;
  /** HH:MM, valgfritt */
  from?: string;
  to?: string;
  place?: string;
  note?: string;
  /** Lagene som har fått dugnaden */
  teamIds: string[];
  /** Antall personer hvert lag skal stille med (valgfritt per lag) */
  perTeam?: Record<string, number>;
  /** Oppgaver og antall totalt (valgfritt) */
  roles?: DugnadRole[];
  /** Kampen dugnaden gjelder, når den er laget fra en kamp i kalenderen */
  matchBookingId?: string;
  templateId?: string;
  /** Antall påmeldte per oppgave (oppgavens navn; '' når dugnaden ikke har oppgaver). Skrives bare av Cloud Functions. */
  taken?: Record<string, number>;
  /** Antall påmeldte per lag. Skrives bare av Cloud Functions. */
  takenByTeam?: Record<string, number>;
  createdBy: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

/**
 * Én forelders påmelding til en dugnadsoppgave: clubs/{clubId}/dugnadSignups/{id}.
 * Bare navn (og ev. telefon) – ikke barnets navn. Kan leses av lagleder for laget og
 * baneansvarlig, og slettes automatisk en stund etter dugnaden.
 */
export interface DugnadSignup {
  dugnadId: string;
  /** Dugnadens dato, for opprydding og sortering */
  day: string;
  teamId: string;
  /** Oppgavens navn, '' når dugnaden ikke har oppgaver */
  role: string;
  name: string;
  phone?: string;
  /** SHA-256 av avmeldingskoden som bare den påmeldte har */
  tokenHash: string;
  createdAt: EpochMs;
}

/** Påmeldinger slettes så mange dager etter dugnaden. */
export const DUGNAD_SIGNUP_KEEP_DAYS = 30;

/** Mal for kampdugnad. Knyttes gjerne til et lag (A-laget), så foreslås den for lagets kamper. */
export interface DugnadTemplate {
  id: string;
  name: string;
  /** Laget malen gjelder for, f.eks. herrenes A-lag. Tom = alle kamper. */
  teamId?: string;
  /** Oppmøte så mange minutter før avspark */
  arriveMinutes: number;
  /** Ferdig så mange minutter etter avspark */
  doneMinutes: number;
  roles: DugnadRole[];
}

export const DUGNAD_MAX_TEAMS = 100;
export const DUGNAD_MAX_TEMPLATES = 20;
