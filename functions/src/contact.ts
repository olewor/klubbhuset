// Kontaktskjemaet på produktsiden. Henvendelsen lagres i «contactMessages» (bare lesbar
// i Firebase-konsollen) og sendes på e-post til CONTACT_EMAIL når e-post er satt opp.

import { onRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { db, REGION } from './core';
import { sendMail } from './notify';
import { parseContact } from './shared/contact';

export const contact = onRequest({ region: REGION, maxInstances: 2 }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Bare POST er tillatt.' });
    return;
  }
  const parsed = parseContact(req.body);
  if (parsed.ok === 'spam') {
    res.json({ ok: true });
    return;
  }
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const m = parsed.value;
  const to = process.env.CONTACT_EMAIL;
  const body = `Ny henvendelse fra lagtid.no\n\nNavn: ${m.name}\nE-post: ${m.email}\nKlubb: ${m.club || '–'}\n\n${m.message}\n`;
  const sent = to ? await sendMail(to, `Lagtid: henvendelse fra ${m.name}`, body, m.email) : false;
  try {
    await db.collection('contactMessages').add({ ...m, createdAt: Date.now(), emailed: sent });
  } catch (e) {
    logger.error('Kunne ikke lagre henvendelse', e);
    if (!sent) {
      res.status(500).json({ error: 'Meldingen kom ikke fram. Prøv igjen om litt.' });
      return;
    }
  }
  res.json({ ok: true });
});
