// Klubbens forslagskasse: medlemmer, foreldre og andre sender forslag til baneansvarlig.
// Ren logikk uten Firebase, så den kan testes.

import { addDays } from './time';

/** Hvor lenge et forslag beholdes før det slettes automatisk. */
export const CLUB_SUGGESTION_KEEP_DAYS = 365;
/** Høyst så mange forslag per klubb i døgnet, mot søppel. */
export const CLUB_SUGGESTION_DAILY_LIMIT = 50;

export type ClubSuggestionStatus = 'new' | 'read' | 'done';
export const CLUB_SUGGESTION_STATUS: Record<ClubSuggestionStatus, string> = {
  new: 'Ny',
  read: 'Lest',
  done: 'Fulgt opp',
};

/** clubs/{clubId}/suggestions/{id}. Uten navn og e-post er forslaget anonymt. */
export interface ClubSuggestion {
  message: string;
  name: string;
  email: string;
  status: ClubSuggestionStatus;
  deleteAfter: string;
  createdAt: number;
  updatedAt: number;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function parseClubSuggestion(body: unknown, today: string, now: number): { ok: true; value: ClubSuggestion } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const anonymous = b.anonymous === true;
  const message = text(b.message, 3000);
  const name = anonymous ? '' : text(b.name, 80);
  const email = anonymous ? '' : text(b.email, 200).toLowerCase();
  if (message.length < 5) return { ok: false, error: 'Skriv litt om forslaget ditt.' };
  if (email && !EMAIL.test(email)) return { ok: false, error: 'E-postadressen ser ikke riktig ut. La feltet stå tomt hvis du ikke trenger svar.' };
  return { ok: true, value: { message, name, email, status: 'new', deleteAfter: addDays(today, CLUB_SUGGESTION_KEEP_DAYS), createdAt: now, updatedAt: now } };
}
