import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, where, orderBy, limit, type Query } from 'firebase/firestore';
import { db } from './firebase';
import type { AppNotification, Booking, Closure, Dugnad, DugnadSignup, TeamPage, Player, RefereePayout, Referee, TrainingRound, TrainingWish } from '@shared/model';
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
/**
 * Påmeldinger til dugnader. Med dugnadId: påmeldte til én dugnad (baneansvarlig).
 * Med teamIds: påmeldinger for lagene fra en dato (lagleder; én spørring per lag, som reglene krever).
 * Bare fromDay/toDay: alle påmeldinger i perioden (baneansvarlig, til rapporten).
 */
export function useDugnadSignups(clubId: string, opts: { dugnadId?: string; teamIds?: string[]; fromDay?: string; toDay?: string }, enabled = true) {
  const [items, setItems] = useState<WithId<DugnadSignup>[] | null>(null);
  const key = `${opts.dugnadId ?? ''}|${(opts.teamIds ?? []).join(',')}|${opts.fromDay ?? ''}|${opts.toDay ?? ''}`;
  useEffect(() => {
    if (!enabled || (!opts.dugnadId && !opts.teamIds?.length && !opts.toDay)) { setItems([]); return; }
    setItems(null);
    const col = collection(db, 'clubs', clubId, 'dugnadSignups');
    const until = opts.toDay ? [where('day', '<=', opts.toDay)] : [];
    const qs = opts.dugnadId
      ? [query(col, where('dugnadId', '==', opts.dugnadId), limit(500))]
      : opts.teamIds?.length
        ? opts.teamIds.map((t) => query(col, where('teamId', '==', t), where('day', '>=', opts.fromDay ?? ''), ...until, orderBy('day'), limit(300)))
        // Hele perioden, alle lag (bare baneansvarlig): rapporten.
        : [query(col, where('day', '>=', opts.fromDay ?? ''), ...until, orderBy('day'), limit(5000))];
    const results = new Map<number, WithId<DugnadSignup>[]>();
    let live = true;
    const offs = qs.map((q, i) => onSnapshot(q, (s) => {
      if (!live) return;
      results.set(i, s.docs.map((d) => ({ id: d.id, data: d.data() as DugnadSignup })));
      if (results.size === qs.length) setItems([...results.values()].flat().sort((a, b) => a.data.createdAt - b.data.createdAt));
    }, () => { if (live) { results.set(i, []); if (results.size === qs.length) setItems([...results.values()].flat()); } }));
    return () => { live = false; offs.forEach((o) => o()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubId, key, enabled]);
  return items;
}

/** Påmeldinger gjort i denne nettleseren, så foreldre kan se og melde av seg selv uten å logge inn. */
export interface MySignup { signupId: string; token: string; dugnadId: string; teamId: string; role: string; name: string; day: string }
const MY_SIGNUPS = 'klubbhuset.dugnadSignups';
export function readMySignups(clubId: string): MySignup[] {
  try {
    const all = JSON.parse(localStorage.getItem(MY_SIGNUPS) ?? '{}') as Record<string, MySignup[]>;
    return Array.isArray(all[clubId]) ? all[clubId] : [];
  } catch { return []; }
}
export function writeMySignups(clubId: string, list: MySignup[]) {
  try {
    const all = JSON.parse(localStorage.getItem(MY_SIGNUPS) ?? '{}') as Record<string, MySignup[]>;
    // Glem påmeldinger til dugnader som er over.
    all[clubId] = list.filter((s) => s.day >= addDays(osloDay(Date.now()), -1));
    localStorage.setItem(MY_SIGNUPS, JSON.stringify(all));
  } catch { /* Uten lagring kan man bare ikke melde seg av selv */ }
  window.dispatchEvent(new Event('klubbhuset-signups'));
}
export function useMySignups(clubId: string) {
  const [list, setList] = useState(() => readMySignups(clubId));
  useEffect(() => {
    const on = () => setList(readMySignups(clubId));
    on();
    window.addEventListener('klubbhuset-signups', on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener('klubbhuset-signups', on); window.removeEventListener('storage', on); };
  }, [clubId]);
  return list;
}

/** Dugnader fra en dato. teamId: ett lag, eller en liste (høyst 30) for flere lag. */
export function useDugnads(clubId: string, fromDay: string, teamId?: string | string[], enabled = true, toDay?: string) {
  const teamKey = Array.isArray(teamId) ? teamId.slice(0, 30).join(',') : teamId ?? '';
  const [items, setItems] = useState<WithId<Dugnad>[] | null>(null);
  useEffect(() => {
    if (!enabled) { setItems([]); return; }
    setItems(null);
    const col = collection(db, 'clubs', clubId, 'dugnads');
    const until = toDay ? [where('day', '<=', toDay)] : [];
    const ids = teamKey ? teamKey.split(',') : [];
    const q = ids.length
      ? query(col, ids.length === 1 ? where('teamIds', 'array-contains', ids[0]) : where('teamIds', 'array-contains-any', ids), where('day', '>=', fromDay), ...until, orderBy('day'), limit(100))
      : query(col, where('day', '>=', fromDay), ...until, orderBy('day'), limit(300));
    let live = true;
    const off = onSnapshot(q, (s) => { if (live) setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Dugnad }))); }, () => { if (live) setItems([]); });
    return () => { live = false; off(); };
  }, [clubId, fromDay, teamKey, enabled, toDay]);
  return items;
}

/** Kjører flere spørringer og slår sammen svarene (f.eks. én per lag, så reglene kan sjekke laget). */
function useMerged<T>(build: () => Query[] | null, key: string): WithId<T>[] | null {
  const [items, setItems] = useState<WithId<T>[] | null>(null);
  useEffect(() => {
    const qs = build();
    if (!qs) { setItems([]); return; }
    setItems(null);
    const results = new Map<number, WithId<T>[]>();
    let live = true;
    const done = () => { if (live && results.size === qs.length) setItems([...results.values()].flat()); };
    const offs = qs.map((q, i) => onSnapshot(q,
      (s) => { results.set(i, s.docs.map((d) => ({ id: d.id, data: d.data() as T }))); done(); },
      () => { results.set(i, []); done(); }));
    return () => { live = false; offs.forEach((o) => o()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return items;
}

/** Spillerne på lagene (lagleder), eller alle i klubben (teamIds = null, bare baneansvarlig). */
export function usePlayers(clubId: string, teamIds: string[] | null, enabled = true) {
  const col = collection(db, 'clubs', clubId, 'players');
  const list = useMerged<Player>(() => {
    if (!enabled) return null;
    if (teamIds === null) return [query(col, limit(5000))];
    return teamIds.length ? teamIds.map((t) => query(col, where('teamId', '==', t), limit(200))) : null;
  }, `${clubId}|${enabled}|${teamIds === null ? '*' : teamIds.join(',')}`);
  return list?.sort((a, b) => a.data.name.localeCompare(b.data.name, 'nb')) ?? null;
}

/** Dommerutbetalinger for lagene (lagleder), eller alle med en status (baneansvarlig). */
export function useRefereePayouts(clubId: string, opts: { teamIds?: string[]; status?: string[] }, enabled = true) {
  const col = collection(db, 'clubs', clubId, 'refereePayouts');
  const list = useMerged<RefereePayout>(() => {
    if (!enabled) return null;
    if (opts.teamIds) return opts.teamIds.length ? opts.teamIds.map((t) => query(col, where('teamId', '==', t), orderBy('day', 'desc'), limit(200))) : null;
    return [query(col, where('status', 'in', opts.status ?? ['new', 'approved']), orderBy('day', 'desc'), limit(1000))];
  }, `${clubId}|${enabled}|${(opts.teamIds ?? []).join(',')}|${(opts.status ?? []).join(',')}`);
  return list?.sort((a, b) => b.data.day.localeCompare(a.data.day) || b.data.createdAt - a.data.createdAt) ?? null;
}

/** Navnene på dommerne, for lagledere som skal velge dommer. */
export function useRefereeNames(clubId: string, enabled = true) {
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(doc(db, 'clubs', clubId, 'internal', 'referees'), (s) => setList((s.data()?.list as { id: string; name: string }[]) ?? []), () => setList([]));
  }, [clubId, enabled]);
  return list;
}

/** Dommerne med kontonummer (bare baneansvarlig). */
export function useReferees(clubId: string, enabled = true) {
  return useMerged<Referee>(() => (enabled ? [query(collection(db, 'clubs', clubId, 'referees'), limit(500))] : null), `${clubId}|${enabled}`)
    ?.sort((a, b) => a.data.name.localeCompare(b.data.name, 'nb')) ?? null;
}

/** Rundene med treningsønsker (nyeste først). */
export function useTrainingRounds(clubId: string, enabled = true) {
  return useMerged<TrainingRound>(() => (enabled ? [query(collection(db, 'clubs', clubId, 'trainingRounds'), orderBy('createdAt', 'desc'), limit(50))] : null), `${clubId}|${enabled}`);
}

/** Alle ønsker i en runde (bare baneansvarlig). */
export function useRoundWishes(clubId: string, roundId: string, enabled = true) {
  return useMerged<TrainingWish>(() => (enabled && roundId ? [query(collection(db, 'clubs', clubId, 'trainingWishes'), where('roundId', '==', roundId), limit(500))] : null), `${clubId}|${roundId}|${enabled}`);
}

/** Ett lags ønske i en runde. undefined = laster, null = ikke sendt. */
export function useWish(clubId: string, roundId: string, teamId: string) {
  const [w, setW] = useState<TrainingWish | null | undefined>(undefined);
  useEffect(() => {
    setW(undefined);
    if (!roundId || !teamId) { setW(null); return; }
    return onSnapshot(doc(db, 'clubs', clubId, 'trainingWishes', `${roundId}_${teamId}`),
      (s) => setW(s.exists() ? (s.data() as TrainingWish) : null), () => setW(null));
  }, [clubId, roundId, teamId]);
  return w;
}
