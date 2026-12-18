// Bestillingssiden for salgsdugnader. Kjøpere bestiller uten å logge inn; salget telles på selgeren.
// Betaling og levering skjer utenfor Lagtid.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { db, paths, REGION, requireString, requireWritable } from './core';
import { sendMail } from './notify';
import { keepDays } from './shared/dugnad';
import { parseOrder, shopClosesDay, shopIsOpen } from './shared/dugnadShop';
import { addDays, osloDay } from './shared/time';
import type { Dugnad, DugnadOrder, DugnadSeller } from './shared/model';
import { track } from './appStats';

export const placeOrder = onCall({ region: REGION, maxInstances: 5 }, async (req) => {
  const d = (req.data ?? {}) as Record<string, unknown>;
  const clubId = requireString(d.clubId, 'klubb');
  const dugnadId = requireString(d.dugnadId, 'dugnad');
  const sellerId = typeof d.sellerId === 'string' && d.sellerId ? d.sellerId.slice(0, 60) : null;
  await requireWritable(clubId);

  const dugRef = db.doc(`clubs/${clubId}/dugnads/${dugnadId}`);
  const sellerRef = sellerId ? db.doc(`clubs/${clubId}/dugnadSellers/${sellerId}`) : null;
  const orderRef = db.collection(`clubs/${clubId}/dugnadOrders`).doc();
  const today = osloDay(Date.now());
  const club = (await paths.club(clubId).get()).data();

  const result = await db.runTransaction(async (tx) => {
    const [dug, seller] = await Promise.all([tx.get(dugRef), sellerRef ? tx.get(sellerRef) : Promise.resolve(null)]);
    if (!dug.exists) throw new HttpsError('not-found', 'Fant ikke salget. Sjekk lenken.');
    const g = dug.data() as Dugnad;
    if (!g.shop || !shopIsOpen(g, today)) throw new HttpsError('failed-precondition', 'Salget er avsluttet, og bestillingssiden er stengt.');
    let sellerName = '';
    let teamId = g.ownerTeamId ?? g.teamIds[0];
    if (seller) {
      const s = seller.data() as DugnadSeller | undefined;
      if (!s || s.dugnadId !== dugnadId || !g.teamIds.includes(s.teamId)) throw new HttpsError('not-found', 'Fant ikke selgeren. Sjekk lenken.');
      sellerName = s.name;
      teamId = s.teamId;
    } else if (g.teamIds.length > 1) {
      throw new HttpsError('failed-precondition', 'Bruk lenken du har fått fra selgeren.');
    }
    const parsed = parseOrder(d, g.shop);
    if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.error);
    const v = parsed.value;
    const now = Date.now();
    const order: DugnadOrder = {
      dugnadId, teamId, sellerId, sellerName, ...v, status: 'new',
      deleteAfter: addDays(shopClosesDay(g), keepDays(club)), createdAt: now, updatedAt: now,
    };
    tx.set(orderRef, order);
    const qty = v.lines.reduce((a, l) => a + l.qty, 0);
    const sold: Record<string, FieldValue> = {};
    for (const l of v.lines) sold[`sold.${l.productId}`] = FieldValue.increment(l.qty);
    tx.update(dugRef, { ...sold, soldTotal: FieldValue.increment(v.total) });
    if (sellerRef) tx.update(sellerRef, { sold: FieldValue.increment(qty), total: FieldValue.increment(v.total) });
    return { order, title: g.title, payment: g.shop.payment, delivery: g.shop.delivery ?? '' };
  });

  const { order } = result;
  if (order.buyerEmail) {
    const lines = order.lines.map((l) => `${l.qty} × ${l.name} à ${l.price} kr`).join('\n');
    await sendMail(order.buyerEmail, `Bestilling: ${result.title}`,
      `Takk for bestillingen${order.sellerName ? ` fra ${order.sellerName}` : ''}!\n\n${lines}\nSum: ${order.total} kr\n\n` +
      `Betaling: ${result.payment}\n${result.delivery ? `Levering: ${result.delivery}\n` : ''}\n` +
      `Bestillingen slettes etter salget. Spørsmål om bestillingen tar du med laget.\n`);
  }
  await track(clubId, 'bestilling');
  return {
    id: orderRef.id, total: order.total, lines: order.lines, sellerName: order.sellerName,
    payment: result.payment, delivery: result.delivery,
  };
});
