import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import { db } from './firebase';
import type { AppNotification, Booking, Closure, Dugnad, TeamPage } from '@shared/model';
import { dayStart, addDays, osloDay } from '@shared/time';
import type { WithId } from './club';

/** Alle bookinger på en dag (sanntid). */
export function useDayBookings(clubId: string, day: string) {
  const [items, setItems] = useState<WithId<Booking>[] | null>(null);
  useEffect(() => {
    setItems(null);
    const q = query(collection(db, 'clubs', clubId, 'bookings'), where('day', '==', day));
    return onSnapshot(q, (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Booking }))), () => setItems([]));
  }, [clubId, day]);
  return items;
}

/** Sperringer som berører en dag. */
export function useDayClosures(clubId: string, day: string) {
  const [items, setItems] = useState<WithId<Closure>[]>([]);
  useEffect(() => {
    const start = dayStart(day);
    const end = dayStart(addDays(day, 1));
    const q = query(collection(db, 'clubs', clubId, 'closures'), where('end', '>', start));
    return onSnapshot(q, (s) =>
      setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Closure })).filter((c) => c.data.start < end)),
    () => setItems([]));
  }, [clubId, day]);
  return items;
}

/** Kommende bookinger for et sett lag. */
export function useTeamBookings(clubId: string, teamIds: string[], fromMs: number) {
  const [items, setItems] = useState<WithId<Booking>[] | null>(null);
  const key = teamIds.join(',');
  useEffect(() => {
    if (teamIds.length === 0) { setItems([]); return; }
    const chunks: string[][] = [];
    for (let i = 0; i < teamIds.length; i += 10) chunks.push(teamIds.slice(i, i + 10));
    const results = new Map<number, WithId<Booking>[]>();
    const unsubs = chunks.map((chunk, i) =>
      onSnapshot(
        query(collection(db, 'clubs', clubId, 'bookings'), where('teamId', 'in', chunk), where('start', '>=', fromMs), orderBy('start'), limit(200)),
        (s) => {
          results.set(i, s.docs.map((d) => ({ id: d.id, data: d.data() as Booking })));
          setItems(Array.from(results.values()).flat().sort((a, b) => a.data.start - b.data.start));
        },
        () => setItems([]),
      ));
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubId, key, fromMs]);
  return items;
}

/** Bookinger med en gitt status (for admin). */
export function useBookingsByStatus(clubId: string, status: Booking['status'], fromMs: number, enabled: boolean) {
  const [items, setItems] = useState<WithId<Booking>[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const q = query(collection(db, 'clubs', clubId, 'bookings'), where('status', '==', status), where('start', '>=', fromMs), orderBy('start'), limit(200));
    return onSnapshot(q, (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Booking }))), () => setItems([]));
  }, [clubId, status, fromMs, enabled]);
  return items;
}

export function useNotifications(uid: string | undefined) {
  const [items, setItems] = useState<WithId<AppNotification>[]>([]);
  useEffect(() => {
    if (!uid) { setItems([]); return; }
    const q = query(collection(db, 'users', uid, 'notifications'), orderBy('createdAt', 'desc'), limit(40));
    return onSnapshot(q, (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as AppNotification }))), () => setItems([]));
  }, [uid]);
  return items;
}

/** Nåtid avrundet til starten av dagen, så spørringer ikke endres hvert sekund. */
export function useTodayStart() {
  const [t] = useState(() => dayStart(osloDay(Date.now())));
  return t;
}

/**
 * Lagsiden: offentlig del, og intern del for innloggede i klubben.
 * undefined = laster, null = ingen side ennå.
 */
export function useTeamPage(clubId: string, teamId: string, withInternal: boolean) {
  const [pub, setPub] = useState<TeamPage | null | undefined>(undefined);
  const [internal, setInternal] = useState<TeamPage | null | undefined>(undefined);
  useEffect(() => {
    setPub(undefined);
    return onSnapshot(doc(db, 'clubs', clubId, 'teamPages', teamId),
      (s) => setPub(s.exists() ? (s.data() as TeamPage) : null), () => setPub(null));
  }, [clubId, teamId]);
  useEffect(() => {
    if (!withInternal) { setInternal(null); return; }
    setInternal(undefined);
    return onSnapshot(doc(db, 'clubs', clubId, 'teamPagesInternal', teamId),
      (s) => setInternal(s.exists() ? (s.data() as TeamPage) : null), () => setInternal(null));
  }, [clubId, teamId, withInternal]);
  return { pub, internal, loading: pub === undefined || internal === undefined };
}

/**
 * Bookinger i et datoområde (uke eller måned). Henter så smalt som mulig for å holde lesingene nede:
 * ett lag, eller et sett baner (maks 30), ellers alt i perioden.
 */
export function useRangeBookings(clubId: string, from: string, to: string, filter: { teamId?: string; fieldIds?: string[] }, enabled = true) {
  const [items, setItems] = useState<WithId<Booking>[] | null>(null);
  const fieldKey = filter.fieldIds?.join(',') ?? '';
  useEffect(() => {
    if (!enabled) return;
    setItems(null);
    const col = collection(db, 'clubs', clubId, 'bookings');
    const start = dayStart(from);
    const end = dayStart(addDays(to, 1));
    const ids = filter.fieldIds;
    const q = filter.teamId
      ? query(col, where('teamId', '==', filter.teamId), where('start', '>=', start), where('start', '<', end))
      : ids && ids.length > 0 && ids.length <= 30
        ? query(col, where('fieldId', 'in', ids), where('start', '>=', start), where('start', '<', end))
        : query(col, where('day', '>=', from), where('day', '<=', to));
    // Et sent svar fra en tidligere periode skal aldri overskrive den som vises nå.
    let live = true;
    const off = onSnapshot(q, (s) => { if (live) setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Booking }))); }, () => { if (live) setItems([]); });
    return () => { live = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubId, from, to, filter.teamId, fieldKey, enabled]);
  return items;
}

/** Sperringer som berører et datoområde. */
export function useRangeClosures(clubId: string, from: string, to: string) {
  const [items, setItems] = useState<WithId<Closure>[]>([]);
  useEffect(() => {
    const start = dayStart(from);
    const end = dayStart(addDays(to, 1));
    const q = query(collection(db, 'clubs', clubId, 'closures'), where('end', '>', start));
    return onSnapshot(q, (s) =>
      setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Closure })).filter((c) => c.data.start < end)),
    () => setItems([]));
  }, [clubId, from, to]);
  return items;
}

/**
 * Dugnader fra og med en dag. Med teamId: bare dugnader laget har fått (bruker indeksen teamIds + day).
 * Uten teamId: alle klubbens dugnader i perioden (for admin).
 */
export function useDugnads(clubId: string, fromDay: string, teamId?: string, enabled = true) {
  const [items, setItems] = useState<WithId<Dugnad>[] | null>(null);
  useEffect(() => {
    if (!enabled) { setItems([]); return; }
    setItems(null);
    const col = collection(db, 'clubs', clubId, 'dugnads');
    const q = teamId
      ? query(col, where('teamIds', 'array-contains', teamId), where('day', '>=', fromDay), orderBy('day'), limit(50))
      : query(col, where('day', '>=', fromDay), orderBy('day'), limit(300));
    let live = true;
    const off = onSnapshot(q, (s) => { if (live) setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Dugnad }))); }, () => { if (live) setItems([]); });
    return () => { live = false; off(); };
  }, [clubId, fromDay, teamId, enabled]);
  return items;
}
