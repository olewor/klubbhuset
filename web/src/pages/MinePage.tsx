import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { collection, doc, onSnapshot, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { useAuth } from '../auth';
import { colorVars, useClub } from '../club';
import { useDugnadSignups, useDugnads, useNotifications, useTeamBookings, useTodayStart, useTrainingRounds, useWish } from '../hooks';
import { DugnadView } from '../components/DugnadView';
import { hasSignup } from '@shared/dugnad';
import { keyState, type ClubKey } from '@shared/keys';
import { TrialList } from '../components/TrialList';
import type { Booking, Dugnad, DugnadSignup } from '@shared/model';
import type { WithId } from '../club';
import { PageIntro } from '../components/PageIntro';
import { ClubLayout } from '../components/Layout';
import { BookingPanel } from '../components/BookingPanel';
import { RefereeCard } from '../components/RefereeCard';
import { Spinner, useToast } from '../components/ui';
import { CalendarLinks } from './CalendarPage';
import { db, errorText } from '../firebase';
import { enablePush, pushAvailable, pushPermission } from '../push';
import { parseDay, WEEKDAY_SHORT, weekdayOf, formatRange, osloDay, addDays, isoWeek, weekStart, formatDayShort } from '@shared/time';
import { partsLabelLower } from '@shared/slots';
import { titleText } from '@shared/teamRoles';
import { groupTeams } from '../components/TeamOptions';
import { useRun } from '../useRun';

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
  const { clubId, member, teams, teamColor } = useClub();
  const toast = useToast();
  const today = useTodayStart();
  const todayDay = osloDay(today);
  const [params, setParams] = useSearchParams();
  const allMine = member?.teamIds ?? [];
  // Har man flere lag, vises alt samlet. «lag» i adressen viser bare ett av dem.
  const only = allMine.includes(params.get('lag') ?? '') ? params.get('lag')! : '';
  const setOnly = (t: string) => { const p = new URLSearchParams(params); if (t) p.set('lag', t); else p.delete('lag'); setParams(p, { replace: true }); };
  const teamIds = only ? [only] : allMine;
  // Bookinger fra de siste 14 dagene tas med, så laget kan melde fra om tider de ikke brukte.
  const bookings = useTeamBookings(clubId, allMine, today - 14 * 86400000)?.filter((b) => !only || b.data.teamId === only) ?? null;
  // Dugnader fra de siste 30 dagene, så lagleder kan registrere oppmøte etterpå.
  const since = addDays(todayDay, -30);
  const allDugnads = useDugnads(clubId, since, allMine, allMine.length > 0)?.filter((d) => d.data.teamIds.some((t) => teamIds.includes(t))) ?? null;
  const dugnads = allDugnads?.filter((d) => d.data.day >= todayDay) ?? null;
  const recent = (allDugnads ?? []).filter((d) => d.data.day < todayDay && hasSignup(d.data)).reverse();
  const signups = useDugnadSignups(clubId, { teamIds: allMine, fromDay: since }, allMine.length > 0);
  const notes = useNotifications(user?.uid).filter((n) => n.data.clubId === clubId);
  const [open, setOpen] = useState<string | null>(null);
  const [canPush, setCanPush] = useState(false);
  const [perm, setPerm] = useState(pushPermission());

  useEffect(() => { pushAvailable().then(setCanPush); }, []);

  const active = (bookings ?? []).filter((b) => ['confirmed', 'pending', 'conflict'].includes(b.data.status));
  const conflicts = active.filter((b) => b.data.status === 'conflict');
  const now = Date.now();
  const upcoming = active.filter((b) => b.data.status !== 'conflict' && b.data.end > now);
  const past = active.filter((b) => b.data.status === 'confirmed' && b.data.end <= now && b.data.kind !== 'match').reverse();
  const unread = notes.filter((n) => !n.data.read);

  async function markAllRead() {
    if (!user) return;
    const batch = writeBatch(db);
    unread.forEach((n) => batch.update(doc(db, 'users', user.uid, 'notifications', n.id), { read: true }));
    await batch.commit();
  }

  const myTeamList = teams.filter((t) => allMine.includes(t.id));
  // Lenke til kalenderen for laget (eller hvert lag når flere er vist).
  const calTeams = myTeamList.filter((t) => !only || t.id === only);

  return (
    <ClubLayout>
      <div className="spread">
        <div>
          <h1 className="display" style={{ fontSize: 32 }}>Hei, {(member?.name || user?.displayName || '').split(' ')[0]}</h1>
          <span className="muted">{myTeamList.length ? <>{member?.role === 'admin' ? 'Baneansvarlig. Følger' : `${titleText(member?.titles)} for`} {myTeamList.map((t, i) => <span key={t.id}>{i > 0 && ', '}<Link to={`/c/${clubId}/lag/${t.id}`}>{t.data.name}</Link></span>)}</> : member?.role === 'admin' ? 'Baneansvarlig' : ''}</span>
        </div>
      </div>

      {member?.role === 'leader' && myTeamList.length > 0 && (
        <PageIntro id="mine-start">
          <p><strong>Slik kommer du i gang som lagleder</strong></p>
          <ol className="start-steps">
            <li><Link to={`/c/${clubId}/book`}>Book bane</Link> for en trening, én gang eller hver uke. Du ser med en gang om tiden er ledig.</li>
            <li>Se <Link to={`/c/${clubId}/lag/${myTeamList[0].id}`}>lagsiden</Link>. Der står faste tider, kamper og dugnader. Legg inn info til foreldrene og del lenken.</li>
            <li>Velg varsler lenger ned på denne siden, så får du beskjed hvis en kamp kolliderer med treningen.</li>
            <li>Legg lagets kalender inn på mobilen med «Abonner i egen kalender».</li>
          </ol>
          <p className="small muted">Trykk «Hjelp» øverst hvis du lurer på noe.</p>
        </PageIntro>
      )}
      <PageIntro id="mine">
        <p>Dette er din side. Her ser du kommende bookinger, kamper og dugnader for lagene dine, og varsler om endringer. Har du flere lag, ser du alt samlet, og kan velge ett lag øverst. Står en booking under «Må flyttes», kolliderer den med en kamp fra fotball.no. Trykk «Finn ny tid» for å flytte den.</p>
        <p>Bruker dere ikke banen likevel, trykker du «Vi bruker ikke banen», så kan andre lag booke tiden. Her velger du også hvilke varsler du vil ha, og du kan abonnere på lagets kalender på mobilen.</p>
      </PageIntro>
      {member?.role === 'admin' && <FollowTeams />}
      {myTeamList.length > 1 && (
        <div className="team-filter" role="group" aria-label="Vis lag">
          <button type="button" aria-pressed={!only} onClick={() => setOnly('')}>Alle lagene mine</button>
          {myTeamList.map((t) => (
            <button type="button" key={t.id} aria-pressed={only === t.id} className={teamColor(t.id) ? 'grp' : ''} style={colorVars(teamColor(t.id))} onClick={() => setOnly(only === t.id ? '' : t.id)}>{t.data.name}</button>
          ))}
        </div>
      )}
      <div className="cal-layout">
        <div className="cal-main stack" style={{ gap: 18 }}>
          {conflicts.length > 0 && (
            <div className="card warn">
              <h2>Må flyttes</h2>
              {conflicts.map((b) => <BookingPanel key={b.id} id={b.id} booking={b.data} />)}
            </div>
          )}

          <WishRounds teamIds={teamIds} />

          <MyKeys />
          {user && <TrialList uid={user.uid} />}

          {dugnads && dugnads.length > 0 && (
            <div className="card">
              <h2>Dugnader</h2>
              <p className="small muted" style={{ margin: 0 }}>Del lagsiden med foreldrene, så kan de melde seg på oppgavene uten å logge inn. Du ser hvem som har meldt seg på.</p>
              <DugnadList list={dugnads} teamIds={teamIds} signups={signups} />
            </div>
          )}
          {recent.length > 0 && (
            <div className="card">
              <h2>Registrer oppmøte</h2>
              <p className="small muted" style={{ margin: 0 }}>Dugnader de siste 30 dagene. Kryss av for dem som møtte, og legg til dem som kom uten å ha meldt seg på.</p>
              <DugnadList list={recent} teamIds={teamIds} signups={signups} />
            </div>
          )}

          <div className="card">
            <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h2>Kommende bookinger</h2>
              {calTeams.length > 0 && (
                <span className="row small" style={{ gap: 10, flexWrap: 'wrap' }}>
                  {calTeams.map((t) => (
                    <Link key={t.id} className="btn small" to={`/c/${clubId}?visning=uke&etter=lag&lag=${t.id}`}>
                      {calTeams.length > 1 ? `Kalender ${t.data.name}` : 'Vis i kalender'}
                    </Link>
                  ))}
                </span>
              )}
            </div>
            {bookings === null ? <Spinner /> : upcoming.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>{allMine.length ? 'Ingen kommende bookinger.' : member?.role === 'admin' ? 'Du følger ingen lag ennå. Trykk «Velg lag» over.' : 'Du er ikke lagt til på noe lag ennå. Be baneansvarlig i klubben legge deg til.'}</p>
            ) : (
              <BookingList list={upcoming.slice(0, 60)} open={open} setOpen={setOpen} weeks />
            )}
          </div>

          {past.length > 0 && (
            <div className="card">
              <h2>Siste 14 dager</h2>
              <p className="small muted" style={{ margin: 0 }}>Ble en tid ikke brukt likevel? Åpne den og trykk «Vi brukte ikke tiden». Da telles den ikke med i banebruken.</p>
              <BookingList list={past} open={open} setOpen={setOpen} />
            </div>
          )}
        </div>

        <aside>
          {allMine.length > 0 && <RefereeCard teamIds={allMine} />}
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
                        {/* Eldre påminnelser het bare «I morgen», uten dato. */}
                        {n.data.title === 'I morgen' && Date.now() - n.data.createdAt > 36 * 3600000 ? `Påminnelse ${formatDayShort(osloDay(n.data.createdAt + 86400000))}` : n.data.title}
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

/** «Uke 50 · denne uka» for overskriftene i listen. */
function weekLabel(day: string, today: string) {
  const w = weekStart(day), now = weekStart(today);
  const rel = w === now ? ' · denne uka' : w === addDays(now, 7) ? ' · neste uke' : '';
  return `Uke ${isoWeek(day)}${rel}`;
}

function BookingList({ list, open, setOpen, weeks }: { list: WithId<Booking>[]; open: string | null; setOpen: (id: string | null) => void; weeks?: boolean }) {
  const { fieldById, teamById, teamColor } = useClub();
  const today = osloDay(Date.now());
  return (
    <ul className="list">
      {list.map((b, i) => {
        const d = b.data;
        const head = weeks && (i === 0 || weekStart(list[i - 1].data.day) !== weekStart(d.day))
          ? <li key={`w-${d.day}`} className="week-head"><span>{weekLabel(d.day, today)}</span></li> : null;
        return [head, renderBooking(b)];
      })}
    </ul>
  );

  function renderBooking(b: WithId<Booking>) {
        const d = b.data;
        const f = fieldById.get(d.fieldId);
        const isOpen = open === b.id;
        return (
          <li key={b.id} className={teamColor(d.teamId) ? 'team-row' : ''} style={{ flexDirection: 'column', alignItems: 'stretch', ...colorVars(teamColor(d.teamId)) }}>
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
  }
}

function DugnadList({ list, teamIds, signups }: { list: WithId<Dugnad>[]; teamIds: string[]; signups: WithId<DugnadSignup>[] | null }) {
  const { teamById } = useClub();
  return (
    <ul className="list">
      {list.map((d) => {
        const mineHere = d.data.teamIds.filter((t) => teamIds.includes(t));
        return (
          <li key={d.id} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
            <DugnadView d={d.data} id={d.id} teamId={mineHere.length === 1 ? mineHere[0] : undefined} signup
              signups={(signups ?? []).filter((x) => x.data.dugnadId === d.id && teamIds.includes(x.data.teamId))} />
            {mineHere.length > 1 && <span className="small muted">Gjelder {mineHere.map((t) => teamById.get(t)?.name).join(', ')}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Åpne runder med treningsønsker for lagene mine. */
function WishRounds({ teamIds }: { teamIds: string[] }) {
  const { clubId, teams } = useClub();
  const rounds = (useTrainingRounds(clubId, teamIds.length > 0) ?? []).filter((r) => r.data.status !== 'closed' && r.data.teamIds.some((t) => teamIds.includes(t)));
  const todayDay = osloDay(useTodayStart());
  // Ferdige runder vises bare til perioden starter.
  const shown = rounds.filter((r) => r.data.status === 'open' || r.data.from >= todayDay);
  if (shown.length === 0) return null;
  return (
    <div className="card">
      <h2>Treningstider</h2>
      {shown.map((r) => (
        <div key={r.id} className="stack" style={{ gap: 6 }}>
          <div className="spread">
            <strong>{r.data.title}</strong>
            {r.data.status === 'open' ? <span className="pill pending">Frist {formatDayShort(r.data.deadline)}</span> : <span className="pill date">Fordelt</span>}
          </div>
          <ul className="plain">
            {teams.filter((t) => teamIds.includes(t.id) && r.data.teamIds.includes(t.id)).map((t) => (
              <WishStatus key={t.id} roundId={r.id} teamId={t.id} teamName={t.data.name} open={r.data.status === 'open'} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function WishStatus({ roundId, teamId, teamName, open }: { roundId: string; teamId: string; teamName: string; open: boolean }) {
  const { clubId } = useClub();
  const w = useWish(clubId, roundId, teamId);
  const to = `/c/${clubId}/onsker/${roundId}?lag=${teamId}`;
  return (
    <li className="spread">
      <span>{teamName}: {w === undefined ? '…' : open ? (w ? <span className="muted">ønsker sendt</span> : <strong>ikke sendt</strong>) : 'se tildelte tider'}</span>
      <Link className={`btn small${open && w === null ? ' primary' : ''}`} to={to}>{open ? (w ? 'Endre ønsker' : 'Send ønsker') : 'Vis'}</Link>
    </li>
  );
}

/** Nøkler brukeren har fått utlevert (Admin → Nøkler). */
function MyKeys() {
  const { clubId } = useClub();
  const { user } = useAuth();
  const [keys, setKeys] = useState<ClubKey[]>([]);
  useEffect(() => {
    if (!user) return;
    return onSnapshot(query(collection(db, 'clubs', clubId, 'keys'), where('holderUid', '==', user.uid), where('returnedDay', '==', null)),
      (s) => setKeys(s.docs.map((d) => d.data() as ClubKey)), () => setKeys([]));
  }, [clubId, user]);
  if (keys.length === 0) return null;
  const today = osloDay(Date.now());
  return (
    <div className="card">
      <h2>Nøkler du har</h2>
      <ul className="list">
        {keys.map((k, i) => (
          <li key={i} className="spread">
            <span><strong>{k.label}</strong>{k.code ? <span className="muted"> · nr. {k.code}</span> : null}</span>
            <span className={`small ${keyState(k, today) === 'overdue' ? '' : 'muted'}`}>{k.dueDay ? `Lever innen ${formatDayShort(k.dueDay)}` : `Fra ${formatDayShort(k.issuedDay)}`}</span>
          </li>
        ))}
      </ul>
      <p className="small muted" style={{ margin: 0 }}>Lever nøklene til baneansvarlig når du ikke trenger dem lenger.</p>
    </div>
  );
}

/** Baneansvarlig velger selv hvilke lag som vises på Min side. (For lagledere styrer lagene tilgangen, så det gjør baneansvarlig.) */
function FollowTeams() {
  const { clubId, member, teams } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const mine = member?.teamIds ?? [];
  if (!user || !member) return null;
  const toggle = (id: string) => run(() => updateDoc(doc(db, 'clubs', clubId, 'members', user.uid), { teamIds: mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id] }));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="spread">
        <h2>Lag du følger</h2>
        <button className="small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Ferdig' : 'Velg lag'}</button>
      </div>
      {open ? (
        <div className="stack" style={{ gap: 8 }}>
          {groupTeams(teams.filter((t) => t.data.active)).map((g) => (
            <div key={g.group || '-'} className="stack" style={{ gap: 4 }}>
              {g.group && <span className="small muted">{g.group}</span>}
              <div className="row" style={{ gap: 6 }}>
                {g.teams.map((t) => (
                  <button key={t.id} type="button" className="small" disabled={busy} aria-pressed={mine.includes(t.id)}
                    style={mine.includes(t.id) ? { background: 'var(--brand)', color: '#fff', borderColor: 'var(--brand)' } : undefined}
                    onClick={() => toggle(t.id)}>{t.data.name}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>{mine.length ? 'Bookinger, kamper og dugnader for disse lagene vises under.' : 'Velg lagene du vil se bookinger, kamper og dugnader for her.'}</p>
      )}
    </div>
  );
}
