// Delte typer for Lagtid. Brukes av både Cloud Functions og webappen.
// Ingen Firebase-importer her: filen må kunne kjøres i nettleser og i Node.

/** Alle tider lagres som epoch-millisekunder (UTC). Visning skjer i Europe/Oslo. */
export type EpochMs = number;

export type Role = 'admin' | 'leader';

export type BookingMode = 'direct' | 'approval';

export interface Club {
  name: string;
  /** Prøvetrening: offentlig skjema på /c/{klubb}/provetrening. Av som standard. */
  trial?: { enabled: boolean; info?: string };
  /** Klubbens forslagskasse: offentlig skjema på /c/{klubb}/forslag. Av som standard. */
  suggestionBox?: { enabled: boolean; info?: string };
  /** Roller rundt lagene, f.eks. Trener, Lagleder, Dugnadsansvarlig. Tom = standardlisten i shared/teamRoles.ts. */
  teamRoles?: string[];
  /** Samkjøring til bortekamper på lagsidene. Mangler = på. */
  carpool?: { enabled: boolean };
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
  /**
   * Hvor mange dager påmeldinger og oppmøte på dugnad lagres etter dugnaden, f.eks. 365 for å
   * kunne rapportere oppmøte for hele året. Standard: DUGNAD_SIGNUP_KEEP_DAYS.
   */
  dugnadKeepDays?: number;
  rental?: ClubRental;
  /** Oppsett for rapporten over banebruk per lag (Admin → Banebruk) */
  usageReport?: UsageReportSettings;
  /** Det lagleder krysser av for per spiller, f.eks. «Depositum drakt betalt» og «Drakt levert». */
  rosterChecks?: RosterCheck[];
  /** Satser for dommerhonorar, f.eks. «5er-kamp» 200 kr. */
  refereeFees?: RefereeFee[];
  /**
   * Sperre for lagledere mens klubben fordeler treningstider: i perioden kan bare
   * baneansvarlig booke. `to` mangler = ingen sluttdato.
   */
  bookingLock?: BookingLock | null;
  /** Oppsagt og perioden er ute: alle kan se, ingen kan endre. Settes av funksjon fra billing/{clubId}. */
  readOnly?: boolean;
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
  /** Tekster som kan stå i «sted» i kampoppsettet fra fotball.no, f.eks. ["Eksempel stadion", "Kunstgress 1"] */
  matchNames: string[];
  active: boolean;
  /** Favoritt: de mest brukte banene. Vises i kalenderen og på infoskjermen som standard. */
  favorite?: boolean;
  /** Gruppe, f.eks. «Kunstgress», «Gress» eller «Hall». Tom = ingen gruppe. */
  group?: string;
  /** Eksterne lag (Team.external) kan søke om tid her. */
  externalBooking?: boolean;
  /** Utleie til hvem som helst (f.eks. klubbhus og møterom). Tom = kan ikke leies. */
  rental?: FieldRental;
  /**
   * Utstyr eller ressurs (minibuss, ballmaskin, telt, kioskvogn, videokamera) som bookes som en bane.
   * Vises ikke på infoskjermen og er ikke med i treningsønsker og belegg.
   */
  resource?: boolean;
}

/**
 * Utleie av en bane eller et rom til hvem som helst (utleiesiden). Prisene er i hele kroner.
 * Har lokalet prispakker (options), velger leietaker én av dem; ellers brukes time- og dagspris.
 */
export interface FieldRental {
  enabled: boolean;
  pricePerHour?: number;
  /** Maks pris for en hel dag (taket når man leier mange timer) */
  pricePerDay?: number;
  /** Prispakker, f.eks. «Hel helg» eller «Ukedag per time». */
  options?: RentalOption[];
  /** F.eks. «Inkl. kjøkken. Rabatt for medlemmer.» */
  priceNote?: string;
  /** Hvor mange personer rommet tar */
  capacity?: number;
}

/** En prispakke for utleie. Tomme felt betyr «ingen begrensning». */
export interface RentalOption {
  id: string;
  label: string;
  /** Pris i kroner: fast pris, eller per time når perHour er satt */
  amount: number;
  perHour?: boolean;
  /** Minstepris ved timepris */
  minAmount?: number;
  /** Ukedager leien kan starte på: 0 = mandag … 6 = søndag */
  weekdays?: number[];
  /** Faste tider, HH:MM. to = '24:00' for midnatt. */
  from?: string;
  to?: string;
  /** Antall dager leien går over (1 = samme dag, 3 = f.eks. fredag–søndag). Standard 1. */
  days?: number;
  /** Kan tidligst bestilles så mange dager før */
  maxDaysAhead?: number;
}

/** Klubbens vilkår for utleie: Club.rental. */
export interface ClubRental {
  /** Leievilkår som må godtas før man sender forespørsel */
  terms: string;
  /** Lenke til kontrakt eller fullstendige vilkår (PDF e.l.) */
  contractUrl?: string;
  /** Kort tekst øverst på utleiesiden */
  intro?: string;
  /** Hvordan og når leien betales, f.eks. «Betaling på forhånd med Vipps». Sendes med bekreftelsen. */
  paymentInfo?: string;
  /** Rabatt i prosent for medlemmer av klubben (0 = ingen) */
  memberDiscount?: number;
  /** Endres når vilkårene endres, så det står hvilke vilkår leietaker godtok */
  updatedAt?: EpochMs;
}

export type RentalStatus = 'new' | 'approved' | 'declined' | 'cancelled';

/**
 * Forespørsel om leie: clubs/{clubId}/rentalRequests/{id}. Sendes uten innlogging.
 * Inneholder kontaktinfo, så bare baneansvarlig kan lese den. Slettes etter lagringstiden.
 */
export interface RentalRequest {
  fieldId: string;
  start: EpochMs;
  end: EpochMs;
  day: string;
  name: string;
  email: string;
  phone?: string;
  /** Lag, firma eller forening som leier (valgfritt) */
  organization?: string;
  /** Hva lokalet skal brukes til */
  purpose: string;
  /** Prisoverslag i kroner, regnet ut når forespørselen ble sendt (med medlemsrabatt) */
  price: number | null;
  /** Prispakken som ble valgt (navnet, slik det sto da) */
  option?: string;
  /** Leietaker oppga at de er medlem i klubben */
  member?: boolean;
  /** Club.rental.updatedAt for vilkårene som ble godtatt */
  termsVersion: EpochMs | null;
  status: RentalStatus;
  /** Svar fra klubben, sendes til leietaker */
  reply?: string;
  /** Bookingene som ble laget ved godkjenning (én per dag) */
  bookingIds?: string[];
  handledBy?: string;
  /** YYYY-MM-DD: slettes etter denne datoen */
  deleteAfter: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

/** Forespørsler om leie slettes så mange dager etter leiedatoen. */
export const RENTAL_KEEP_DAYS = 90;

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
  /**
   * Lag fra en annen klubb som leier tid. Bookingene deres må alltid godkjennes, og de kan bare
   * søke om baner med Field.externalBooking.
   */
  external?: boolean;
  /** Klubben et eksternt lag hører til, f.eks. «Nabo IL» */
  org?: string;
  /** Årskull laget tar imot, f.eks. [2016]. Brukes til å sende forespørsler om prøvetrening til riktig lag. */
  birthYears?: number[];
  /** «gutt» eller «jente» hvis laget bare er for det ene. Tom = alle. */
  gender?: 'gutt' | 'jente' | '';
}

export interface Member {
  role: Role;
  teamIds: string[];
  name: string;
  email: string;
  createdAt: EpochMs;
  /** Roller på lagene, f.eks. ["Trener"]. Bare til visning; tilgangen styres av role og teamIds. */
  titles?: string[];
}

/** Speiling av Member uten e-post, så alle i klubben kan se hvem som er trener og leder på lagene. Skrives av Cloud Functions. */
export interface Staff {
  name: string;
  teamIds: string[];
  titles: string[];
  role: Role;
}

export interface Invite {
  email: string;
  role: Role;
  teamIds: string[];
  name?: string;
  titles?: string[];
  createdAt: EpochMs;
  createdBy: string;
  /** Når invitasjonen sist ble sendt på e-post */
  sentAt?: EpochMs;
}

export type BookingStatus = 'confirmed' | 'pending' | 'conflict' | 'cancelled' | 'rejected';
export type BookingKind = 'training' | 'match' | 'event';
export type BookingSource = 'manual' | 'fiks';

export interface Booking {
  fieldId: string;
  parts: number[];
  teamId: string | null;
  /** Visningsnavn, f.eks. «G14» eller «G16 – Nabo IL» */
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
  /**
   * Opprinnelig dato i serien når én gang er flyttet (Endre tid). Brukes så importen av
   * treningstider ikke lager den på nytt.
   */
  seriesDay?: string;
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
  /** Laget som har laget dugnaden selv. Mangler når klubben har gitt den. Da gjelder den bare dette laget. */
  ownerTeamId?: string;
  /** Bestillingsside for salgsdugnad (produkter, betaling, levering) */
  shop?: DugnadShop;
  /** Solgt antall per produkt og sum i kroner. Skrives bare av Cloud Functions. */
  sold?: Record<string, number>;
  soldTotal?: number;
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
  /** Bare navnet, slik den påmeldte selv skrev det */
  name: string;
  /** SHA-256 av avmeldingskoden som bare den påmeldte har. Tom når lagleder la inn personen. */
  tokenHash: string;
  /** Satt av lagleder etter dugnaden: møtte (true) eller møtte ikke (false) */
  attended?: boolean;
  /** YYYY-MM-DD: påmeldingen slettes etter denne datoen (dugnadens dato + klubbens lagringstid) */
  deleteAfter: string;
  createdAt: EpochMs;
}

/** Standard for hvor lenge påmeldinger og oppmøte lagres etter dugnaden (Club.dugnadKeepDays). */
export const DUGNAD_SIGNUP_KEEP_DAYS = 30;
export const DUGNAD_KEEP_DAYS_MAX = 400;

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

/** Rapport over banebruk: hvilke baner og perioder som telles, f.eks. for fakturering av eksterne lag. */
export interface UsageReportSettings {
  fieldIds: string[];
  periods: { label: string; from: string; to: string }[];
}

/** Noe lagleder krysser av for per spiller (Club.rosterChecks). */
export interface RosterCheck {
  id: string;
  label: string;
}

/**
 * En spiller på et lag: clubs/{clubId}/players/{id}. Bare navn og fødselsår (ikke kontaktinfo),
 * og bare baneansvarlig og laglederne for laget kan lese dem.
 */
export interface Player {
  teamId: string;
  name: string;
  birthYear?: number;
  /** RosterCheck.id → avkrysset */
  checks?: Record<string, boolean>;
  /**
   * Endring lagleder ber om: «add» = ny spiller som skal legges inn i FIKS,
   * «remove» = skal fjernes. Baneansvarlig bekrefter (fjerner merket eller sletter spilleren).
   */
  request?: 'add' | 'remove';
  requestNote?: string;
  /** Posisjon, f.eks. «Keeper» eller «Midtbane». Fritekst. */
  position?: string;
  /**
   * Ute av spill for en periode (skade, sykdom eller annet). Årsaken lagres ikke:
   * helseopplysninger om barn er særlige kategorier i GDPR.
   */
  out?: boolean;
  /** YYYY-MM-DD: forventet tilbake. Valgfritt. */
  outUntil?: string;
  updatedAt: EpochMs;
  updatedBy?: string;
}

export interface RefereeFee {
  id: string;
  label: string;
  amount: number;
}

/** En dommer: clubs/{clubId}/referees/{id}. Bare baneansvarlig kan lese (kontonummer). */
export interface Referee {
  name: string;
  accountNo: string;
  email?: string;
  active: boolean;
}

/**
 * Navnene på dommerne, så lagledere kan velge: clubs/{clubId}/internal/referees.
 * Skrives av baneansvarlig sammen med dommerlisten, og kan leses av alle i klubben.
 */
export interface RefereeNameList {
  list: { id: string; name: string }[];
}

export type PayoutStatus = 'new' | 'approved' | 'paid' | 'rejected';

/**
 * Dommer på en kamp, til utbetaling: clubs/{clubId}/refereePayouts/{id}. Lagleder registrerer,
 * baneansvarlig godkjenner og betaler. Kontonummer lagres bare for dommere utenfor listen.
 */
export interface RefereePayout {
  teamId: string;
  bookingId?: string;
  /** Kampen, f.eks. «Eksempel G12 – Nabo IL G12» */
  match: string;
  day: string;
  refereeId?: string;
  name: string;
  /** Bare for dommere som ikke står i listen (registrert av lagleder) */
  accountNo?: string;
  feeLabel: string;
  amount: number;
  note?: string;
  status: PayoutStatus;
  createdBy: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
  paidAt?: EpochMs;
}

export interface BookingLock {
  /** Første dag som er sperret (YYYY-MM-DD) */
  from: string;
  /** Siste dag som er sperret (YYYY-MM-DD), valgfri */
  to?: string;
  /** Kort forklaring til lagledere, f.eks. «Sesongen fordeles. Send ønsker innen 15. januar.» */
  note?: string;
}

/** Hvor stor del av banen et ønske gjelder: 1 = hel, 2 = halv, 4 = kvart. */
export type WishShare = 1 | 2 | 4;

/** Én økt i et ønske: fast ukedag og tid. */
export interface WishSlot {
  /** 0 = mandag … 6 = søndag */
  weekday: number;
  start: string;
  end: string;
  fieldId: string;
  share: WishShare;
}

/** Én økt i klubbens fordeling, med konkrete banedeler. */
export interface PlanSlot {
  weekday: number;
  start: string;
  end: string;
  fieldId: string;
  parts: number[];
  /** Hvilken prioritet hos laget økta kom fra (1, 2, 3), om noen */
  priority?: number;
}

export type TrainingRoundStatus = 'open' | 'closed' | 'done';

/** Runde der lagene sender ønsker om faste treningstider for en periode. */
export interface TrainingRound {
  title: string;
  /** Perioden treningstidene gjelder (YYYY-MM-DD) */
  from: string;
  to: string;
  /** Frist for lagene (YYYY-MM-DD) */
  deadline: string;
  intro?: string;
  teamIds: string[];
  fieldIds: string[];
  /** Hvor mange prioriteringer lagene kan oppgi (1–3) */
  priorities: number;
  /** Største antall økter per uke et lag kan be om */
  maxSessions: number;
  status: TrainingRoundStatus;
  /** Klubbens fordeling per lag */
  plan?: Record<string, PlanSlot[]>;
  /** Forklaring fra forslaget (automatisk eller fra Claude) */
  planNote?: string;
  sentAt?: number;
  createdAt: number;
  updatedAt: number;
}

/** Ønsket fra ett lag i en runde. Dokument-id: `${roundId}_${teamId}`. */
export interface TrainingWish {
  roundId: string;
  teamId: string;
  /** Økter per uke */
  sessions: number;
  /** options[0] = 1. prioritet osv. Hver har `sessions` økter. */
  options: { slots: WishSlot[] }[];
  note?: string;
  updatedAt: number;
  updatedBy?: string;
}

/** Et produkt i en salgsdugnad, f.eks. «Tennbriketter, 10 pk» til 150 kr (inkl. mva). */
export interface DugnadProduct {
  id: string;
  name: string;
  price: number;
}

/** Bestillingsside for en salgsdugnad. Betaling og levering skjer utenfor Lagtid. */
export interface DugnadShop {
  products: DugnadProduct[];
  /** Hvordan kjøper betaler, f.eks. «Vipps til laget, merk med navnet på selgeren» */
  payment: string;
  /** Når og hvordan varene leveres */
  delivery?: string;
  /** YYYY-MM-DD: siste dag for bestilling. Mangler = dugnadens dato. */
  closesDay?: string;
  /** Bestillingssiden er åpen */
  open: boolean;
}

/**
 * En selger i en salgsdugnad: clubs/{clubId}/dugnadSellers/{id}. Dokument-ID-en er en del av
 * selgerens lenke. Bare fornavn (eller det laget velger) lagres, aldri etternavn eller kontaktinfo.
 */
export interface DugnadSeller {
  dugnadId: string;
  teamId: string;
  name: string;
  /** Solgt antall og sum i kroner. Skrives bare av Cloud Functions. */
  sold?: number;
  total?: number;
  createdAt: EpochMs;
}

export type OrderStatus = 'new' | 'paid' | 'delivered';

/** En bestilling fra bestillingssiden: clubs/{clubId}/dugnadOrders/{id}. Slettes etter dugnaden. */
export interface DugnadOrder {
  dugnadId: string;
  teamId: string;
  sellerId: string | null;
  sellerName: string;
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string;
  comment: string;
  lines: { productId: string; name: string; price: number; qty: number }[];
  total: number;
  status: OrderStatus;
  /** YYYY-MM-DD: slettes etter denne datoen */
  deleteAfter: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}
