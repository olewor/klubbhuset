import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { doc, updateDoc, writeBatch } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub } from '../club';
import { useNotifications, useTeamBookings, useTodayStart } from '../hooks';
import { PageIntro } from '../components/PageIntro';
import { ClubLayout } from '../components/Layout';
import { BookingPanel } from '../components/BookingPanel';
import { Spinner, useToast } from '../components/ui';
import { CalendarLinks } from './CalendarPage';
import { db, errorText } from '../firebase';
import { enablePush, pushAvailable, pushPermission } from '../push';
import { parseDay, WEEKDAY_SHORT, weekdayOf, formatRange } from '@shared/time';
import { partsLabelLower } from '@shared/slots';

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'nå';
  if (m < 60) return `${m} min siden`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} t siden`;
  const d = Math.round(h / 24);
  return d === 1 ? 'i går' : `${d} dager siden`;
}

export function MinePage() {
  const { user, userDoc } = useAuth();
  const { clubId, member, teams, fieldById, teamById } = useClub();
  const toast = useToast();
  const today = useTodayStart();
  const teamIds = member?.teamIds ?? [];
  const bookings = useTeamBookings(clubId, teamIds, today);
  const notes = useNotifications(user?.uid).filter((n) => n.data.clubId === clubId);
  const [open, setOpen] = useState<string | null>(null);
  const [canPush, setCanPush] = useState(false);
  const [perm, setPerm] = useState(pushPermission());

  useEffect(() => { pushAvailable().then(setCanPush); }, []);

  const active = (bookings ?? []).filter((b) => ['confirmed', 'pending', 'conflict'].includes(b.data.status));
  const conflicts = active.filter((b) => b.data.status === 'conflict');
  const upcoming = active.filter((b) => b.data.status !== 'conflict');
  const unread = notes.filter((n) => !n.data.read);

  async function markAllRead() {
    if (!user) return;
    const batch = writeBatch(db);
    unread.forEach((n) => batch.update(doc(db, 'users', user.uid, 'notifications', n.id), { read: true }));
    await batch.commit();
  }

  const myTeamList = teams.filter((t) => teamIds.includes(t.id));

  return (
    <ClubLayout>
      <div className="spread">
        <div>
          <h1 className="display" style={{ fontSize: 32 }}>Hei, {(member?.name || user?.displayName || '').split(' ')[0]}</h1>
          <span className="muted">{myTeamList.length ? <>Lagleder for {myTeamList.map((t, i) => <span key={t.id}>{i > 0 && ', '}<Link to={`/c/${clubId}/lag/${t.id}`}>{t.data.name}</Link></span>)}</> : member?.role === 'admin' ? 'Baneansvarlig' : ''}</span>
        </div>
      </div>

      <PageIntro id="mine">
        <p>Dette er din side. Her ser du kommende bookinger og kamper for lagene dine, og varsler om endringer. Står en booking under «Må flyttes», kolliderer den med en kamp fra fotball.no. Trykk «Finn ny tid» for å flytte den.</p>
        <p>Bruker dere ikke banen likevel, trykker du «Vi bruker ikke banen», så kan andre lag booke tiden. Her velger du også hvilke varsler du vil ha, og du kan abonnere på lagets kalender på mobilen.</p>
      </PageIntro>
      <div className="cal-layout">
        <div className="cal-main stack" style={{ gap: 18 }}>
          {conflicts.length > 0 && (
            <div className="card warn">
              <h2>Må flyttes</h2>
              {conflicts.map((b) => <BookingPanel key={b.id} id={b.id} booking={b.data} />)}
            </div>
          )}

          <div className="card">
            <h2>Kommende bookinger</h2>
            {bookings === null ? <Spinner /> : upcoming.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>{teamIds.length ? 'Ingen kommende bookinger.' : 'Du er ikke lagleder for noe lag ennå.'}</p>
            ) : (
              <ul className="list">
                {upcoming.slice(0, 60).map((b) => {
                  const d = b.data;
                  const f = fieldById.get(d.fieldId);
                  const isOpen = open === b.id;
                  return (
                    <li key={b.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <button className="ghost" style={{ justifyContent: 'flex-start', padding: 0, minHeight: 0, textAlign: 'left', fontWeight: 400 }} onClick={() => setOpen(isOpen ? null : b.id)} aria-expanded={isOpen}>
                        <div className="datebox"><span>{WEEKDAY_SHORT[weekdayOf(d.day)]}</span><strong>{parseDay(d.day).day}</strong></div>
                        <div className="grow" style={{ display: 'flex', flexDirection: 'column' }}>
                          <strong style={{ fontSize: 15 }}>{d.kind === 'match' ? `Kamp: ${d.title}` : `${teamById.get(d.teamId ?? '')?.name ?? d.title} · ${d.kind === 'event' ? 'arrangement' : 'trening'}`}</strong>
                          <span className="small muted">{formatRange(d.start, d.end)} · {f ? `${f.name}, ${partsLabelLower(f.parts, d.parts)}` : ''}{d.lockerRooms?.length ? ` · garderobe ${d.lockerRooms.join('/')}` : ''}</span>
                        </div>
                        {d.kind === 'match' && <span className="pill match">Kamp</span>}
                        {d.status === 'pending' && <span className="pill pending">Venter</span>}
                      </button>
                      {isOpen && <div style={{ marginTop: 10 }}><BookingPanel id={b.id} booking={d} onClose={() => setOpen(null)} /></div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <aside>
          <div className="card">
            <div className="spread">
              <h2>Varsler</h2>
              {unread.length > 0 && <button className="small ghost" onClick={markAllRead}>Merk alle som lest</button>}
            </div>
            {notes.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen varsler ennå.</p> : (
              <ul className="list">
                {notes.slice(0, 20).map((n) => (
                  <li key={n.id} style={{ alignItems: 'flex-start' }}>
                    <div className="grow stack" style={{ gap: 2 }}>
                      <strong style={{ fontSize: 15 }}>
                        {!n.data.read && <span className="badge-dot" aria-label="Ny" style={{ minWidth: 10, height: 10, padding: 0, margin: '0 8px 1px 0' }} />}
                        {n.data.title}
                      </strong>
                      <span className="small" style={{ whiteSpace: 'pre-line', color: 'var(--ink-2)' }}>{n.data.body}</span>
                      <span className="small muted">{ago(n.data.createdAt)}</span>
                    </div>
                    {!n.data.read && user && (
                      <button className="small ghost" onClick={() => updateDoc(doc(db, 'users', user.uid, 'notifications', n.id), { read: true })}>Lest</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2>Innstillinger for varsler</h2>
            {canPush ? (
              perm === 'granted' ? <p className="small muted" style={{ margin: 0 }}>Push-varsler er slått på for denne enheten.</p> : (
                <button className="primary" onClick={async () => {
                  try { await enablePush(user!.uid); setPerm(pushPermission()); toast('Push-varsler er slått på'); } catch (e) { toast(errorText(e)); }
                }}>Slå på push-varsler</button>
              )
            ) : (
              <p className="small muted" style={{ margin: 0 }}>Push-varsler er ikke tilgjengelig her. På iPhone: legg appen til på hjemskjermen først (Del → Legg til på Hjem-skjerm).</p>
            )}
            <label className="check">
              <input type="checkbox" checked={userDoc?.emailNotifications !== false} onChange={async (e) => {
                if (!user) return;
                try { await updateDoc(doc(db, 'users', user.uid), { emailNotifications: e.target.checked }); } catch (err) { toast(errorText(err)); }
              }} />
              E-post ved viktige endringer
            </label>
          </div>

          <div className="card">
            <h2>Abonner i egen kalender</h2>
            <CalendarLinks />
          </div>
        </aside>
      </div>
    </ClubLayout>
  );
}
