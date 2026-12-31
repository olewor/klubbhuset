// Invitasjoner, medlemskap, sperringer, kalenderlenker og påminnelser.

import { onCall, onRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten, onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { db, paths, REGION, requireAdmin, requireAuth, requireString } from './core';
import { cleanTitles } from './shared/teamRoles';
import { displaceForClosure } from './bookings';
import { notify } from './notify';
import { syncPlatformAdmin } from './platform';
import type { Booking, Closure, Dugnad, Field, Invite, Member, Staff, Team } from './shared/model';
import { buildIcal } from './shared/ical';
import { partsLabelLower } from './shared/slots';
import { addDays, osloDay, formatRange, formatDayLong, atLocal, dayStart } from './shared/time';
import { DUGNAD_KIND_LABEL } from './shared/dugnad';
import { track } from './appStats';

/**
 * Kalles av appen etter innlogging. Gjør om invitasjoner sendt til brukerens
 * e-postadresse til medlemskap i klubben(e).
 */
export const acceptInvites = onCall({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const verified = req.auth?.token.email_verified === true;
  if (!me.email || !verified) return { clubs: [] as string[], platformAdmin: false };
  const email = me.email.toLowerCase();
  const platformAdmin = await syncPlatformAdmin(me.uid, email, req.auth?.token.platformAdmin);

  await paths.user(me.uid).set({ email, name: me.name || email, updatedAt: Date.now() }, { merge: true });

  const invites = await db.collectionGroup('invites').where('email', '==', email).get();
  const joined: string[] = [];
  for (const inv of invites.docs) {
    const clubId = inv.ref.parent.parent!.id;
    const i = inv.data() as Invite;
    const memberRef = paths.member(clubId, me.uid);
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(memberRef);
      const old = cur.exists ? (cur.data() as Member) : null;
      const member: Member = {
        role: old?.role === 'admin' || i.role === 'admin' ? 'admin' : 'leader',
        teamIds: Array.from(new Set([...(old?.teamIds ?? []), ...(i.teamIds ?? [])])),
        name: old?.name || i.name || me.name || email,
        email,
        createdAt: old?.createdAt ?? Date.now(),
      };
      const titles = cleanTitles([...(old?.titles ?? []), ...(i.titles ?? [])]);
      if (titles.length) member.titles = titles;
      tx.set(memberRef, member);
      tx.delete(inv.ref);
    });
    joined.push(clubId);
  }
  // Én økt per klubb brukeren er med i (bare tellere, ingen personer).
  const clubs = Object.keys(((await paths.user(me.uid).get()).get('clubs') as Record<string, string> | undefined) ?? {});
  await Promise.all(clubs.map((c) => track(c, 'okter')));
  return { clubs: joined, platformAdmin };
});

/** Holder users/{uid}.clubs i takt med medlemskapene, så appen vet hvilke klubber brukeren har. */
export const onMemberWrite = onDocumentWritten({ document: 'clubs/{clubId}/members/{uid}', region: REGION }, async (event) => {
  const { clubId, uid } = event.params;
  const after = event.data?.after.exists ? (event.data.after.data() as Member) : null;
  await paths.user(uid).set(
    { clubs: { [clubId]: after ? after.role : FieldValue.delete() }, updatedAt: Date.now() },
    { merge: true },
  );
  // Speiling uten e-post, så trenere og ledere vises på lagsidene for alle i klubben.
  const staff = db.doc(`clubs/${clubId}/staff/${uid}`);
  if (after) await staff.set(toStaff(after));
  else await staff.delete();
});

function toStaff(m: Member): Staff {
  return { name: m.name || 'Uten navn', teamIds: m.teamIds ?? [], titles: cleanTitles(m.titles), role: m.role };
}

/** Lager speilingen for alle medlemmer på nytt (for klubber som fantes før speilingen). Bare baneansvarlig. */
export const syncStaff = onCall({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString((req.data as { clubId?: unknown } | null)?.clubId, 'klubb');
  await requireAdmin(clubId, me.uid);
  const [members, staff] = await Promise.all([paths.members(clubId).get(), db.collection(`clubs/${clubId}/staff`).get()]);
  const ids = new Set(members.docs.map((d) => d.id));
  const batch = db.batch();
  members.docs.forEach((d) => batch.set(db.doc(`clubs/${clubId}/staff/${d.id}`), toStaff(d.data() as Member)));
  staff.docs.filter((d) => !ids.has(d.id)).forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return { count: members.size };
});

/** Når baneansvarlig stenger en bane, må bookinger i perioden flyttes. */
export const onClosureCreated = onDocumentCreated({ document: 'clubs/{clubId}/closures/{closureId}', region: REGION, timeoutSeconds: 540, memory: '512MiB' }, async (event) => {
  const snap = event.data;
  if (!snap) return;
  try {
    await displaceForClosure(event.params.clubId, snap.data() as Closure, snap.id);
  } catch (e) {
    logger.error('Sperring feilet', e);
  }
});

/**
 * Kalenderlenker:
 *   /ical/{clubId}/team/{teamId}.ics
 *   /ical/{clubId}/field/{fieldId}.ics
 *   /ical/{clubId}/all.ics
 */
export const ical = onRequest({ region: REGION, cors: true }, async (req, res) => {
  const m = /^\/?(?:ical\/)?([A-Za-z0-9_-]+)\/(?:(team|field)\/([A-Za-z0-9_-]+)|all)\.ics$/.exec(req.path);
  if (!m) {
    res.status(404).send('Ukjent kalender');
    return;
  }
  const [, clubId, kind, id] = m;
  const club = (await paths.club(clubId).get()).data();
  if (!club) {
    res.status(404).send('Ukjent klubb');
    return;
  }
  const from = Date.now() - 30 * 24 * 3600 * 1000;
  const to = Date.now() + 200 * 24 * 3600 * 1000;
  let q = paths.bookings(clubId).where('start', '>=', from).where('start', '<=', to);
  let calName = club.name as string;
  if (kind === 'team') {
    q = paths.bookings(clubId).where('teamId', '==', id).where('start', '>=', from).where('start', '<=', to);
    const t = (await paths.team(clubId, id).get()).data() as Team | undefined;
    calName = `${t?.name ?? 'Lag'} – ${club.shortName ?? club.name}`;
  } else if (kind === 'field') {
    q = paths.bookings(clubId).where('fieldId', '==', id).where('start', '>=', from).where('start', '<=', to);
    const f = (await paths.field(clubId, id).get()).data() as Field | undefined;
    calName = `${f?.name ?? 'Bane'} – ${club.shortName ?? club.name}`;
  }
  // Lagets kalender tar også med dugnadene laget har fått.
  const dugnadQ = kind === 'team'
    ? db.collection(`clubs/${clubId}/dugnads`).where('teamIds', 'array-contains', id).where('day', '>=', osloDay(from)).limit(100).get()
    : null;
  const [snap, fieldsSnap, dugSnap] = await Promise.all([q.get(), paths.fields(clubId).get(), dugnadQ]);
  const fields = new Map(fieldsSnap.docs.map((d) => [d.id, d.data() as Field]));
  const events = snap.docs
    .map((d) => ({ id: d.id, b: d.data() as Booking }))
    .filter(({ b }) => b.status === 'confirmed' || b.status === 'pending' || b.status === 'conflict')
    .map(({ id: bid, b }) => {
      const f = fields.get(b.fieldId);
      const where = f ? `${f.name}, ${partsLabelLower(f.parts, b.parts)}` : '';
      const extra = [
        b.status === 'pending' ? 'Venter på godkjenning' : '',
        b.status === 'conflict' ? `MÅ FLYTTES: ${b.conflictReason ?? ''}` : '',
        b.lockerRooms?.length ? `Garderobe: ${b.lockerRooms.join(', ')}` : '',
        b.note ?? '',
      ].filter(Boolean).join('\n');
      return {
        uid: `${bid}@klubbhuset`,
        start: b.start,
        end: b.end,
        summary: `${b.status === 'conflict' ? 'MÅ FLYTTES: ' : ''}${b.title}`,
        location: where,
        description: extra,
        updatedAt: b.updatedAt,
      };
    });
  for (const doc of dugSnap?.docs ?? []) {
    const d = doc.data() as Dugnad;
    const mine = d.perTeam?.[id];
    // Uten klokkeslett blir dugnaden liggende fra 00:00 til 23:59 (kalendere viser det som heldags).
    const start = d.from ? atLocal(d.day, d.from) : dayStart(d.day);
    const end = d.to ? atLocal(d.day, d.to) : d.from ? start + 3600e3 : dayStart(addDays(d.day, 1));
    events.push({
      uid: `dugnad-${doc.id}@klubbhuset`,
      start,
      end,
      summary: `${DUGNAD_KIND_LABEL[d.kind]}: ${d.title.replace(/^Kampdugnad:\s*/, '')}`,
      location: d.place ?? '',
      description: [
        mine ? `Laget stiller med ${mine}` : '',
        d.roles?.length ? d.roles.map((r) => `${r.label}: ${r.count}`).join(', ') : '',
        d.note ?? '',
      ].filter(Boolean).join('\n'),
      updatedAt: d.updatedAt,
    });
  }
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=900');
  res.send(buildIcal(calName, events));
});

/** Påminnelse til lagledere kl. 17 dagen før. */
export const remindTomorrow = onSchedule({ schedule: '0 17 * * *', timeZone: 'Europe/Oslo', region: REGION }, async () => {
  const tomorrow = addDays(osloDay(Date.now()), 1);
  const clubs = await db.collection('clubs').get();
  for (const c of clubs.docs) {
    if (c.get('reminders') === false) continue;
    const [snap, fieldsSnap] = await Promise.all([
      paths.bookings(c.id).where('day', '==', tomorrow).get(),
      paths.fields(c.id).get(),
    ]);
    const fields = new Map(fieldsSnap.docs.map((d) => [d.id, d.data() as Field]));
    const byTeam = new Map<string, Booking[]>();
    for (const d of snap.docs) {
      const b = d.data() as Booking;
      if (!b.teamId || (b.status !== 'confirmed' && b.status !== 'conflict')) continue;
      byTeam.set(b.teamId, [...(byTeam.get(b.teamId) ?? []), b]);
    }
    for (const [teamId, list] of byTeam) {
      const leaders = (await paths.members(c.id).where('teamIds', 'array-contains', teamId).get()).docs.map((d) => d.id);
      const lines = list
        .sort((a, b) => a.start - b.start)
        .map((b) => {
          const f = fields.get(b.fieldId);
          const where = f ? `${f.name} ${partsLabelLower(f.parts, b.parts)}` : '';
          const lr = b.lockerRooms?.length ? `, garderobe ${b.lockerRooms.join('/')}` : '';
          return `${b.status === 'conflict' ? 'MÅ FLYTTES: ' : ''}${b.title} ${formatRange(b.start, b.end)}, ${where}${lr}`;
        });
      await notify(leaders, { clubId: c.id, title: `I morgen, ${formatDayLong(tomorrow)}`, body: lines.join('\n'), link: `/c/${c.id}/mine` });
    }
  }
});

