import { __store as store, __notify as notify } from './fake-firestore.js';
import { spotsLeft, validateSignup, keepDays } from '@shared/dugnad';
import { rentalPrice, validateRental, optionPrice, optionErrors, withDiscount, splitByDay } from '@shared/rental';
import { demoUserKey } from './fake-auth.js';
import { addDays, atLocal, dayStart, osloDay, osloTime } from '@shared/time';
import { isLockedDay, lockMessage, suggestPlan } from '@shared/allocation';
import { displayOrder, partsOverlap } from '@shared/slots';
import { parseOrder, shopIsOpen } from '@shared/dugnadShop';
import { parseRide } from '@shared/rides';
import { parseTrial, matchTrialTeams, TRIAL_KEEP_DAYS } from '@shared/trial';
import { parseClubSuggestion } from '@shared/clubSuggestion';

const bump = (m, k, by) => { const o = { ...(m ?? {}) }; const n = (o[k] ?? 0) + by; if (n > 0) o[k] = n; else delete o[k]; return o; };
const fail = (message) => { const e = new Error(message); e.code = 'functions/failed-precondition'; throw e; };
const handlers = {
  acceptInvites: () => ({ clubs: [], platformAdmin: false }),
  // AI-hjelpen svarer ikke i demoen. Den ekte hjelpen svarer ut fra brukerveiledningen.
  askHelp: () => ({
    chatId: 'demo',
    answer: 'I demoen svarer ikke AI-hjelpen. I Lagtid får du her svar på hvordan du bruker appen, for eksempel:\n1. Trykk «Ny booking».\n2. Velg bane, del av banen og tid.\n3. Trykk «Book».\nFinner ikke hjelpen svaret, trykker du «Send til support».',
  }),
  createSupportTicket: () => ({ id: 'demo' }),
  submitSuggestion: () => ({ id: 'demo' }),
  // Samkjøring, som functions/src/rides.ts.
  rideAdd: (d) => {
    const { value, errors } = parseRide(d);
    if (!value) fail(errors.join(' '));
    const m = store.get(`clubs/${d.clubId}/awayMatches/${d.matchId}`);
    if (!m) fail('Fant ikke kampen.');
    const id = `r${Date.now()}`;
    store.set(`clubs/${d.clubId}/rides/${id}`, { ...value, matchId: d.matchId, teamId: m.teamId, kickoff: m.kickoff, deleteAfter: m.deleteAfter, tokenHash: 'demo', createdAt: Date.now() });
    notify();
    return { rideId: id, token: 'demo' };
  },
  rideCancel: (d) => { store.delete(`clubs/${d.clubId}/rides/${d.rideId}`); notify(); return { ok: true }; },
  // Prøvetrening, som functions/src/trial.ts (uten e-post og varsler).
  trialRequest: (d) => {
    const today = osloDay(Date.now());
    const { value, errors } = parseTrial(d, Number(today.slice(0, 4)));
    if (!value) fail(errors.join(' '));
    const teams = [...store.entries()].filter(([k, t]) => k.startsWith(`clubs/${d.clubId}/teams/`) && t.active).map(([k, t]) => ({ id: k.split('/').pop(), ...t }));
    const teamIds = matchTrialTeams(teams, value.birthYear, value.gender);
    store.set(`clubs/${d.clubId}/trialRequests/t${Date.now()}`, { ...value, teamIds, leaderUids: [], status: 'new', deleteAfter: addDays(today, TRIAL_KEEP_DAYS), createdAt: Date.now(), updatedAt: Date.now() });
    notify();
    return { ok: true, teams: teams.filter((t) => teamIds.includes(t.id)).map((t) => t.name) };
  },
  // Klubbens forslagskasse, som functions/src/clubSuggestions.ts (uten varsler).
  clubSuggestion: (d) => {
    const r = parseClubSuggestion(d, osloDay(Date.now()), Date.now());
    if (!r.ok) fail(r.error);
    store.set(`clubs/${d.clubId}/suggestions/s${Date.now()}`, r.value);
    notify();
    return { ok: true };
  },
  // Sletting av ubrukte baner og lag, som functions/src/deleteUnused.ts (forenklet).
  deleteUnused: (d) => {
    const c = `clubs/${d.clubId}`;
    const rows = (col) => [...store.entries()].filter(([k]) => k.startsWith(`${c}/${col}/`)).map(([, v]) => v);
    const inUse = d.kind === 'field'
      ? rows('bookings').some((b) => b.fieldId === d.id) || rows('closures').some((x) => x.fieldId === d.id)
      : rows('bookings').some((b) => b.teamId === d.id) || rows('players').some((x) => x.teamId === d.id)
        || rows('dugnads').some((x) => x.teamIds?.includes(d.id)) || rows('members').some((x) => x.teamIds?.includes(d.id));
    if (inUse) fail(d.kind === 'field'
      ? 'Banen har bookinger og kan ikke slettes. Fjern haken for «Aktiv» i stedet, så skjules den uten at historikken forsvinner.'
      : 'Laget har bookinger, spillere eller lagledere og kan ikke slettes. Fjern haken for «Aktivt» i stedet, så skjules det uten at historikken forsvinner.');
    store.delete(`${c}/${d.kind === 'field' ? 'fields' : 'teams'}/${d.id}`);
    notify();
    return { ok: true };
  },
  syncStaff: () => ({ count: 0 }),
  sendInvite: (d) => { const p = `clubs/${d.clubId}/invites/${d.email}`; const i = store.get(p); if (i) store.set(p, { ...i, sentAt: Date.now() }); notify(); return { emailed: true }; },
  platformJoinClub: () => ({ ok: true, already: false }),
  remindKeys: () => ({ notified: 2, withoutUser: 1 }),
  // Bestilling i salgsdugnad, som functions/src/shop.ts.
  placeOrder: (d) => {
    const dug = store.get(`clubs/${d.clubId}/dugnads/${d.dugnadId}`);
    if (!dug?.shop || !shopIsOpen(dug, osloDay(Date.now()))) fail('Salget er avsluttet, og bestillingssiden er stengt.');
    const seller = d.sellerId ? store.get(`clubs/${d.clubId}/dugnadSellers/${d.sellerId}`) : null;
    if (d.sellerId && !seller) fail('Fant ikke selgeren. Sjekk lenken.');
    const r = parseOrder(d, dug.shop);
    if (!r.ok) fail(r.error);
    const id = `ordre${Date.now()}`;
    const qty = r.value.lines.reduce((a, l) => a + l.qty, 0);
    store.set(`clubs/${d.clubId}/dugnadOrders/${id}`, { dugnadId: d.dugnadId, teamId: seller?.teamId ?? dug.ownerTeamId ?? dug.teamIds[0], sellerId: d.sellerId, sellerName: seller?.name ?? '', ...r.value, status: 'new', deleteAfter: addDays(dug.day, 60), createdAt: Date.now(), updatedAt: Date.now() });
    if (seller) store.set(`clubs/${d.clubId}/dugnadSellers/${d.sellerId}`, { ...seller, sold: (seller.sold ?? 0) + qty, total: (seller.total ?? 0) + r.value.total });
    notify();
    return { id, total: r.value.total, lines: r.value.lines, sellerName: seller?.name ?? '', payment: dug.shop.payment, delivery: dug.shop.delivery ?? '' };
  },
  createBooking: (d) => {
    const day = osloDay(d.start);
    // Eksterne lag kan bare søke om baner som er åpnet for dem, og må alltid godkjennes (som functions/src/bookings.ts).
    const team = d.teamId ? store.get(`clubs/${d.clubId}/teams/${d.teamId}`) : null;
    const admin = demoUserKey() === 'admin';
    const external = !!team?.external && !admin;
    if (external && !store.get(`clubs/${d.clubId}/fields/${d.fieldId}`)?.externalBooking) fail('Denne banen kan ikke bookes av eksterne lag.');
    const lock = admin ? null : store.get(`clubs/${d.clubId}`)?.bookingLock;
    const status = external ? 'pending' : 'confirmed';
    const seriesId = d.repeatWeeks > 0 ? `serie${Date.now()}` : null;
    const results = [];
    const startT = osloTime(d.start), endT = osloTime(d.end);
    for (let i = 0; i <= Math.min(39, d.repeatWeeks ?? 0); i++) {
      const occ = addDays(day, 7 * i);
      const start = i === 0 ? d.start : atLocal(occ, startT);
      const end = i === 0 ? d.end : atLocal(occ, endT);
      try {
        if (isLockedDay(lock, occ)) fail(lockMessage(lock));
        for (const [k, o] of store) {
          if (!k.startsWith(`clubs/${d.clubId}/bookings/`) || o.fieldId !== d.fieldId || !['confirmed', 'pending'].includes(o.status)) continue;
          if (o.start < end && o.end > start && partsOverlap(o.parts, d.parts)) fail(`Opptatt: ${o.title}.`);
        }
        const id = `demo${Date.now()}${i}`;
        store.set(`clubs/${d.clubId}/bookings/${id}`, { ...d, repeatWeeks: undefined, start, end, title: d.title || team?.name || 'G14', kind: d.kind || 'training', source: 'manual', status, day: occ, seriesId, lockerRooms: [], createdAt: Date.now(), updatedAt: Date.now() });
        results.push({ day: occ, bookingId: id });
      } catch (e) {
        if (i === 0 && !seriesId) throw e;
        results.push({ day: occ, error: e.message });
      }
    }
    notify();
    if (!results.some((r) => r.bookingId)) fail(results[0].error);
    return { status, results };
  },
  // Utsending av treningsønsker (som functions/src/planning.ts). I demoen sendes ingen e-post.
  notifyTrainingRound: (d) => {
    const p = `clubs/${d.clubId}/trainingRounds/${d.roundId}`;
    const r = store.get(p);
    let teamIds = r.teamIds;
    if (d.onlyMissing) teamIds = teamIds.filter((t) => !store.get(`clubs/${d.clubId}/trainingWishes/${d.roundId}_${t}`));
    const uids = new Set();
    const withLeader = new Set();
    for (const [k, m] of store) {
      if (!k.startsWith(`clubs/${d.clubId}/members/`)) continue;
      for (const t of m.teamIds ?? []) if (teamIds.includes(t)) { uids.add(k); withLeader.add(t); }
    }
    store.set(p, { ...r, sentAt: Date.now(), updatedAt: Date.now() });
    notify();
    return { recipients: uids.size, teams: teamIds.length, withoutLeader: teamIds.filter((t) => !withLeader.has(t)) };
  },
  // I demoen spørres ingen AI: hver linje blir ett lag eller én bane (første kolonne).
  aiImport: async (d) => {
    await new Promise((res) => setTimeout(res, 900));
    const kind = d.kind === 'fields' ? 'fields' : 'teams';
    const prefix = `clubs/${d.clubId}/${kind}/`;
    const have = new Set([...store].filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).map(([, v]) => (v.name ?? '').toLowerCase()));
    let removed = 0;
    const seen = new Set();
    const rows = [];
    for (const line of String(d.text).split(/\r?\n/)) {
      const name = line.split(/[\t;,]/)[0].replace(/\S+@\S+/g, () => { removed++; return ''; }).trim();
      if (!name || seen.has(name.toLowerCase()) || /^(lag|navn|bane)$/i.test(name)) continue;
      seen.add(name.toLowerCase());
      const ext = line.match(/\(([^)]+)\)/);
      rows.push(kind === 'teams'
        ? { name: name.replace(/\s*\(.*\)/, ''), group: /^[GJ]\d/.test(name) ? 'Ungdom' : '', external: !!ext, org: ext ? ext[1] : '', exists: have.has(name.toLowerCase()) }
        : { name, group: /kunstgress/i.test(name) ? 'Kunstgress' : /gress/i.test(name) ? 'Gress' : /hall/i.test(name) ? 'Hall' : '', parts: /11|kunstgress/i.test(name) ? 4 : 1, exists: have.has(name.toLowerCase()) });
    }
    return { rows, note: 'Demo: i den ekte løsningen leser klubbens AI teksten, også rotete regneark og e-poster.', removed };
  },
  aiUsageSummary: async (d) => {
    await new Promise((res) => setTimeout(res, 900));
    const baner = d.data?.baner ?? [];
    const sorted = [...baner].sort((a, b) => a.belegg_prosent - b.belegg_prosent);
    const low = sorted[0], high = sorted.at(-1);
    return {
      summary: high ? `${high.bane} er mest brukt (${high.belegg_prosent} %), mens ${low.bane} har mest ledig tid (${low.belegg_prosent} %).` : 'Ingen baner valgt.',
      points: ['Demo: i den ekte løsningen skriver klubbens AI oppsummeringen ut fra tallene i tabellen, med forslag til hvor lag kan flyttes.'],
    };
  },
  // I demoen lagres ingen nøkkel, bare visningen.
  setClubAiKey: async (d) => {
    const p = `aiSettings/${d.clubId}`;
    const hint = d.key ? `…${d.key.trim().slice(-4)}` : null;
    if (d.key) store.set(p, { provider: d.provider ?? 'anthropic', keyHint: hint, model: d.model ?? null, updatedAt: Date.now() });
    else store.delete(p);
    notify();
    return { hint };
  },
  // I demoen spørres ingen AI. Forslaget lages lokalt, med lagene som har færrest alternativer først.
  suggestTrainingPlanAI: async (d) => {
    await new Promise((res) => setTimeout(res, 1200));
    const r = store.get(`clubs/${d.clubId}/trainingRounds/${d.roundId}`);
    const wishes = new Map();
    for (const [k, w] of store) if (k.startsWith(`clubs/${d.clubId}/trainingWishes/`) && w.roundId === d.roundId) wishes.set(w.teamId, w);
    const fields = new Map(r.fieldIds.map((id) => { const f = store.get(`clubs/${d.clubId}/fields/${id}`); return [id, { id, name: f.name, parts: f.parts }]; }));
    const order = [...r.teamIds].sort((a, b) => (wishes.get(a)?.options.length ?? 9) - (wishes.get(b)?.options.length ?? 9));
    const name = (t) => store.get(`clubs/${d.clubId}/teams/${t}`)?.name ?? t;
    const sp = suggestPlan(order, wishes, fields, r.priorities, name);
    return { plan: sp.plan, note: `Lagene med færrest alternativer fikk velge først, så de ikke står uten tid. ${sp.note} (Demo: i den ekte løsningen lager klubbens egen AI – Claude, ChatGPT eller Gemini – forslaget og forklarer valgene.)` };
  },
  // Endre tid for én booking (som functions/src/bookings.ts moveBooking). Resten av serien røres ikke.
  moveBooking: (d) => {
    const p = `clubs/${d.clubId}/bookings/${d.bookingId}`;
    const b = store.get(p);
    const day = osloDay(d.start);
    const fieldId = d.fieldId || b.fieldId;
    for (const [k, o] of store) {
      if (!k.startsWith(`clubs/${d.clubId}/bookings/`) || k === p || o.fieldId !== fieldId || !['confirmed', 'pending'].includes(o.status)) continue;
      if (o.start < d.end && o.end > d.start && partsOverlap(o.parts, d.parts ?? b.parts)) fail(`Opptatt: ${o.title}.`);
    }
    const status = b.status === 'pending' ? 'pending' : 'confirmed';
    store.set(p, { ...b, fieldId, parts: d.parts ?? b.parts, start: d.start, end: d.end, day, status, conflictReason: null,
      ...(b.seriesId && !b.seriesDay && b.day !== day ? { seriesDay: b.day } : {}), updatedAt: Date.now() });
    notify();
    return { status };
  },
  // Flytt denne og senere ganger i serien (som moveSeries). Forenklet: sjekker overlapp mot andre bookinger.
  moveSeries: (d) => {
    const c = `clubs/${d.clubId}/bookings/`;
    const b = store.get(`${c}${d.bookingId}`);
    const shift = Math.round((dayStart(d.day) - dayStart(b.day)) / 86400000);
    const fieldId = d.fieldId || b.fieldId;
    const parts = d.parts ?? b.parts;
    const plan = [...store.entries()]
      .filter(([k, o]) => k.startsWith(c) && o.seriesId === b.seriesId && o.start >= b.start && ['confirmed', 'pending', 'conflict'].includes(o.status))
      .map(([k, o]) => { const day = addDays(o.day, shift); return { k, o, day, start: atLocal(day, d.from), end: d.to === '24:00' ? atLocal(addDays(day, 1), '00:00') : atLocal(day, d.to) }; });
    const mine = new Set(plan.map((x) => x.k));
    const clashes = [];
    for (const x of plan) {
      for (const [k, o] of store) {
        if (!k.startsWith(c) || mine.has(k) || o.fieldId !== fieldId || !['confirmed', 'pending'].includes(o.status)) continue;
        if (o.start < x.end && o.end > x.start && partsOverlap(o.parts, parts)) { clashes.push({ day: x.day, error: `Opptatt: ${o.title}.` }); break; }
      }
    }
    if (clashes.length && !d.skipBusy) return { moved: 0, total: plan.length, clashes, status: null };
    const busy = new Set(clashes.map((x) => x.day));
    const results = [...clashes];
    for (const x of plan) {
      if (busy.has(x.day)) continue;
      store.set(x.k, { ...x.o, fieldId, parts, start: x.start, end: x.end, day: x.day, status: x.o.status === 'conflict' ? 'confirmed' : x.o.status,
        conflictReason: null, ...(!x.o.seriesDay && x.o.day !== x.day ? { seriesDay: x.o.day } : {}), updatedAt: Date.now() });
      results.push({ day: x.day, bookingId: x.k.split('/').pop() });
    }
    notify();
    return { moved: results.filter((r) => r.bookingId).length, total: plan.length, clashes: [], status: 'confirmed', results: results.sort((a, b2) => a.day.localeCompare(b2.day)) };
  },
  cancelBooking: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), status: 'cancelled' }); notify(); return { released: 1 }; },
  reviewBooking: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), status: d.approve ? 'confirmed' : 'rejected' }); notify(); return { count: 1 }; },
  updateBookingInfo: (d) => { const p = `clubs/${d.clubId}/bookings/${d.bookingId}`; store.set(p, { ...store.get(p), lockerRooms: d.lockerRooms }); notify(); return { ok: true }; },
  // Påmelding uten innlogging, som Cloud Function dugnadSignup (functions/src/dugnads.ts).
  dugnadSignup: (d) => {
    const errors = validateSignup(d);
    if (errors.length) fail(errors.join(' '));
    const p = `clubs/${d.clubId}/dugnads/${d.dugnadId}`;
    const dug = store.get(p);
    if (!dug) fail('Fant ikke dugnaden.');
    if (!d.attended && spotsLeft(dug, d.role, d.teamId) < 1) fail('Det er dessverre fullt. Velg en annen oppgave.');
    const id = `s${Date.now()}`;
    store.set(`clubs/${d.clubId}/dugnadSignups/${id}`, { dugnadId: d.dugnadId, day: dug.day, teamId: d.teamId, role: d.role, name: d.name.trim(), tokenHash: d.attended ? '' : 'demo',
      deleteAfter: addDays(dug.day, keepDays(store.get(`clubs/${d.clubId}`))), createdAt: Date.now(), ...(d.attended ? { attended: true } : {}) });
    store.set(p, { ...dug, taken: bump(dug.taken, d.role, 1), takenByTeam: bump(dug.takenByTeam, d.teamId, 1) });
    notify();
    return { signupId: id, token: 'demo' };
  },
  dugnadCancel: (d) => {
    const sp = `clubs/${d.clubId}/dugnadSignups/${d.signupId}`;
    const s = store.get(sp);
    if (!s) return { ok: true };
    store.delete(sp);
    const p = `clubs/${d.clubId}/dugnads/${s.dugnadId}`;
    const dug = store.get(p);
    if (dug) store.set(p, { ...dug, taken: bump(dug.taken, s.role, -1), takenByTeam: bump(dug.takenByTeam, s.teamId, -1) });
    notify();
    return { ok: true };
  },
  // Utleie, som functions/src/rental.ts (uten e-post).
  rentalRequest: (d) => {
    const errors = validateRental(d);
    if (errors.length) fail(errors.join(' '));
    const f = store.get(`clubs/${d.clubId}/fields/${d.fieldId}`);
    const club = store.get(`clubs/${d.clubId}`);
    const id = `r${Date.now()}`;
    const day = osloDay(d.start);
    const option = f?.rental?.options?.find((o) => o.id === d.optionId);
    if (f?.rental?.options?.length && !option) fail('Velg en prispakke.');
    if (option) { const e = optionErrors(option, day, osloDay(Date.now())); if (e.length) fail(e.join(' ')); }
    const member = d.member === true && !!club.rental?.memberDiscount;
    const base = option ? optionPrice(option, d.start, d.end) : rentalPrice(f?.rental, d.start, d.end);
    store.set(`clubs/${d.clubId}/rentalRequests/${id}`, { fieldId: d.fieldId, start: d.start, end: d.end, day, name: d.name, email: d.email, ...(d.phone ? { phone: d.phone } : {}), ...(d.organization ? { organization: d.organization } : {}),
      purpose: d.purpose, price: base === null ? null : withDiscount(base, member ? club.rental.memberDiscount : 0), ...(option ? { option: option.label } : {}), ...(member ? { member: true } : {}),
      termsVersion: 1, status: 'new', deleteAfter: addDays(day, 90), createdAt: Date.now(), updatedAt: Date.now() });
    notify();
    return { id };
  },
  reviewRental: (d) => {
    const p = `clubs/${d.clubId}/rentalRequests/${d.requestId}`;
    const r = store.get(p);
    const bookingIds = [];
    if (d.approve) {
      const f = store.get(`clubs/${d.clubId}/fields/${r.fieldId}`);
      // Én booking per dag, som i functions/src/rental.ts.
      for (const seg of splitByDay(r.start, r.end)) {
        const id = `demo${Date.now()}-${bookingIds.length}`;
        bookingIds.push(id);
        store.set(`clubs/${d.clubId}/bookings/${id}`, { fieldId: r.fieldId, parts: displayOrder(f.parts), teamId: null, title: `Utleie: ${r.organization ?? r.name}`, kind: 'event', source: 'manual', status: 'confirmed',
          start: seg.start, end: seg.end, day: seg.day, lockerRooms: [], note: r.purpose, createdAt: Date.now(), updatedAt: Date.now() });
      }
    }
    store.set(p, { ...r, status: d.approve ? 'approved' : 'declined', ...(d.reply ? { reply: d.reply } : {}), ...(bookingIds.length ? { bookingIds } : {}), updatedAt: Date.now() });
    notify();
    return { bookingIds, emailed: false };
  },
  syncMatchesNow: () => ({ lastRunAt: Date.now(), ok: true, teams: 4, events: 38, created: 0, updated: 1, removed: 0, conflicts: 0, errors: [] }),
};
export const getFunctions = () => ({});
export const connectFunctionsEmulator = () => {};
export const httpsCallable = (_f, name) => async (data) => ({ data: await handlers[name](data) });
