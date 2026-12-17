// Prøvetrening: nye barn som vil begynne, sender et enkelt skjema som går til lagleder for riktig årskull.
// Kontaktinfo til foresatte slettes automatisk etter TRIAL_KEEP_DAYS dager.
import type { EpochMs } from './model';

export const TRIAL_KEEP_DAYS = 90;
export const TRIAL_DAILY_LIMIT = 50;

export type TrialGender = 'gutt' | 'jente' | '';
export type TrialStatus = 'new' | 'contacted' | 'done';
export const TRIAL_STATUS_LABEL: Record<TrialStatus, string> = { new: 'Ny', contacted: 'Kontaktet', done: 'Ferdig' };

/** clubs/{clubId}/trialRequests/{id} */
export interface TrialRequest {
  childName: string;
  birthYear: number;
  gender: TrialGender;
  parentName: string;
  phone: string;
  email: string;
  message: string;
  /** Lagene som passer (årskull og eventuelt kjønn). Tom = ingen passet, og baneansvarlig får den. */
  teamIds: string[];
  /** Laglederne for lagene da forespørselen kom. De kan se og følge den opp. */
  leaderUids: string[];
  status: TrialStatus;
  /** YYYY-MM-DD: slettes etter denne dagen */
  deleteAfter: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface TrialInput {
  childName?: unknown;
  birthYear?: unknown;
  gender?: unknown;
  parentName?: unknown;
  phone?: unknown;
  email?: unknown;
  message?: unknown;
  consent?: unknown;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Rydder og sjekker skjemaet. Kaster ikke; returnerer feil på norsk. */
export function parseTrial(d: TrialInput, thisYear: number): { value?: Omit<TrialRequest, 'teamIds' | 'leaderUids' | 'status' | 'deleteAfter' | 'createdAt' | 'updatedAt'>; errors: string[] } {
  const errors: string[] = [];
  const childName = str(d.childName, 60);
  const parentName = str(d.parentName, 80);
  const phone = str(d.phone, 30);
  const email = str(d.email, 200).toLowerCase();
  const message = str(d.message, 1000);
  const birthYear = Number(d.birthYear);
  const gender: TrialGender = d.gender === 'gutt' || d.gender === 'jente' ? d.gender : '';
  if (!childName) errors.push('Skriv fornavnet til barnet.');
  if (!Number.isInteger(birthYear) || birthYear < thisYear - 25 || birthYear > thisYear - 3) errors.push('Velg fødselsåret til barnet.');
  if (!parentName) errors.push('Skriv navnet ditt.');
  if (!phone && !email) errors.push('Skriv telefonnummer eller e-post, så lagleder kan ta kontakt.');
  if (phone && !/^[+\d][\d\s-]{6,}$/.test(phone)) errors.push('Telefonnummeret ser ikke riktig ut.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('E-postadressen ser ikke riktig ut.');
  if (d.consent !== true) errors.push('Kryss av for at lagleder kan kontakte deg.');
  if (errors.length) return { errors };
  return { value: { childName, birthYear, gender, parentName, phone, email, message }, errors };
}

export interface TrialTeam {
  id: string;
  active: boolean;
  external?: boolean;
  birthYears?: number[];
  gender?: 'gutt' | 'jente' | '';
}

/** Lagene som passer for barnet: riktig årskull, og samme kjønn hvis laget er for gutter eller jenter. */
export function matchTrialTeams(teams: TrialTeam[], birthYear: number, gender: TrialGender): string[] {
  return teams
    .filter((t) => t.active && !t.external && (t.birthYears ?? []).includes(birthYear))
    .filter((t) => !t.gender || !gender || t.gender === gender)
    .map((t) => t.id);
}

/** «2014, 2015» → [2014, 2015]. Tomt og ugyldig fjernes. */
export function parseBirthYears(v: string): number[] {
  return [...new Set(v.split(/[,\s]+/).map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 1900 && n < 2200))].sort();
}
