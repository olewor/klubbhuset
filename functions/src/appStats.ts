// Teller bruk av funksjoner per klubb og dag (se shared/usage.ts). Feil her skal aldri stoppe funksjonen.
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { db } from './core';
import { usageDocId, type UsageKey } from './shared/appStats';
import { osloDay } from './shared/time';

export async function track(clubId: string | null | undefined, key: UsageKey, n = 1): Promise<void> {
  if (!clubId) return;
  try {
    const day = osloDay(Date.now());
    await db.doc(`usageStats/${usageDocId(clubId, day)}`).set({
      clubId, month: day.slice(0, 7), updatedAt: Date.now(),
      total: { [key]: FieldValue.increment(n) },
      days: { [day.slice(8, 10)]: { [key]: FieldValue.increment(n) } },
    }, { merge: true });
  } catch (e) {
    logger.warn('Bruksstatistikk feilet', e);
  }
}
