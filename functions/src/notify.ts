// Varsler: lagres i appen, sendes som push (FCM) og eventuelt som e-post.
// E-post sendes bare hvis RESEND_API_KEY er satt (se DRIFT.md).

import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { db, paths } from './core';
import { parseAdminList } from './shared/platform';

export interface NotifyInput {
  clubId: string;
  title: string;
  body: string;
  bookingId?: string;
  /** Lenke i appen, f.eks. /c/hbk/mine */
  link?: string;
  /** Send også e-post (for viktige ting som konflikter og stengte baner) */
  email?: boolean;
}

export async function notify(uids: string[], n: NotifyInput): Promise<void> {
  const unique = Array.from(new Set(uids.filter(Boolean)));
  if (unique.length === 0) return;
  const now = Date.now();

  const batch = db.batch();
  for (const uid of unique) {
    batch.set(db.collection(`users/${uid}/notifications`).doc(), {
      title: n.title,
      body: n.body,
      clubId: n.clubId,
      bookingId: n.bookingId ?? null,
      link: n.link ?? null,
      createdAt: now,
      read: false,
    });
  }
  await batch.commit();

  await Promise.all([sendPush(unique, n), n.email ? sendEmail(unique, n) : Promise.resolve()]);
}

/**
 * Varsel i appen og push til driftsansvarlige for Lagtid (PLATFORM_ADMINS), f.eks. når en ny klubb registrerer seg.
 * Bare de som har logget inn minst én gang og slått på push, får push.
 */
export async function notifyPlatformAdmins(n: NotifyInput): Promise<void> {
  const uids: string[] = [];
  for (const email of parseAdminList(process.env.PLATFORM_ADMINS)) {
    try {
      uids.push((await getAuth().getUserByEmail(email)).uid);
    } catch { /* har ikke logget inn ennå */ }
  }
  try {
    await notify(uids, { ...n, email: false });
  } catch (e) {
    logger.warn('Varsel til driftsansvarlige feilet', e);
  }
}

async function sendPush(uids: string[], n: NotifyInput) {
  const tokens: { uid: string; token: string }[] = [];
  for (const uid of uids) {
    const snap = await db.collection(`users/${uid}/tokens`).get();
    snap.forEach((d) => tokens.push({ uid, token: d.id }));
  }
  if (tokens.length === 0) return;
  try {
    const res = await getMessaging().sendEachForMulticast({
      tokens: tokens.map((t) => t.token),
      notification: { title: n.title, body: n.body },
      // FCM krever full https-adresse i lenken. Uten APP_URL åpner klikk bare appen.
      ...(process.env.APP_URL ? { webpush: { fcmOptions: { link: `${process.env.APP_URL}${n.link ?? `/c/${n.clubId}`}` } } } : {}),
      data: { clubId: n.clubId, bookingId: n.bookingId ?? '', link: n.link ?? '' },
    });
    // Fjern ugyldige tokens så listen holder seg ren.
    const dead: Promise<unknown>[] = [];
    res.responses.forEach((r, i) => {
      const code = r.error?.code ?? '';
      if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
        dead.push(db.doc(`users/${tokens[i].uid}/tokens/${tokens[i].token}`).delete());
      }
    });
    await Promise.all(dead);
  } catch (e) {
    logger.warn('Push feilet', e);
  }
}

/**
 * E-post til en adresse utenfor appen (f.eks. svar til en som vil leie).
 * Gir false når e-post ikke er satt opp eller sendingen feilet.
 */
export async function sendMail(to: string, subject: string, text: string, replyTo?: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) logger.warn('E-post feilet', res.status, await res.text());
    return res.ok;
  } catch (e) {
    logger.warn('E-post feilet', e);
    return false;
  }
}

async function sendEmail(uids: string[], n: NotifyInput) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return;
  const appUrl = process.env.APP_URL ?? '';
  const club = (await paths.club(n.clubId).get()).data();
  for (const uid of uids) {
    const user = (await paths.user(uid).get()).data();
    if (!user?.email || user.emailNotifications === false) continue;
    const link = appUrl && n.link ? `${appUrl}${n.link}` : appUrl;
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [user.email],
          subject: `${club?.shortName ?? club?.name ?? 'Lagtid'}: ${n.title}`,
          text: `${n.body}\n\n${link ? `Åpne: ${link}\n\n` : ''}Du får denne e-posten fordi du er lagleder eller baneansvarlig. Du kan skru av e-post i appen under «Mine».`,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) logger.warn('E-post feilet', res.status, await res.text());
    } catch (e) {
      logger.warn('E-post feilet', e);
    }
  }
}
