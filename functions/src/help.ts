// AI-hjelp i appen og supportsaker. Hjelpen svarer bare ut fra brukerveiledningen
// (functions/guide/brukerveiledning.md) og får ingen data fra klubben.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { db, REGION, requireAuth, getMember } from './core';
import { sendMail } from './notify';
import { osloDay } from './shared/time';
import {
  chatWindow, cleanChat, nextUsage, parseSuggestion, parseTicket, HELP_QUESTION_MAX, SUGGESTION_AREAS,
  type HelpChat, type HelpMessage, type Suggestion, type SupportTicket,
} from './shared/platform';

const MODEL = 'claude-sonnet-5-5';

let guide: string | null = null;
function loadGuide(): string {
  if (guide === null) {
    try {
      guide = readFileSync(join(__dirname, '..', 'guide', 'brukerveiledning.md'), 'utf8');
    } catch (e) {
      logger.error('Fant ikke brukerveiledningen', e);
      guide = '';
    }
  }
  return guide;
}

const SYSTEM = `Du er hjelpen i Lagtid, en app for banebooking og dugnader i idrettslag.
Svar på norsk (bokmål), kort og konkret, med nummererte steg når brukeren spør hvordan noe gjøres.
Bruk navnene på menyer og knapper slik de står i brukerveiledningen, i «sjevroner».
Skriv ren tekst: ingen markdown, overskrifter eller fet skrift. Nummererte lister skrives som «1. …» på hver sin linje.
Svar bare ut fra brukerveiledningen under. Står ikke svaret der, si det ærlig og foreslå at brukeren trykker «Send til support».
Du har ikke tilgang til klubbens data (bookinger, lag, personer) og kan ikke gjøre endringer for brukeren. Ikke lat som du kan.
Spør brukeren aldri om personopplysninger. Ber brukeren om noe utenfor bruken av Lagtid, si vennlig at du bare kan hjelpe med Lagtid.`;

const ROLE_TEXT = { admin: 'baneansvarlig (admin) i klubben', leader: 'lagleder i klubben' } as const;

export const askHelp = onCall({ region: REGION, timeoutSeconds: 90, maxInstances: 5 }, async (req) => {
  const me = requireAuth(req);
  const question = typeof req.data?.question === 'string' ? req.data.question.trim().slice(0, HELP_QUESTION_MAX) : '';
  if (question.length < 2) throw new HttpsError('invalid-argument', 'Skriv et spørsmål.');
  const clubId = typeof req.data?.clubId === 'string' && /^[a-z0-9-]{2,30}$/.test(req.data.clubId) ? req.data.clubId : null;
  const chatId = typeof req.data?.chatId === 'string' ? req.data.chatId : null;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new HttpsError('failed-precondition', 'AI-hjelpen er ikke satt opp ennå. Bruk «Send til support».');

  // Grense per bruker og døgn, så kostnaden holder seg nede.
  const usageRef = db.doc(`helpUsage/${me.uid}`);
  await db.runTransaction(async (tx) => {
    const next = nextUsage((await tx.get(usageRef)).data(), osloDay(Date.now()));
    if (!next) throw new HttpsError('resource-exhausted', 'Du har stilt mange spørsmål i dag. Prøv igjen i morgen, eller trykk «Send til support».');
    tx.set(usageRef, next);
  });

  const chatRef = chatId ? db.doc(`helpChats/${chatId}`) : db.collection('helpChats').doc();
  let history: HelpMessage[] = [];
  if (chatId) {
    const snap = await chatRef.get();
    if (snap.exists && snap.get('uid') === me.uid) history = cleanChat(snap.get('messages'));
  }
  const role = clubId ? (await getMember(clubId, me.uid))?.role ?? null : null;
  const who = role ? `Brukeren er ${ROLE_TEXT[role]}.` : 'Brukeren er innlogget, men ikke lagleder eller baneansvarlig i klubben de ser på.';

  const client = new Anthropic({ apiKey });
  let answer: string;
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system: [
        { type: 'text', text: `${SYSTEM}\n\n<brukerveiledning>\n${loadGuide()}\n</brukerveiledning>`, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: who },
      ],
      messages: chatWindow(history, question),
    });
    if (msg.stop_reason === 'refusal') answer = 'Det kan jeg dessverre ikke hjelpe med. Trykk «Send til support» hvis du trenger hjelp med Lagtid.';
    else answer = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim() || 'Jeg fant ikke noe svar. Prøv å spørre på en annen måte, eller trykk «Send til support».';
  } catch (e) {
    logger.warn('AI-hjelp feilet', e);
    if (e instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'Hjelpen er opptatt akkurat nå. Prøv igjen om et minutt.');
    throw new HttpsError('unavailable', 'Fikk ikke kontakt med AI-hjelpen. Prøv igjen senere, eller trykk «Send til support».');
  }

  const now = Date.now();
  const messages = [...history, { role: 'user' as const, content: question }, { role: 'assistant' as const, content: answer }].slice(-40);
  const chat: HelpChat = { uid: me.uid, clubId, role, messages, createdAt: now, updatedAt: now };
  if (history.length) await chatRef.update({ messages, clubId, role, updatedAt: now });
  else await chatRef.set(chat);
  return { chatId: chatRef.id, answer };
});

/** Ny supportsak fra appen. Innlogget bruker sender med sin egen e-postadresse. */
export const createSupportTicket = onCall({ region: REGION, maxInstances: 3 }, async (req) => {
  const verified = req.auth?.token.email_verified === true;
  const authEmail = verified ? ((req.auth?.token.email as string | undefined) ?? null) : null;
  const parsed = parseTicket(req.data, authEmail);
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.error);
  const v = parsed.value;
  const now = Date.now();
  const name = v.name || ((req.auth?.token.name as string | undefined) ?? '');
  const ticket: SupportTicket = {
    uid: req.auth?.uid ?? null, email: v.email, name, clubId: v.clubId, message: v.message,
    status: 'new', createdAt: now, updatedAt: now, ...(v.chat.length ? { chat: v.chat } : {}),
  };
  const ref = await db.collection('supportTickets').add(ticket);
  const to = process.env.CONTACT_EMAIL;
  if (to) {
    await sendMail(to, `Lagtid support: ${name || v.email}${v.clubId ? ` (${v.clubId})` : ''}`,
      `Ny supportsak\n\nFra: ${name || '–'} <${v.email}>\nKlubb: ${v.clubId ?? '–'}\n\n${v.message}\n`, v.email);
  }
  return { id: ref.id };
});

/**
 * Forslagskassen: forslag til forbedringer av Lagtid. Kan sendes anonymt.
 * Forslagene leses på driftssiden (fanen «Forslag»).
 */
export const submitSuggestion = onCall({ region: REGION, maxInstances: 3 }, async (req) => {
  const b = (req.data && typeof req.data === 'object' ? req.data : {}) as Record<string, unknown>;
  // Felle for roboter: feltet er skjult for mennesker.
  if (typeof b.website === 'string' && b.website) return { id: null };
  const verified = req.auth?.token.email_verified === true;
  const authEmail = verified ? ((req.auth?.token.email as string | undefined) ?? null) : null;
  const parsed = parseSuggestion(b, authEmail);
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.error);
  const v = parsed.value;
  const now = Date.now();
  // Uten innlogging: et lite døgntak, så skjemaet ikke kan brukes til å fylle databasen.
  if (!req.auth) {
    const ref = db.doc('meta/suggestionUsage');
    await db.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data() as { day?: string; count?: number } | undefined;
      const next = nextUsage(cur, osloDay(now), 100);
      if (!next) throw new HttpsError('resource-exhausted', 'Forslagskassen tar ikke imot flere anonyme forslag i dag. Prøv igjen i morgen.');
      tx.set(ref, next);
    });
  }
  const name = v.email ? (v.name || ((req.auth?.token.name as string | undefined) ?? '')) : '';
  const doc: Suggestion = {
    uid: v.email ? (req.auth?.uid ?? null) : null, email: v.email, name, clubId: v.clubId, area: v.area, message: v.message,
    status: 'new', createdAt: now, updatedAt: now,
  };
  const ref = await db.collection('suggestions').add(doc);
  const to = process.env.CONTACT_EMAIL;
  if (to) {
    await sendMail(to, `Lagtid forslag: ${SUGGESTION_AREAS[v.area]}${v.clubId ? ` (${v.clubId})` : ''}`,
      `Nytt forslag i forslagskassen\n\nOmråde: ${SUGGESTION_AREAS[v.area]}\nFra: ${v.email ? `${name || '–'} <${v.email}>` : 'anonym'}\nKlubb: ${v.clubId ?? '–'}\n\n${v.message}\n`,
      v.email || undefined);
  }
  return { id: ref.id };
});
