import { Fragment, ReactNode, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { useAuth } from '../auth';
import { colorVars, useClub } from '../club';
import { useDugnadSignups, useDugnads, useTeamBookings, useTeamPage, useTodayStart } from '../hooks';
import { DugnadView, dugnadTime } from '../components/DugnadView';
import { SalesPanel } from '../components/SalesPanel';
import { DugnadForm, emptyDraft, toDraft } from './DugnadAdmin';
import { shopIsOpen } from '@shared/dugnadShop';
import { ClubLayout } from '../components/Layout';
import { PageIntro } from '../components/PageIntro';
import { Roster } from '../components/Roster';
import { RefereeCard } from '../components/RefereeCard';
import { TeamSponsors } from '../components/Sponsors';
import { Carpool } from '../components/Carpool';
import { TeamStaff } from '../components/TeamStaff';
import { groupTeams } from '../components/TeamOptions';
import { Icon, Spinner, useToast } from '../components/ui';
import { db, errorText } from '../firebase';
import type { TeamDate, TeamSection, TeamSectionKind, TeamPage as TeamPageDoc } from '@shared/model';
import { TEAM_PAGE_MAX_SECTIONS } from '@shared/model';
import { addDays, formatDayShort, formatRange, osloDay, WEEKDAY_NAMES } from '@shared/time';
import { partsLabelLower } from '@shared/slots';
import { weeklySchedule } from '@shared/schedule';

/* ---------- Oversikt over alle lag ---------- */

export function TeamsPage() {
  const { clubId, teams, member, teamColor, teamGroupColors } = useClub();
  const active = teams.filter((t) => t.data.active);
  const mine = active.filter((t) => member?.teamIds.includes(t.id));
  const card = (t: (typeof active)[number]) => (
    <Link key={t.id} className={`team-card${teamColor(t.id) ? ' grp' : ''}`} style={colorVars(teamColor(t.id))} to={`/c/${clubId}/lag/${t.id}`}>
      <span>{t.data.name}</span>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    </Link>
  );
  return (
    <ClubLayout>
      <h1 className="display" style={{ fontSize: 34 }}>Lag</h1>
      <PageIntro id="lag">
        <p>Alle lagene i klubben. Hvert lag har sin egen side med faste treningstider, kommende treninger og kamper, og datoer som dugnader og foreldremøter. Del gjerne lenken til lagsiden med spillere og foreldre.</p>
      </PageIntro>
      {active.length === 0 && <div className="card">Ingen lag er lagt inn ennå.</div>}
      {mine.length > 0 && (
        <section className="team-group">
          <h2>Dine lag</h2>
          <div className="team-grid">{mine.map(card)}</div>
        </section>
      )}
      {groupTeams(active).map((g) => (
        <section key={g.group || '-'} className={`team-group${teamGroupColors.get(g.group) ? ' grp' : ''}`} style={colorVars(teamGroupColors.get(g.group))}>
          {(g.group || mine.length > 0) && <h2>{g.group || 'Andre lag'}</h2>}
          <div className="team-grid">{g.teams.map(card)}</div>
        </section>
      ))}
    </ClubLayout>
  );
}

/* ---------- Lagsiden ---------- */

const KIND_NAMES: Record<TeamSectionKind, string> = { text: 'Tekst', links: 'Lenker', dates: 'Datoer' };

/** Seksjoner fra offentlig og intern del, i rekkefølgen de ble lagret i. */
function mergeSections(...pages: (TeamPageDoc | null | undefined)[]): TeamSection[] {
  return pages.flatMap((p) => p?.sections ?? [])
    .filter((s) => s.kind in KIND_NAMES)
    .sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
}

export function TeamPage() {
  const { teamId = '' } = useParams();
  const { clubId, club, teamById, fieldById, member, isAdmin, loading } = useClub();
  const toast = useToast();
  const team = teamById.get(teamId);
  const canEdit = !!member && (isAdmin || member.teamIds.includes(teamId));
  const todayStart = useTodayStart();
  const today = osloDay(todayStart);
  const bookings = useTeamBookings(clubId, team ? [teamId] : [], todayStart);
  const page = useTeamPage(clubId, teamId, !!member);
  const dugnads = useDugnads(clubId, today, teamId, !!team);
  // Lagleder og baneansvarlig ser hvem som har meldt seg på.
  const signups = useDugnadSignups(clubId, { teamIds: [teamId], fromDay: today }, canEdit && !!dugnads?.length);
  const [editing, setEditing] = useState(false);
  const [dugnadEdit, setDugnadEdit] = useState<{ key: number; id?: string; draft: ReturnType<typeof emptyDraft> } | null>(null);

  const sections = useMemo(() => mergeSections(page.pub, page.internal), [page.pub, page.internal]);
  const active = useMemo(() => (bookings ?? []).filter((b) => b.data.status === 'confirmed' || b.data.status === 'pending' || (canEdit && b.data.status === 'conflict')), [bookings, canEdit]);
  const weekly = useMemo(() => weeklySchedule(active.map((b) => b.data)), [active]);
  const matches = active.filter((b) => b.data.kind === 'match');

  // Kommende 14 dager: bookinger og datoer fra lagsiden (f.eks. dugnad), i tidsrekkefølge.
  const upcoming = useMemo(() => {
    const last = addDays(today, 14);
    const items: { key: string; day: string; time: string; title: string; tag: string; tagClass: string; where: string; note?: string }[] = [];
    for (const b of active) {
      if (b.data.day > last) continue;
      const f = fieldById.get(b.data.fieldId);
      items.push({
        key: b.id, day: b.data.day, time: formatRange(b.data.start, b.data.end), title: b.data.title,
        tag: b.data.status === 'conflict' ? 'Må flyttes' : b.data.status === 'pending' ? 'Venter' : b.data.kind === 'match' ? 'Kamp' : b.data.kind === 'event' ? 'Arrangement' : 'Trening',
        tagClass: b.data.status === 'conflict' ? 'conflict' : b.data.status === 'pending' ? 'pending' : b.data.kind === 'match' ? 'match' : '',
        where: f ? `${f.name}${f.parts > 1 ? `, ${partsLabelLower(f.parts, b.data.parts)}` : ''}` : '',
      });
    }
    for (const d of dugnads ?? []) {
      if (d.data.day > last) continue;
      const n = d.data.perTeam?.[teamId];
      items.push({ key: `dugnad-${d.id}`, day: d.data.day, time: dugnadTime(d.data), title: d.data.title, tag: 'Dugnad', tagClass: 'date', where: d.data.place ?? '', note: n ? `${n} fra laget` : undefined });
    }
    for (const s of sections) {
      if (s.kind !== 'dates') continue;
      for (const [i, d] of (s.dates ?? []).entries()) {
        if (d.day < today || d.day > last) continue;
        items.push({ key: `${s.id}-${i}`, day: d.day, time: timeText(d), title: d.title, tag: s.title || 'Dato', tagClass: 'date', where: d.place ?? '', note: d.note });
      }
    }
    return items.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  }, [active, sections, today, fieldById, dugnads, teamId]);

  if (loading) return <ClubLayout><div className="card" style={{ alignItems: 'center' }}><Spinner /></div></ClubLayout>;
  if (!team) return <ClubLayout narrow><div className="card">Fant ikke laget. <Link to={`/c/${clubId}/lag`}>Se alle lag</Link></div></ClubLayout>;

  const icalUrl = `${location.origin}/ical/${clubId}/team/${teamId}.ics`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(icalUrl); toast('Kalenderlenken er kopiert'); } catch { toast('Kunne ikke kopiere. Lenken er: ' + icalUrl); }
  };

  return (
    <ClubLayout>
      <div className="spread">
        <div className="stack" style={{ gap: 2 }}>
          <Link to={`/c/${clubId}/lag`} className="small">← Alle lag</Link>
          <h1 className="display" style={{ fontSize: 34 }}>{team.name}</h1>
          {team.group && <span className="muted">{team.group}</span>}
        </div>
        <div className="row">
          {canEdit && !editing && <button onClick={() => setEditing(true)}>Rediger siden</button>}
          {canEdit && <Link className="btn primary" to={`/c/${clubId}/book?team=${teamId}`}><Icon.plus />Book bane</Link>}
        </div>
      </div>
      <PageIntro id="lagside">
        <p>Lagsiden samler alt for laget: faste treningstider, treninger og kamper de neste to ukene, og datoer som dugnader og foreldremøter. {canEdit
          ? 'Som lagleder legger du til informasjon med «Rediger siden». For hver del velger du om den er offentlig eller bare for innloggede i klubben.'
          : 'Del gjerne lenken med spillere og foreldre.'}</p>
      </PageIntro>

      {editing ? (
        <TeamPageEditor clubId={clubId} teamId={teamId} initial={sections} onDone={() => setEditing(false)} />
      ) : (
        <div className="cal-layout">
          <div className="cal-main stack" style={{ gap: 18 }}>
            <div className="card">
              <h2>Faste treningstider</h2>
              {bookings === null ? <Spinner /> : weekly.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>Ingen faste treningstider er booket.{canEdit && ' Book en ukentlig serie med «Book bane» og «Gjenta hver uke».'}</p>
              ) : (
                <ul className="list">
                  {weekly.map((w) => {
                    const f = fieldById.get(w.fieldId);
                    return (
                      <li key={w.seriesId} className="sched">
                        <strong className="sched-day">{WEEKDAY_NAMES[w.weekday].replace(/^./, (c) => c.toUpperCase())}</strong>
                        <span className="sched-time">{w.from}–{w.to}</span>
                        <span className="grow">{f?.name ?? 'Ukjent bane'}{f && f.parts > 1 ? `, ${partsLabelLower(f.parts, w.parts)}` : ''}{w.pending && <span className="pill pending" style={{ marginLeft: 8 }}>Venter</span>}</span>
                        <span className="small muted">til {formatDayShort(w.lastDay)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="card">
              <h2>De neste to ukene</h2>
              {bookings === null ? <Spinner /> : upcoming.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>Ingenting de neste 14 dagene.</p>
              ) : (
                <ul className="list">
                  {upcoming.map((u, i) => (
                    <li key={u.key} className="upc">
                      <span className="upc-day">{i === 0 || upcoming[i - 1].day !== u.day ? formatDayShort(u.day) : ''}</span>
                      <span className="upc-time">{u.time}</span>
                      <span className="grow stack" style={{ gap: 2 }}>
                        <span><span className={`pill ${u.tagClass}`}>{u.tag}</span> <strong>{u.title}</strong></span>
                        {(u.where || u.note) && <span className="small muted">{[u.where, u.note].filter(Boolean).join(' · ')}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {dugnadEdit && (
              <DugnadForm key={dugnadEdit.key} id={dugnadEdit.id} initial={dugnadEdit.draft} onDone={() => setDugnadEdit(null)} />
            )}
            {((dugnads && dugnads.length > 0) || canEdit) && !dugnadEdit && (
              <div className="card">
                <div className="spread">
                  <h2>Dugnader</h2>
                  {canEdit && (
                    <button className="small primary" onClick={() => setDugnadEdit({ key: Date.now(), draft: emptyDraft('sale', addDays(today, 14), teamId) })}>+ Ny dugnad</button>
                  )}
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {canEdit
                    ? 'Dugnader fra klubben, og dugnader laget legger inn selv, for eksempel et salg med egen bestillingsside. Foreldre melder seg på uten å logge inn.'
                    : 'Foreldre kan melde seg på oppgavene her, uten å logge inn.'}
                </p>
                {dugnads && dugnads.length > 0 ? (
                  <ul className="list">
                    {dugnads.map((d) => (
                      <li key={d.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                        <DugnadView d={d.data} id={d.id} teamId={teamId} signup signups={canEdit ? signups?.filter((x) => x.data.dugnadId === d.id) : undefined} />
                        {!canEdit && d.data.shop && d.data.teamIds.length === 1 && shopIsOpen(d.data, today) && (
                          <div><Link className="btn small primary" to={`/c/${clubId}/salg/${d.id}`}>Bestill</Link></div>
                        )}
                        {canEdit && d.data.ownerTeamId === teamId && (
                          <div className="row">
                            <button className="small" onClick={() => setDugnadEdit({ key: Date.now(), id: d.id, draft: toDraft(d.data) })}>Endre</button>
                            <button className="small danger" onClick={() => {
                              if (confirm(`Slette «${d.data.title}»?`)) void deleteDoc(doc(db, 'clubs', clubId, 'dugnads', d.id)).catch((e) => toast(errorText(e)));
                            }}>Slett</button>
                          </div>
                        )}
                        {canEdit && d.data.shop && <SalesPanel clubId={clubId} dugnadId={d.id} d={d.data} teamId={teamId} />}
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted" style={{ margin: 0 }}>Ingen kommende dugnader.</p>}
              </div>
            )}

            {club?.carpool?.enabled !== false && <Carpool clubId={clubId} teamId={teamId} canEdit={canEdit} />}

            {sections.map((s) => <SectionView key={s.id} section={s} today={today} />)}
            {page.loading ? null : sections.length === 0 && canEdit && (
              <div className="card">
                <h2>Mer informasjon</h2>
                <p className="small muted" style={{ margin: 0 }}>Legg inn informasjon om laget, dugnadsdatoer, foreldremøter og nyttige lenker.</p>
                <div><button className="primary" onClick={() => setEditing(true)}>Legg til informasjon</button></div>
              </div>
            )}
            {canEdit && <Roster teamId={teamId} />}
          </div>

          <aside>
            {member && <TeamStaff teamId={teamId} />}
            {canEdit && <RefereeCard teamIds={[teamId]} />}
            <div className="card">
              <h2>Hjemmekamper</h2>
              {matches.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen kommende hjemmekamper.</p> : (
                <ul className="list">
                  {matches.slice(0, 6).map((m) => (
                    <li key={m.id} className="stack" style={{ gap: 2, alignItems: 'flex-start' }}>
                      <strong>{m.data.title}</strong>
                      <span className="small muted">{formatDayShort(m.data.day)} · {formatRange(m.data.start, m.data.end)} · {fieldById.get(m.data.fieldId)?.name ?? ''}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="small muted" style={{ margin: 0 }}>Hjemmekamper på klubbens baner hentes fra fotball.no. Bortekamper står i lagets terminliste der.</p>
            </div>
            <div className="card">
              <h2>Kalender på mobilen</h2>
              <p className="small muted" style={{ margin: 0 }}>Abonner på lagets treninger og kamper i Google-, Outlook- eller iPhone-kalenderen. Endringer kommer automatisk.</p>
              <div className="row">
                <button className="small" onClick={copy}>Kopier lenke</button>
                <a className="btn small" href={icalUrl.replace(/^https?:/, 'webcal:')}>Åpne i kalender</a>
              </div>
            </div>
          </aside>
        </div>
      )}
      <TeamSponsors clubId={clubId} teamId={teamId} teamName={team.name} />
      {club?.suggestionBox?.enabled && (
        <p className="small muted" style={{ textAlign: 'center' }}>Har du et forslag til klubben? <Link to={`/c/${clubId}/forslag`}>Bruk forslagskassen</Link></p>
      )}
    </ClubLayout>
  );
}

function timeText(d: TeamDate) {
  return d.from ? (d.to ? `${d.from}–${d.to}` : `kl. ${d.from}`) : '';
}

/** Ren tekst: tom linje gir nytt avsnitt, linjeskift beholdes, og nettadresser blir lenker. */
function RichText({ text }: { text: string }) {
  const link = (line: string) => line.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer noopener">{part.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : part);
  return (
    <>
      {text.trim().split(/\n\s*\n/).map((p, i) => (
        <p key={i} style={{ margin: 0 }}>
          {p.split('\n').map((l, j) => <Fragment key={j}>{j > 0 && <br />}{link(l)}</Fragment>)}
        </p>
      ))}
    </>
  );
}

function SectionView({ section: s, today }: { section: TeamSection; today: string }) {
  const [showPast, setShowPast] = useState(false);
  let body: ReactNode = null;
  if (s.kind === 'text') {
    if (!s.body?.trim()) return null;
    body = <div className="stack" style={{ gap: 10 }}><RichText text={s.body} /></div>;
  }
  if (s.kind === 'links') {
    const links = (s.links ?? []).filter((l) => l.url);
    if (!links.length) return null;
    body = <ul className="list">{links.map((l, i) => <li key={i}><a href={l.url} target="_blank" rel="noreferrer noopener">{l.label || l.url}</a></li>)}</ul>;
  }
  if (s.kind === 'dates') {
    const all = [...(s.dates ?? [])].sort((a, b) => a.day.localeCompare(b.day) || (a.from ?? '').localeCompare(b.from ?? ''));
    const past = all.filter((d) => d.day < today);
    const shown = showPast ? all : all.filter((d) => d.day >= today);
    body = (
      <>
        {shown.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen kommende datoer.</p> : (
          <ul className="list">
            {shown.map((d, i) => (
              <li key={i} className={`upc${d.day < today ? ' past' : ''}`}>
                <span className="upc-day">{formatDayShort(d.day)}</span>
                <span className="upc-time">{timeText(d)}</span>
                <span className="grow stack" style={{ gap: 2 }}>
                  <strong>{d.title}</strong>
                  {(d.place || d.note) && <span className="small muted">{[d.place, d.note].filter(Boolean).join(' · ')}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {past.length > 0 && <button className="link-btn" onClick={() => setShowPast(!showPast)}>{showPast ? 'Skjul tidligere datoer' : `Vis tidligere datoer (${past.length})`}</button>}
      </>
    );
  }
  return (
    <div className="card">
      <div className="spread">
        <h2>{s.title}</h2>
        {s.visibility === 'internal' && <span className="pill">Bare for innloggede</span>}
      </div>
      {body}
    </div>
  );
}

/* ---------- Redigering ---------- */

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const blank = (kind: TeamSectionKind, title = ''): TeamSection => ({
  id: newId(), kind, visibility: 'public',
  title: title || (kind === 'dates' ? 'Dugnader' : kind === 'links' ? 'Nyttige lenker' : 'Om laget'),
  ...(kind === 'text' ? { body: '' } : kind === 'links' ? { links: [{ label: '', url: '' }] } : { dates: [{ day: '', title: '' }] }),
});

const SUGGESTIONS = (): TeamSection[] => [
  blank('text', 'Om laget'),
  blank('dates', 'Dugnader'),
  { ...blank('dates', 'Foreldremøter og arrangementer') },
  blank('links', 'Nyttige lenker'),
  { ...blank('text', 'Internt for trenere og lagledere'), visibility: 'internal' },
];

/** Fjerner tomme rader og sjekker det som er fylt inn. Gir feilmeldinger per seksjon. */
function clean(sections: TeamSection[]): { sections: TeamSection[]; errors: string[] } {
  const errors: string[] = [];
  const out = sections.map((s, pos): TeamSection => {
    const name = s.title.trim() || KIND_NAMES[s.kind];
    if (!s.title.trim()) errors.push(`En seksjon (${KIND_NAMES[s.kind].toLowerCase()}) mangler overskrift.`);
    const base = { id: s.id, kind: s.kind, title: s.title.trim(), visibility: s.visibility, pos };
    if (s.kind === 'text') return { ...base, body: (s.body ?? '').trim() };
    if (s.kind === 'links') {
      const links = (s.links ?? []).map((l) => ({ label: l.label.trim(), url: l.url.trim() })).filter((l) => l.label || l.url);
      for (const l of links) if (!/^https?:\/\/\S+$/i.test(l.url)) errors.push(`«${name}»: lenken «${l.url || l.label}» må starte med https://.`);
      return { ...base, links };
    }
    const dates = (s.dates ?? []).map((d) => ({
      day: d.day, title: d.title.trim(),
      ...(d.from ? { from: d.from } : {}), ...(d.to ? { to: d.to } : {}),
      ...(d.place?.trim() ? { place: d.place.trim() } : {}), ...(d.note?.trim() ? { note: d.note.trim() } : {}),
    })).filter((d) => d.day || d.title);
    for (const d of dates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day)) errors.push(`«${name}»: «${d.title || 'en rad'}» mangler dato.`);
      if (!d.title) errors.push(`«${name}»: datoen ${d.day} mangler tittel.`);
      if (d.from && d.to && d.to <= d.from) errors.push(`«${name}»: «${d.title}» slutter før den starter.`);
    }
    return { ...base, dates };
  });
  return { sections: out, errors };
}

function TeamPageEditor({ clubId, teamId, initial, onDone }: { clubId: string; teamId: string; initial: TeamSection[]; onDone: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<TeamSection[]>(() => structuredClone(initial));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const update = (i: number, s: Partial<TeamSection>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...s } : x)));
  const move = (i: number, d: number) => setList((l) => {
    const n = [...l];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    return n;
  });
  const remove = (i: number) => {
    if (!confirm(`Fjerne «${list[i].title || KIND_NAMES[list[i].kind]}»?`)) return;
    setList((l) => l.filter((_, j) => j !== i));
  };
  const add = (kind: TeamSectionKind) => setList((l) => [...l, blank(kind)]);

  const save = async () => {
    const c = clean(list);
    setErrors(c.errors);
    if (c.errors.length || !user) return;
    setBusy(true);
    try {
      const meta = { updatedAt: Date.now(), updatedBy: user.uid };
      await Promise.all([
        setDoc(doc(db, 'clubs', clubId, 'teamPages', teamId), { sections: c.sections.filter((s) => s.visibility === 'public'), ...meta }),
        setDoc(doc(db, 'clubs', clubId, 'teamPagesInternal', teamId), { sections: c.sections.filter((s) => s.visibility === 'internal'), ...meta }),
      ]);
      toast('Lagsiden er lagret');
      onDone();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="alert warn" role="note">
        <Icon.warn />
        <span>Offentlige deler kan leses av alle som har lenken. Ikke skriv inn telefonnumre, adresser eller annet om barn der. Bruk «Bare for innloggede» for intern informasjon.</span>
      </div>

      {list.length === 0 && (
        <div className="card">
          <h2>Tom side</h2>
          <p className="small muted" style={{ margin: 0 }}>Start med forslagene, eller legg til seksjoner selv nederst.</p>
          <div><button className="primary" onClick={() => setList(SUGGESTIONS())}>Start med forslag</button></div>
        </div>
      )}

      {list.map((s, i) => (
        <div className="card" key={s.id}>
          <div className="spread">
            <span className="pill">{KIND_NAMES[s.kind]}</span>
            <div className="row" style={{ gap: 6 }}>
              <button className="small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Flytt opp">↑</button>
              <button className="small" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Flytt ned">↓</button>
              <button className="small" onClick={() => remove(i)}>Fjern</button>
            </div>
          </div>
          <div className="grid-2">
            <label className="field">Overskrift<input value={s.title} onChange={(e) => update(i, { title: e.target.value })} /></label>
            <label className="field">Hvem kan se dette
              <select value={s.visibility} onChange={(e) => update(i, { visibility: e.target.value as TeamSection['visibility'] })}>
                <option value="public">Alle med lenken</option>
                <option value="internal">Bare for innloggede i klubben</option>
              </select>
            </label>
          </div>

          {s.kind === 'text' && (
            <label className="field">Tekst
              <textarea rows={6} value={s.body ?? ''} onChange={(e) => update(i, { body: e.target.value })} placeholder="Skriv om laget, treningene, utstyr eller annet. Tom linje gir nytt avsnitt, og nettadresser blir lenker." />
            </label>
          )}

          {s.kind === 'links' && (
            <div className="stack" style={{ gap: 8 }}>
              {(s.links ?? []).map((l, j) => (
                <div key={j} className="edit-row">
                  <input aria-label="Tekst på lenken" placeholder="Tekst, f.eks. Terminliste" value={l.label} onChange={(e) => update(i, { links: s.links!.map((x, k) => (k === j ? { ...x, label: e.target.value } : x)) })} />
                  <input aria-label="Nettadresse" placeholder="https://…" value={l.url} inputMode="url" onChange={(e) => update(i, { links: s.links!.map((x, k) => (k === j ? { ...x, url: e.target.value } : x)) })} />
                  <button className="small" aria-label="Fjern lenke" onClick={() => update(i, { links: s.links!.filter((_, k) => k !== j) })}>✕</button>
                </div>
              ))}
              <div><button className="small" onClick={() => update(i, { links: [...(s.links ?? []), { label: '', url: '' }] })}>+ Lenke</button></div>
            </div>
          )}

          {s.kind === 'dates' && (
            <div className="stack" style={{ gap: 10 }}>
              {(s.dates ?? []).map((d, j) => {
                const set = (p: Partial<TeamDate>) => update(i, { dates: s.dates!.map((x, k) => (k === j ? { ...x, ...p } : x)) });
                return (
                  <div key={j} className="date-edit">
                    <label className="field">Dato<input type="date" value={d.day} onChange={(e) => set({ day: e.target.value })} /></label>
                    <label className="field">Fra<input type="time" step={900} value={d.from ?? ''} onChange={(e) => set({ from: e.target.value })} /></label>
                    <label className="field">Til<input type="time" step={900} value={d.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></label>
                    <label className="field wide">Hva<input value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="F.eks. Kioskvakt, Loppemarked, Foreldremøte" /></label>
                    <label className="field">Sted<input value={d.place ?? ''} onChange={(e) => set({ place: e.target.value })} placeholder="Valgfritt" /></label>
                    <label className="field wide">Merknad<input value={d.note ?? ''} onChange={(e) => set({ note: e.target.value })} placeholder="Valgfritt, f.eks. «4 foreldre»" /></label>
                    <button className="small" onClick={() => update(i, { dates: s.dates!.filter((_, k) => k !== j) })}>Fjern dato</button>
                  </div>
                );
              })}
              <div><button className="small" onClick={() => update(i, { dates: [...(s.dates ?? []), { day: '', title: '' }] })}>+ Dato</button></div>
            </div>
          )}
        </div>
      ))}

      <div className="card">
        <div className="row">
          <span className="small muted">Legg til:</span>
          {(['text', 'dates', 'links'] as TeamSectionKind[]).map((k) => (
            <button key={k} className="small" disabled={list.length >= TEAM_PAGE_MAX_SECTIONS} onClick={() => add(k)}>+ {KIND_NAMES[k]}</button>
          ))}
        </div>
        {errors.length > 0 && (
          <div className="alert err" role="alert"><Icon.warn /><div>{errors.map((e, i) => <div key={i}>{e}</div>)}</div></div>
        )}
        <div className="row">
          <button className="primary" disabled={busy} onClick={save}>{busy ? 'Lagrer…' : 'Lagre'}</button>
          <button onClick={onDone} disabled={busy}>Avbryt</button>
        </div>
      </div>
    </div>
  );
}
