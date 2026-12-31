import { useEffect, useRef, useState, ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../auth';
import { colorVars, useClub, WithId } from '../club';
import { GROUP_PALETTE, type GroupColor } from '@shared/colors';
import { useBookingsByStatus, useTodayStart } from '../hooks';
import { ClubLayout } from '../components/Layout';
import { BookingPanel } from '../components/BookingPanel';
import { Icon, useToast } from '../components/ui';
import { logoFromFile } from '../logo';
import { PageIntro } from '../components/PageIntro';
import { useRun } from '../useRun';
import { DugnadAdmin } from './DugnadAdmin';
import { RentalAdmin } from './RentalAdmin';
import { UsageReport } from './UsageReport';
import { KeysAdmin } from './KeysAdmin';
import { SponsorsAdmin } from './SponsorsAdmin';
import { MunicipalReport } from './MunicipalReport';
import { TrialList } from '../components/TrialList';
import { ClubSuggestionsAdmin } from './ClubSuggestionsAdmin';
import { parseBirthYears } from '@shared/trial';
import { PlayersAdmin } from './PlayersAdmin';
import { RefereesAdmin } from './RefereesAdmin';
import { TrainingAdmin } from './TrainingAdmin';
import { PeopleImport } from './PeopleImport';
import { SubscriptionCard } from '../components/SubscriptionCard';
import { AiKeyCard } from '../components/AiKeyCard';
import { RentalEditor, cleanRental, rentalErrors } from '../components/RentalEditor';
import { groupTeams } from '../components/TeamOptions';
import { api } from '../api';
import { db } from '../firebase';
import type { BookingMode, Closure, Field, Invite, Member, PartCount, SyncStatus, Team } from '@shared/model';
import { atLocal, formatDayShort, osloDay, osloTime, addDays } from '@shared/time';
import { partsLabel, partsLabelLower } from '@shared/slots';
import { validateField, validateTeam } from '@shared/validate';
import { MAX_TEAM_ROLES, MAX_TITLES, teamRoles, titleText } from '@shared/teamRoles';

const INTROS: Record<string, string> = {
  oversikt: 'Det som trenger handling nå: forespørsler som venter på godkjenning, bookinger som må flyttes fordi en kamp er lagt på samme tid, og når kampene sist ble hentet fra fotball.no. Her finner du også adressen til infoskjermen i klubbhuset.',
  sperringer: 'Steng en bane eller en del av en bane i en periode, for eksempel for snø, vedlikehold eller vintersesong. Ingen kan booke den mens den er stengt, og lag som allerede har booket i perioden, får varsel.',
  baner: 'Banene, hallene og rommene klubben booker. Velg hvor mange deler hver bane kan deles i, og skriv inn navnet banen har i kampoppsettet på fotball.no, så havner hjemmekampene på riktig bane. Trykk på stjernen for å gjøre de mest brukte banene til favoritter. Favorittene vises i kalenderen og på infoskjermen, og står øverst når man booker. Her velger du også om eksterne lag kan søke om tid, og om lokalet kan leies ut, med prispakker. Utstyr og ressurser som minibuss, ballmaskin, telt og kioskvogn legges inn her og bookes som en bane.',
  lag: 'Lagene i klubben, gruppert som barn, ungdom og voksen. Lim inn kalenderlenken fra fotball.no, så hentes hjemmekampene automatisk hver natt. Velg også hvor lenge en kamp holder av banen, og hvor stor del av banen den bruker. Lag fra andre klubber merkes som eksterne. Da må bookingene deres godkjennes, og de kan bare søke om baner som er åpnet for dem.',
  treningstider: 'Før sesongen: be lagene sende ønsker om faste treningstider, med antall økter i uka og 1., 2. og 3. prioritet (dag, tid, bane og hvor stor del av banen). Du kan stenge booking for lagledere i perioden til tidene er fordelt. Når ønskene er inne, ser du alt samlet, lager et forslag automatisk eller med AI (klubbens egen Claude, ChatGPT eller Gemini), justerer, og legger tidene inn i kalenderen med ett trykk. Kampene fra fotball.no kommer i tillegg, og de vinner hvis de kolliderer.',
  dugnader: 'Dugnader klubben gir til lagene. En salgsdugnad kan gå til alle lag, en gruppe (for eksempel alle barnelag) eller enkeltlag. En kampdugnad lages fra en hjemmekamp, og malen for laget fyller inn oppmøtetid og hvor mange som trengs til kiosk, billettsalg og vakt. Velg gjerne hvor mange hvert lag skal stille med. Dugnadene vises på lagsidene og i kalenderen, og foreldre melder seg på oppgavene uten å logge inn. Etter dugnaden krysser lagleder av for oppmøte, og her ser du oppmøtet per lag for året, med navneliste til rapportering.',
  utleie: 'Utleie av klubbhus, møterom og andre lokaler. Hva som kan leies, og prisene, velger du under Baner og rom. Her skriver du leievilkår, betaling og medlemsrabatt. Hvem som helst kan da sende forespørsel fra utleiesiden. Når du godkjenner, blir tiden booket i kalenderen og leietaker får svar på e-post.',
  provetrening: 'Et åpent skjema der foreldre melder at barnet vil prøve å trene. Forespørselen går til lagleder for lagene med riktig årskull (sett årskull under Lag), ellers hit. Kontaktinfoen slettes automatisk etter 90 dager.',
  forslag: 'Klubbens forslagskasse. Slå den på, og del lenken med medlemmer og foreldre på nettsiden, Spond eller Facebook. Alle kan sende forslag uten å logge inn, og velge å være anonyme. Du får varsel om nye forslag, og kan merke dem som lest og fulgt opp. Forslagene slettes etter ett år. Forslag til hvordan Lagtid kan bli bedre sendes fra «Hjelp» → «Foreslå en forbedring».',
  rapport: 'Tall til kommunen, idrettsrådet og søknader om anleggsmidler: antall lag og spillere, treninger, kamper og banetimer per bane i en periode. Hentet fra det som allerede ligger i Lagtid. Last ned som CSV eller skriv ut.',
  nokler: 'Hvem som har nøkkel eller brikke til hvilken garderobe, bod eller dør, når de fikk den, og fristen for å levere den tilbake. Marker som levert når nøkkelen kommer inn. Ved sesongslutt kan du minne alle som har nøkler, og laste ned listen.',
  sponsorer: 'Logoene til sponsorene, som vises etter tur på infoskjermen i klubbhuset og nederst på lagsidene. Velg om sponsoren støtter hele klubben eller bestemte lag. Dette er bare visning; avtaler og fakturaer følger dere opp utenfor Lagtid.',
  banebruk: 'Hvor mange treninger hvert lag har hatt på utvalgte baner i en periode, for eksempel for å fakturere eksterne lag for vintersesongen. Bare bekreftede bookinger telles. Tider laget har meldt at de ikke brukte, er trukket fra. Last ned som CSV for regneark.',
  spillere: 'Spillerlistene per lag. Lim inn spillerne fra FIKS (kopier fra Excel), så får hvert lag sin liste. Lagleder melder fra her når en spiller skal legges til eller fjernes, og du kvitterer når det er gjort i FIKS. Velg også hva lagleder kan krysse av for per spiller, for eksempel depositum for drakt og om drakten er levert. Bare navn, fødselsår, posisjon og om spilleren er ute en periode lagres.',
  dommere: 'Dommerhonorar. Legg inn dommerne med kontonummer og satsene klubben betaler. Lagleder velger hvem som dømte hjemmekampen, eller skriver inn en dommer utenfor listen. Du godkjenner, skriver ut utbetalingskvitteringer, laster ned en fil til nettbanken og markerer som utbetalt.',
  personer: 'Hvem som har tilgang. Inviter lagledere og andre baneansvarlige med e-postadressen deres, og velg hvilke lag hver lagleder kan booke for. Mange på en gang kan limes inn fra et regneark med navn, e-post og lag. De får tilgang første gang de logger inn med den e-postadressen.',
  innstillinger: 'Abonnementet til klubben, og klubbens navn, farge og logo, om bookinger må godkjennes av baneansvarlig, hvilke garderober dere har, hvilke timer kalenderen viser, om lagledere skal få påminnelse dagen før, og om lagsidene skal vise samkjøring til bortekamper.',
  logg: 'Alle endringer med tidspunkt og hvem som gjorde dem: bookinger, frigitte tider, godkjenninger, kamper fra fotball.no og endringer i oppsettet.',
};

const TABS = [
  ['oversikt', 'Oversikt'],
  ['sperringer', 'Stengte baner'],
  ['baner', 'Baner og utstyr'],
  ['lag', 'Lag'],
  ['treningstider', 'Treningsønsker'],
  ['dugnader', 'Dugnader'],
  ['utleie', 'Utleie'],
  ['banebruk', 'Banebruk'],
  ['rapport', 'Rapport'],
  ['spillere', 'Spillere'],
  ['dommere', 'Dommere'],
  ['provetrening', 'Prøvetrening'],
  ['forslag', 'Forslag'],
  ['nokler', 'Nøkler'],
  ['sponsorer', 'Sponsorer'],
  ['personer', 'Personer'],
  ['innstillinger', 'Innstillinger'],
  ['logg', 'Logg'],
] as const;

export function AdminPage() {
  const { isAdmin, loading } = useClub();
  const [params, setParams] = useSearchParams();
  // Ukjent fane i adressen (f.eks. en gammel lenke): vis oversikten i stedet for en tom side.
  const asked = params.get('fane') ?? 'oversikt';
  const tab = TABS.some(([id]) => id === asked) ? asked : 'oversikt';
  if (!loading && !isAdmin) {
    return <ClubLayout narrow><div className="card">Bare baneansvarlig har tilgang til denne siden.</div></ClubLayout>;
  }
  return (
    <ClubLayout>
      <h1 className="display" style={{ fontSize: 34 }}>Baneansvarlig</h1>
      <div className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setParams({ fane: id }, { replace: true })}>{label}</button>
        ))}
      </div>
      {INTROS[tab] && <PageIntro key={tab} id={`admin-${tab}`}><p>{INTROS[tab]}</p></PageIntro>}
      {tab === 'oversikt' && <Overview />}
      {tab === 'sperringer' && <Closures />}
      {tab === 'baner' && <Fields />}
      {tab === 'lag' && <Teams />}
      {tab === 'treningstider' && <TrainingAdmin />}
      {tab === 'dugnader' && <DugnadAdmin />}
      {tab === 'utleie' && <RentalAdmin />}
      {tab === 'banebruk' && <UsageReport />}
      {tab === 'rapport' && <MunicipalReport />}
      {tab === 'nokler' && <KeysAdmin />}
      {tab === 'sponsorer' && <SponsorsAdmin />}
      {tab === 'provetrening' && <TrialAdmin />}
      {tab === 'forslag' && <ClubSuggestionsAdmin />}
      {tab === 'spillere' && <PlayersAdmin />}
      {tab === 'dommere' && <RefereesAdmin />}
      {tab === 'personer' && <People />}
      {tab === 'innstillinger' && <Settings />}
      {tab === 'logg' && <Log />}
    </ClubLayout>
  );
}


// ---------------- Oversikt ----------------

/** «Kom i gang» øverst på oversikten til klubben har det viktigste på plass. */
function GettingStarted() {
  const { clubId, club, fields, teams } = useClub();
  const [members, setMembers] = useState<number | null>(null);
  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'members'), (s) => setMembers(s.size), () => {}), [clubId]);
  const [invites, setInvites] = useState(0);
  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'invites'), (s) => setInvites(s.size), () => {}), [clubId]);
  const own = teams.filter((t) => t.data.active && !t.data.external);
  const items: Array<[boolean, string, string]> = [
    [!!club?.logoUrl, 'Logo og farge', '/oppstart?steg=klubb'],
    [fields.some((f) => f.data.active && !f.data.resource), 'Baner og haller', '/oppstart?steg=baner'],
    [own.length > 0, 'Lag', '/oppstart?steg=lag'],
    [own.some((t) => t.data.icalUrl), 'Kamper fra fotball.no', '/admin?fane=lag'],
    [(members ?? 0) + invites > 1, 'Lagledere invitert', '/oppstart?steg=personer'],
  ];
  const done = items.filter(([ok]) => ok).length;
  if (members === null || done === items.length) return null;
  return (
    <section className="card getting-started">
      <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>Kom i gang ({done} av {items.length})</h2>
        <Link className="btn small primary" to={`/c/${clubId}/oppstart`}>Åpne veiviseren</Link>
      </div>
      <ul className="checklist">
        {items.map(([ok, label, to]) => (
          <li key={label} className={ok ? 'ok' : ''}><span aria-hidden>{ok ? '✓' : '○'}</span>{ok ? label : <Link to={`/c/${clubId}${to}`}>{label}</Link>}<span className="sr-only">{ok ? ' (ferdig)' : ' (ikke gjort)'}</span></li>
        ))}
      </ul>
    </section>
  );
}

function Overview() {
  const { clubId } = useClub();
  const today = useTodayStart();
  const pending = useBookingsByStatus(clubId, 'pending', today, true);
  const conflicts = useBookingsByStatus(clubId, 'conflict', today, true);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const { busy, run } = useRun();
  useEffect(() => onSnapshot(doc(db, 'clubs', clubId, 'meta', 'sync'), (s) => setSync((s.data() as SyncStatus) ?? null), () => {}), [clubId]);

  // Vis bare første booking i hver serie, så lista ikke blir lang.
  const firstOfSeries = pending.filter((b, i) => !b.data.seriesId || pending.findIndex((x) => x.data.seriesId === b.data.seriesId) === i);

  return (
    <div className="cal-layout">
      <div className="cal-main stack" style={{ gap: 18 }}>
        <GettingStarted />
        <div className="grid-3">
          <Stat label="Venter på godkjenning" value={pending.length} warn={pending.length > 0} />
          <Stat label="Må flyttes" value={conflicts.length} warn={conflicts.length > 0} />
          <div className="card" style={{ gap: 4 }}>
            <span className="small muted">Kamper fra fotball.no</span>
            {sync && sync.teams === 0 ? (
              <>
                <strong>Ingen lag koblet til</strong>
                <span className="small muted">Lim inn kalenderlenken fra fotball.no under <Link to={`/c/${clubId}/admin?fane=lag`}>Lag</Link>.</span>
              </>
            ) : sync ? (
              <>
                <strong style={{ color: sync.ok ? 'var(--brand-ink)' : 'var(--danger)' }}>{sync.ok ? 'Hentet' : 'Feil ved henting'} {formatDayShort(osloDay(sync.lastRunAt))} {osloTime(sync.lastRunAt)}</strong>
                <span className="small muted">{sync.teams} lag · {sync.created} nye · {sync.updated} endret · {sync.removed} fjernet</span>
              </>
            ) : <span className="small muted">Ikke hentet ennå</span>}
          </div>
        </div>

        <section className="card">
          <h2>Forespørsler</h2>
          {firstOfSeries.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen forespørsler venter.</p> : (
            <div className="stack">
              {firstOfSeries.map((b) => {
                const n = b.data.seriesId ? pending.filter((x) => x.data.seriesId === b.data.seriesId).length : 1;
                return (
                  <div key={b.id}>
                    {n > 1 && <span className="small muted">Ukentlig, {n} ganger</span>}
                    <BookingPanel id={b.id} booking={b.data} />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          <h2>Må flyttes</h2>
          {conflicts.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen konflikter.</p> : conflicts.map((b) => <BookingPanel key={b.id} id={b.id} booking={b.data} />)}
        </section>
      </div>
      <aside>
        <div className="card">
          <h2>Hent kamper nå</h2>
          <p className="small muted" style={{ margin: 0 }}>Kamper hentes automatisk hver natt kl. 03. Bruk knappen etter endringer i FIKS eller når du har lagt inn nye kalenderlenker.</p>
          <button className="primary" disabled={busy} onClick={() => run(async () => setSync(await api.syncMatchesNow({ clubId })), 'Kampene er hentet')}>
            {busy ? 'Henter …' : 'Hent kamper fra fotball.no'}
          </button>
          {sync && !sync.ok && <div className="alert err" style={{ whiteSpace: 'pre-line' }}>{sync.errors.join('\n')}</div>}
        </div>
        <div className="card">
          <h2>Infoskjerm</h2>
          <p className="small muted" style={{ margin: 0 }}>Åpne denne adressen på TV-en i klubbhuset. Den oppdaterer seg selv.</p>
          <a href={`/c/${clubId}/skjerm`} target="_blank" rel="noreferrer">{location.origin}/c/{clubId}/skjerm</a>
        </div>
      </aside>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: ReactNode; warn?: boolean }) {
  return (
    <div className="card" style={{ gap: 4 }}>
      <span className="small muted">{label}</span>
      <strong className="display" style={{ fontSize: 40, lineHeight: 1, color: warn ? 'var(--warn)' : undefined }}>{value}</strong>
    </div>
  );
}

// ---------------- Stengte baner ----------------

const QUARTERS = Array.from({ length: 97 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

function Closures() {
  const { clubId, fields, fieldById } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const [items, setItems] = useState<WithId<Closure>[]>([]);
  const today = osloDay(Date.now());
  const [fieldId, setFieldId] = useState(fields[0]?.id ?? '');
  const [partsKey, setPartsKey] = useState('');
  const [fromDay, setFromDay] = useState(today);
  const [fromTime, setFromTime] = useState('00:00');
  const [toDay, setToDay] = useState(today);
  const [toTime, setToTime] = useState('24:00');
  const [reason, setReason] = useState('');

  useEffect(() => onSnapshot(query(collection(db, 'clubs', clubId, 'closures'), where('end', '>', Date.now() - 86400000)), (s) =>
    setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as Closure })).sort((a, b) => a.data.start - b.data.start)), () => {}), [clubId]);

  const field = fieldById.get(fieldId);
  const partOptions = field?.parts === 4
    ? [['', 'Hele banen'], ['0,2', 'Halv A'], ['1,3', 'Halv B'], ...[0, 1, 2, 3].map((q) => [String(q), partsLabel(4, [q])])] : field?.parts === 2 ? [['', 'Hele banen'], ['0', 'Halv A'], ['1', 'Halv B']] : [['', 'Hele banen']];
  const start = atLocal(fromDay, fromTime);
  const end = toTime === '24:00' ? atLocal(addDays(toDay, 1), '00:00') : atLocal(toDay, toTime);

  return (
    <div className="cal-layout">
      <div className="cal-main card">
        <h2>Stengte baner</h2>
        {items.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen stengte perioder.</p> : (
          <div className="scroll-x">
            <table className="table">
              <thead><tr><th>Bane</th><th>Fra</th><th>Til</th><th>Grunn</th><th><span className="sr-only">Handling</span></th></tr></thead>
              <tbody>
                {items.map((c) => {
                  const f = fieldById.get(c.data.fieldId);
                  return (
                    <tr key={c.id}>
                      <td><strong>{f?.name}</strong>{c.data.parts?.length ? `, ${partsLabelLower(f!.parts, c.data.parts)}` : ''}</td>
                      <td>{formatDayShort(osloDay(c.data.start))} {osloTime(c.data.start)}</td>
                      <td>{formatDayShort(osloDay(c.data.end))} {osloTime(c.data.end)}</td>
                      <td>{c.data.reason}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="small" disabled={busy} onClick={() => confirm('Åpne banen igjen? Bookinger som ble flyttet blir ikke lagt tilbake.') && run(() => deleteDoc(doc(db, 'clubs', clubId, 'closures', c.id)), 'Banen er åpnet')}>Åpne igjen</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <aside>
        <div className="card">
          <h2>Steng bane</h2>
          <p className="small muted" style={{ margin: 0 }}>Alle lag som har booket i perioden får varsel om at de må flytte.</p>
          <label className="field">Bane
            <select value={fieldId} onChange={(e) => { setFieldId(e.target.value); setPartsKey(''); }}>
              {fields.map((f) => <option key={f.id} value={f.id}>{f.data.name}</option>)}
            </select>
          </label>
          <label className="field">Del
            <select value={partsKey} onChange={(e) => setPartsKey(e.target.value)}>
              {partOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {/* Datoen får mest plass, så årstallet ikke skjules av kalenderikonet. */}
          <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)' }}>
            <label className="field">Fra dato<input type="date" value={fromDay} onChange={(e) => { setFromDay(e.target.value); if (e.target.value > toDay) setToDay(e.target.value); }} /></label>
            <label className="field">Klokken<select value={fromTime} onChange={(e) => setFromTime(e.target.value)}>{QUARTERS.slice(0, -1).map((t) => <option key={t}>{t}</option>)}</select></label>
            <label className="field">Til dato<input type="date" value={toDay} min={fromDay} onChange={(e) => setToDay(e.target.value)} /></label>
            <label className="field">Klokken<select value={toTime} onChange={(e) => setToTime(e.target.value)}>{QUARTERS.slice(1).map((t) => <option key={t}>{t}</option>)}</select></label>
          </div>
          <label className="field">Grunn<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="F.eks. snø, vedlikehold, vintersesong" maxLength={120} /></label>
          {end <= start
            ? <p className="small err-text" role="alert" style={{ margin: 0 }}>Til-tidspunktet må være etter fra-tidspunktet.</p>
            : !reason.trim() && <p className="small muted" style={{ margin: 0 }}>Skriv grunnen, så kan du stenge banen.</p>}
          <button className="dark" disabled={busy || !reason.trim() || end <= start || !fieldId} onClick={() => run(() => addDoc(collection(db, 'clubs', clubId, 'closures'), {
            fieldId, parts: partsKey ? partsKey.split(',').map(Number) : [], start, end, reason: reason.trim(), createdBy: user!.uid, createdAt: Date.now(),
          }).then(() => setReason('')), 'Banen er stengt')}>Steng bane</button>
        </div>
      </aside>
    </div>
  );
}

// ---------------- Baner ----------------

export async function freeId(col: string, base: string): Promise<string> {
  for (let i = 1; i < 50; i++) {
    const id = i === 1 ? base : `${base}-${i}`;
    if (!(await getDoc(doc(db, col, id))).exists()) return id;
  }
  return `${base}-${Date.now()}`;
}

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || `id-${Date.now()}`;

function Fields() {
  const { clubId, fields } = useClub();
  const { busy, run } = useRun();
  const [edit, setEdit] = useState<WithId<Field> | null>(null);
  return (
    <div className="cal-layout">
      <div className="cal-main card">
        <div className="spread"><h2>Baner og rom</h2><button className="small primary" onClick={() => setEdit({ id: '', data: { name: '', parts: 4, order: fields.length + 1, matchNames: [], active: true, favorite: false } })}>+ Ny bane, rom eller utstyr</button></div>
        <p className="small muted" style={{ margin: 0 }}>{fields.filter((f) => f.data.active && f.data.favorite).length} av {fields.filter((f) => f.data.active).length} baner er favoritter.</p>
        <ul className="list">
          {fields.map((f) => (
            <li key={f.id} className="spread">
              <button type="button" className="fav-btn" aria-pressed={!!f.data.favorite}
                aria-label={f.data.favorite ? `Fjern ${f.data.name} fra favoritter` : `Gjør ${f.data.name} til favoritt`}
                title={f.data.favorite ? 'Favoritt' : 'Gjør til favoritt'}
                onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId, 'fields', f.id), { favorite: !f.data.favorite }))}
                disabled={busy}>{f.data.favorite ? '★' : '☆'}</button>
              <div className="grow stack" style={{ gap: 0 }}>
                <strong>{f.data.name}{!f.data.active && <span className="muted"> (ikke i bruk)</span>}</strong>
                <span className="small muted">{f.data.group ? `${f.data.group} · ` : ''}{f.data.parts === 4 ? 'Hel, halv og kvart' : f.data.parts === 2 ? 'Hel og halv' : 'Bare hel'} {f.data.matchNames.length ? ` · kampnavn: ${f.data.matchNames.join(', ')}` : ''}{f.data.externalBooking ? ' · eksterne lag' : ''}{f.data.resource ? ' · utstyr' : ''}{f.data.rental?.enabled ? ' · leies ut' : ''}</span>
              </div>
              <button className="small" onClick={() => setEdit(f)}>Endre</button>
            </li>
          ))}
        </ul>
      </div>
      <aside>{edit ? <FieldForm key={edit.id || 'new'} clubId={clubId} item={edit} onDone={() => setEdit(null)} /> : <AiImport kind="fields" />}</aside>
    </div>
  );
}

/** Skjemaet kan stå langt unna knappen man trykket på (særlig på mobil). Rull dit og sett fokus i første felt. */
function useScrollIntoView() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.top > window.innerHeight - 80) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  }, []);
  return ref;
}

function FieldForm({ clubId, item, onDone }: { clubId: string; item: WithId<Field>; onDone: () => void }) {
  const { busy, run } = useRun();
  const { fields } = useClub();
  const fieldGroups = [...new Set(['Kunstgress', 'Gress', 'Hall', ...fields.map((x) => x.data.group?.trim() ?? '').filter(Boolean)])];
  const [f, setF] = useState(item.data);
  const [names, setNames] = useState(item.data.matchNames.join(', '));
  const formRef = useScrollIntoView();
  const rentalErr = rentalErrors(f.rental);
  const fieldErr = f.name.trim() ? validateField(f, fields.map((x) => ({ id: x.id, name: x.data.name })), item.id) : [];
  const save = () => run(async () => {
    const data: Field = { ...f, name: f.name.trim(), group: (f.group ?? '').trim(), matchNames: names.split(',').map((s) => s.trim()).filter(Boolean), order: Math.round(Number(f.order) || 0) };
    if (f.rental) data.rental = cleanRental({ ...f.rental, options: f.rental.options?.map((o) => ({ ...o, label: o.label.trim() })) });
    else delete data.rental;
    if (!data.externalBooking || data.resource) delete data.externalBooking;
    if (!data.resource) delete data.resource; else data.matchNames = [];
    const id = item.id || (await freeId(`clubs/${clubId}/fields`, slug(data.name)));
    await setDoc(doc(db, 'clubs', clubId, 'fields', id), data);
    onDone();
  }, 'Banen er lagret');
  return (
    <div className="card" ref={formRef}>
      <h2>{item.id ? `Endre ${item.data.name}` : 'Ny bane, rom eller utstyr'}</h2>
      <label className="field">Navn<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Kunstgress 1" /></label>
      <label className="field">Gruppe
        <input list="field-groups" value={f.group ?? ''} onChange={(e) => setF({ ...f, group: e.target.value })} placeholder="Kunstgress, Gress, Hall" />
        <datalist id="field-groups">{fieldGroups.map((g) => <option key={g} value={g} />)}</datalist>
        <span className="small muted">Baner i samme gruppe får samme farge og står sammen i kalenderen.</span>
      </label>
      <label className="field">Kan deles i
        <select value={f.parts} onChange={(e) => setF({ ...f, parts: Number(e.target.value) as PartCount })} disabled={!!item.id}>
          <option value={4}>4 – hel, halv og kvart</option>
          <option value={2}>2 – hel og halv</option>
          <option value={1}>1 – bare hel</option>
        </select>
        {item.id && <span className="muted" style={{ fontWeight: 400 }}>Kan ikke endres etter at banen er opprettet.</span>}
      </label>
      {!f.resource && <label className="field">Navn i kampoppsettet på fotball.no
        <input value={names} onChange={(e) => setNames(e.target.value)} placeholder="Eksempel stadion, Kunstgress 1" />
        <span className="muted" style={{ fontWeight: 400 }}>Kommaseparert. Kamper der «sted» inneholder ett av navnene legges på denne banen.</span>
      </label>}
      <div className="grid-2">
        <label className="field">Rekkefølge<input type="number" value={f.order} onChange={(e) => setF({ ...f, order: Number(e.target.value) })} /></label>
        <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />I bruk</label>
      </div>
      <label className="check"><input type="checkbox" checked={!!f.favorite} onChange={(e) => setF({ ...f, favorite: e.target.checked })} />Favoritt: vises i kalenderen og på infoskjermen som standard</label>
      <label className="check"><input type="checkbox" checked={!!f.resource} onChange={(e) => setF({ ...f, resource: e.target.checked, ...(e.target.checked && !item.id ? { parts: 1 as PartCount, group: f.group || 'Utstyr', favorite: false } : {}) })} />Utstyr eller ressurs, ikke bane (for eksempel minibuss, ballmaskin, telt, kioskvogn eller videokamera)</label>
      {!f.resource && <label className="check"><input type="checkbox" checked={!!f.externalBooking} onChange={(e) => setF({ ...f, externalBooking: e.target.checked })} />Eksterne lag kan søke om tid her (må godkjennes)</label>}
      <RentalEditor value={f.rental} onChange={(rental) => setF({ ...f, rental })} />
      {[...fieldErr, ...rentalErr].length > 0 && <div className="alert err small" role="alert">{[...fieldErr, ...rentalErr].join(' ')}</div>}
      <div className="row"><button className="primary" disabled={busy || !f.name.trim() || rentalErr.length > 0 || fieldErr.length > 0} onClick={save}>Lagre</button><button onClick={onDone}>Avbryt</button>
        {item.id && <button className="danger" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => confirm(`Slette «${item.data.name}»? Det går bare hvis den aldri er brukt. Ellers fjerner du haken for «Aktiv».`) && run(async () => { await api.deleteUnused({ clubId, kind: 'field', id: item.id }); onDone(); }, 'Banen er slettet')}>Slett</button>}
      </div>
    </div>
  );
}

// ---------------- Import med AI ----------------

type AiRow = Awaited<ReturnType<typeof api.aiImport>>['rows'][number] & { pick: boolean };

/**
 * Lim inn tekst (fra regneark, e-post eller nettside), la AI finne lagene eller banene, se over og legg dem til.
 * E-post og telefonnumre fjernes på serveren før teksten sendes til AI. Ingenting lagres før man trykker «Legg til».
 */
function AiImport({ kind }: { kind: 'teams' | 'fields' }) {
  const { clubId, teams, fields } = useClub();
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [res, setRes] = useState<{ rows: AiRow[]; note: string; removed: number } | null>(null);
  const what = kind === 'teams' ? 'lag' : 'baner og rom';

  const read = () => run(async () => {
    const r = await api.aiImport({ clubId, kind, text });
    setRes({ ...r, rows: r.rows.map((x) => ({ ...x, pick: !x.exists })) });
  });
  const picked = res?.rows.filter((r) => r.pick && !r.exists) ?? [];
  const save = async () => {
    const ok = await run(async () => {
      const used = new Set<string>((kind === 'teams' ? teams : fields).map((x) => x.id));
      const unique = (name: string) => { const base = slug(name); let id = base; for (let i = 2; used.has(id); i++) id = `${base}-${i}`; used.add(id); return id; };
      const batch = writeBatch(db);
      let order = (kind === 'teams' ? teams : fields).length;
      for (const r of picked) {
        order++;
        if (kind === 'teams') {
          const t: Team = { name: r.name, group: r.group, colorGroup: '', icalUrl: '', matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], active: true, order };
          if (r.external) { t.external = true; if (r.org) t.org = r.org; }
          batch.set(doc(db, 'clubs', clubId, 'teams', unique(r.name)), t);
        } else {
          const f: Field = { name: r.name, group: r.group, parts: (r.parts ?? 1) as PartCount, order, matchNames: [], active: true, favorite: false };
          batch.set(doc(db, 'clubs', clubId, 'fields', unique(r.name)), f);
        }
      }
      await batch.commit();
    }, `${picked.length} ${what} er lagt til`);
    if (ok) { setText(''); setRes(null); setOpen(false); }
  };

  if (!open) {
    return (
      <div className="card stack" style={{ gap: 8 }}>
        <h2>Importer med AI</h2>
        <p className="small muted" style={{ margin: 0 }}>Har dere {what} i et regneark, en e-post eller på nettsiden? Lim inn teksten, så lager AI en liste du kan se over før noe lagres.</p>
        <button className="small" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>Importer med AI</button>
      </div>
    );
  }
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2>Importer {what} med AI</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Lim inn rett fra Excel, en e-post eller en nettside. Navn på personer trengs ikke; e-post og telefonnumre fjernes før teksten sendes til klubbens AI (Admin → Innstillinger).
      </p>
      <label className="field">Tekst
        <textarea rows={8} value={text} maxLength={20000} spellCheck={false} onChange={(e) => { setText(e.target.value); setRes(null); }}
          placeholder={kind === 'teams' ? 'G2012\tUngdom\nJ14\nSenior herrer (Nabo IL)' : 'Kunstgress 1 (11er)\nGressbane 2\nKlubbhuset, møterom'} />
      </label>
      {!res && (
        <div className="row">
          <button className="primary small" disabled={busy || !text.trim()} onClick={read}>{busy ? 'AI leser …' : 'Les teksten'}</button>
          <button className="small" onClick={() => { setOpen(false); setText(''); }}>Avbryt</button>
        </div>
      )}
      {res && (
        <>
          {res.removed > 0 && <p className="small muted" style={{ margin: 0 }}>{res.removed} e-postadresser eller telefonnumre ble fjernet før teksten ble sendt.</p>}
          {res.note && <div className="alert small">{res.note}</div>}
          {res.rows.length === 0 ? <p className="small muted" style={{ margin: 0 }}>AI fant ingen {what} i teksten.</p> : (
            <ul className="list">
              {res.rows.map((r, i) => (
                <li key={r.name}>
                  <label className="check" style={{ margin: 0 }}>
                    <input type="checkbox" disabled={r.exists} checked={r.pick && !r.exists} onChange={(e) => setRes({ ...res, rows: res.rows.map((x, j) => (j === i ? { ...x, pick: e.target.checked } : x)) })} />
                    <span>
                      <strong>{r.name}</strong>{' '}
                      <span className="small muted">
                        {[r.group, kind === 'fields' ? (r.parts === 4 ? 'hel, halv og kvart' : r.parts === 2 ? 'hel og halv' : 'bare hel') : '', r.external ? `eksternt${r.org ? `: ${r.org}` : ''}` : '', r.exists ? 'finnes fra før' : ''].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="small muted" style={{ margin: 0 }}>Kampkalender, farger og andre detaljer legger du inn etterpå med «Endre».</p>
          <div className="row">
            <button className="primary small" disabled={busy || picked.length === 0} onClick={save}>Legg til {picked.length} {what}</button>
            <button className="small" onClick={() => setRes(null)}>Tilbake</button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------- Prøvetrening ----------------

function TrialAdmin() {
  const { clubId, club, teams } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const [enabled, setEnabled] = useState(!!club?.trial?.enabled);
  const [info, setInfo] = useState(club?.trial?.info ?? '');
  const url = `${location.origin}/c/${clubId}/provetrening`;
  const withYears = teams.filter((t) => t.data.active && !t.data.external && t.data.birthYears?.length).length;
  return (
    <div className="cal-layout">
      <div className="cal-main stack" style={{ gap: 18 }}>
        <TrialList uid={null} admin />
      </div>
      <aside>
        <div className="card stack" style={{ gap: 10 }}>
          <h2>Skjemaet</h2>
          <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Ta imot forespørsler om prøvetrening</label>
          <label className="field">Tekst øverst (valgfritt)<textarea rows={4} maxLength={2000} value={info} onChange={(e) => setInfo(e.target.value)} placeholder="For eksempel når og hvor de yngste trener, og hva de trenger å ha med" /></label>
          <button className="primary small" disabled={busy} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId), { trial: { enabled, info: info.trim() } }), 'Lagret')}>Lagre</button>
          <p className="small muted" style={{ margin: 0 }}>{withYears} lag har årskull. Sett årskull under Lag, så går forespørslene rett til riktig lagleder.</p>
          {club?.trial?.enabled && (
            <div className="stack" style={{ gap: 6 }}>
              <span className="small">Lenke til nettsiden eller Facebook:</span>
              <code className="small" style={{ wordBreak: 'break-all' }}>{url}</code>
              <button className="small" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Lenken er kopiert'))}>Kopier lenken</button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// ---------------- Lag ----------------

function Teams() {
  const { clubId, teams, teamColor } = useClub();
  const [edit, setEdit] = useState<WithId<Team> | null>(null);
  return (
    <div className="cal-layout">
      <div className="cal-main card">
        <div className="spread"><h2>Lag</h2><button className="small primary" onClick={() => setEdit({ id: '', data: { name: '', group: '', colorGroup: '', icalUrl: '', matchBlockMinutes: 120, warmupMinutes: 30, matchParts: [], active: true, order: teams.length + 1 } })}>+ Nytt lag</button></div>
        {groupTeams(teams).map((g) => (
          <div key={g.group || '-'} className="stack" style={{ gap: 4 }}>
            {g.group && <h3 style={{ margin: '8px 0 0', fontSize: 15 }}>{g.group} <span className="muted" style={{ fontWeight: 400 }}>({g.teams.length})</span></h3>}
            <ul className="list">
              {g.teams.map((t) => (
                <li key={t.id} className="spread">
                  <div className="grow stack team-row" style={{ gap: 0, ...colorVars(teamColor(t.id)) }}>
                    <strong>{t.data.name}{!t.data.active && <span className="muted"> (ikke aktivt)</span>}</strong>
                    <span className="small muted">{t.data.external ? `Eksternt lag${t.data.org ? `: ${t.data.org}` : ''} · ` : ''}{t.data.colorGroup ? `${t.data.colorGroup} · ` : ''}{t.data.icalUrl ? 'Kamper hentes fra fotball.no' : 'Ingen kampkalender'} · kamp holder av {t.data.matchBlockMinutes} min</span>
                  </div>
                  <button className="small" onClick={() => setEdit(t)}>Endre</button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <aside>{edit ? <TeamForm key={edit.id || 'new'} clubId={clubId} item={edit} onDone={() => setEdit(null)} /> : <AiImport kind="teams" />}</aside>
    </div>
  );
}

function TeamForm({ clubId, item, onDone }: { clubId: string; item: WithId<Team>; onDone: () => void }) {
  const { teams } = useClub();
  const groups = [...new Set(['Barn', 'Ungdom', 'Voksen', ...teams.map((x) => x.data.group?.trim() ?? '').filter(Boolean)])];
  const colorGroups = [...new Set(teams.map((x) => x.data.colorGroup?.trim() ?? '').filter(Boolean))];
  const { busy, run } = useRun();
  const [t, setT] = useState(item.data);
  const [years, setYears] = useState((item.data.birthYears ?? []).join(', '));
  const formRef = useScrollIntoView();
  const mp = (t.matchParts ?? []).join(',');
  const teamErr = validateTeam(t, teams.map((x) => ({ id: x.id, name: x.data.name })), item.id).filter((m) => m !== 'Laget må ha et navn.');
  const save = () => run(async () => {
    const data: Team = { ...t, org: (t.org ?? '').trim(), name: t.name.trim(), group: (t.group ?? '').trim(), colorGroup: (t.colorGroup ?? '').trim(), icalUrl: (t.icalUrl ?? '').trim(), matchBlockMinutes: Number(t.matchBlockMinutes), warmupMinutes: Number(t.warmupMinutes), order: Math.round(Number(t.order) || 0) };
    const by = parseBirthYears(years);
    if (by.length && !data.external) data.birthYears = by; else delete data.birthYears;
    if (!data.gender || data.external) delete data.gender;
    if (!data.external) { delete data.external; delete data.org; } else if (!data.org) delete data.org;
    const id = item.id || (await freeId(`clubs/${clubId}/teams`, slug(data.name)));
    await setDoc(doc(db, 'clubs', clubId, 'teams', id), data);
    onDone();
  }, 'Laget er lagret');
  return (
    <div className="card" ref={formRef}>
      <h2>{item.id ? 'Endre lag' : 'Nytt lag'}</h2>
      <div className="grid-2">
        <label className="field">Navn<input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="G14" /></label>
        <label className="field">Gruppe
          <input list="team-groups" value={t.group ?? ''} onChange={(e) => setT({ ...t, group: e.target.value })} placeholder="Barn, Ungdom, Voksen" />
          <datalist id="team-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </label>
      </div>
      <label className="field">Fargegruppe
        <input list="team-color-groups" value={t.colorGroup ?? ''} onChange={(e) => setT({ ...t, colorGroup: e.target.value })} placeholder="For eksempel 8–9 år eller A-lag" />
        <datalist id="team-color-groups">{colorGroups.map((g) => <option key={g} value={g} />)}</datalist>
        <span className="small muted">Gir laget farge i kalenderen. Tom: laget får fargen til gruppen. Fargen velges under Innstillinger.</span>
      </label>
      {!t.external && (
        <div className="grid-2">
          <label className="field">Årskull (for prøvetrening)
            <input value={years} onChange={(e) => setYears(e.target.value)} placeholder="2016 eller 2015, 2016" inputMode="numeric" />
          </label>
          <label className="field">For
            <select value={t.gender ?? ''} onChange={(e) => setT({ ...t, gender: e.target.value as Team['gender'] })}>
              <option value="">Alle</option>
              <option value="gutt">Gutter</option>
              <option value="jente">Jenter</option>
            </select>
          </label>
        </div>
      )}
      <label className="check"><input type="checkbox" checked={!!t.external} onChange={(e) => setT({ ...t, external: e.target.checked })} />Eksternt lag (fra en annen klubb)</label>
      {t.external && (
        <label className="field">Klubb
          <input value={t.org ?? ''} maxLength={120} onChange={(e) => setT({ ...t, org: e.target.value })} placeholder="For eksempel Nabo IL" />
          <span className="small muted">Eksterne lag kan bare søke om baner som er åpnet for dem, og søknaden må alltid godkjennes. Gi kontaktpersonen i klubben tilgang under Personer, som lagleder for laget.</span>
        </label>
      )}
      <label className="field">Kalenderlenke fra fotball.no
        <input value={t.icalUrl ?? ''} onChange={(e) => setT({ ...t, icalUrl: e.target.value })} placeholder="webcal://… eller https://…" />
        <span className="muted" style={{ fontWeight: 400 }}>Finn laget på fotball.no, åpne kamper og kopier lenken til «Abonner på kalender».</span>
      </label>
      <div className="grid-2">
        <label className="field">Hold av banen (min)<input type="number" step={15} min={15} max={360} value={t.matchBlockMinutes} onChange={(e) => setT({ ...t, matchBlockMinutes: Number(e.target.value) })} /></label>
        <label className="field">Før avspark (min)<input type="number" step={15} min={0} max={120} value={t.warmupMinutes} onChange={(e) => setT({ ...t, warmupMinutes: Number(e.target.value) })} /></label>
      </div>
      <label className="field">Hjemmekamper bruker
        <select value={mp} onChange={(e) => setT({ ...t, matchParts: e.target.value ? e.target.value.split(',').map(Number) : [] })}>
          <option value="">Hele banen</option>
          <option value="0,2">Halv A</option>
          <option value="1,3">Halv B</option>
          <option value="0">Kvart A øvre</option>
        </select>
        <span className="muted" style={{ fontWeight: 400 }}>For barnefotball (3er/5er/7er) holder det ofte med en del av banen.</span>
      </label>
      <div className="grid-2">
        <label className="field">Rekkefølge<input type="number" value={t.order} onChange={(e) => setT({ ...t, order: Number(e.target.value) })} /></label>
        <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={t.active} onChange={(e) => setT({ ...t, active: e.target.checked })} />Aktivt</label>
      </div>
      {teamErr.length > 0 && <div className="alert err small" role="alert"><div>{teamErr.map((m) => <div key={m}>{m}</div>)}</div></div>}
      <div className="row"><button className="primary" disabled={busy || !t.name.trim() || teamErr.length > 0} onClick={save}>Lagre</button><button onClick={onDone}>Avbryt</button>
        {item.id && <button className="danger" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => confirm(`Slette «${item.data.name}»? Det går bare hvis laget aldri er brukt. Ellers fjerner du haken for «Aktivt».`) && run(async () => { await api.deleteUnused({ clubId, kind: 'team', id: item.id }); onDone(); }, 'Laget er slettet')}>Slett</button>}
      </div>
    </div>
  );
}

// ---------------- Personer ----------------

function People() {
  const { clubId, teams, teamById } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const [members, setMembers] = useState<WithId<Member>[]>([]);
  const [invites, setInvites] = useState<WithId<Invite>[]>([]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'leader' | 'admin'>('leader');
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [titles, setTitles] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const toast = useToast();
  /** Sender invitasjon på e-post. Feiler e-posten, må baneansvarlig sende adressen selv. */
  const invite = (to: string, again: boolean) => void run(async () => {
    const r = await api.sendInvite({ clubId, email: to });
    toast(r.emailed
      ? `${again ? 'Invitasjonen er sendt på nytt' : 'Personen er lagt til, og invitasjonen er sendt'} til ${to}.`
      : `${again ? '' : 'Personen er lagt til. '}E-posten kunne ikke sendes nå. Send ${location.origin}/c/${clubId} til ${to} selv.`);
  });

  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'members'), (s) => setMembers(s.docs.map((d) => ({ id: d.id, data: d.data() as Member })).sort((a, b) => a.data.name.localeCompare(b.data.name, 'nb'))), () => {}), [clubId]);
  useEffect(() => onSnapshot(collection(db, 'clubs', clubId, 'invites'), (s) => setInvites(s.docs.map((d) => ({ id: d.id, data: d.data() as Invite }))), () => {}), [clubId]);

  // Klubber fra før speilingen av trenere og ledere (staff) fantes: lag den én gang, så lagsidene viser dem.
  useEffect(() => {
    if (!members.length) return;
    let stop = false;
    getDocs(collection(db, 'clubs', clubId, 'staff')).then((s) => {
      if (!stop && s.size !== members.length) void api.syncStaff({ clubId }).catch(() => {});
    }).catch(() => {});
    return () => { stop = true; };
  }, [clubId, members.length]);

  const teamNames = (ids: string[]) => ids.map((id) => teamById.get(id)?.name ?? id).join(', ') || '–';
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());

  const TeamChips = ({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) => (
    <div className="stack" style={{ gap: 8 }}>
      {groupTeams(teams.filter((t) => t.data.active)).map((g) => (
        <div key={g.group || '-'} className="stack" style={{ gap: 4 }}>
          {g.group && <span className="small muted">{g.group}</span>}
          <div className="row" style={{ gap: 6 }}>
            {g.teams.map((t) => (
              <button key={t.id} type="button" className="small" aria-pressed={value.includes(t.id)}
                style={value.includes(t.id) ? { background: 'var(--brand)', color: '#fff', borderColor: 'var(--brand)' } : undefined}
                onClick={() => onChange(value.includes(t.id) ? value.filter((x) => x !== t.id) : [...value, t.id])}>{t.data.name}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="cal-layout">
      <div className="cal-main stack" style={{ gap: 18 }}>
        <div className="card">
          <h2>Personer med tilgang</h2>
          <div className="scroll-x">
            <table className="table">
              <thead><tr><th>Navn</th><th>Rolle og tilgang</th><th>Lag</th><th><span className="sr-only">Handling</span></th></tr></thead>
              <tbody>
                {members.map((m) => edit === m.id ? (
                  <MemberEdit key={m.id} clubId={clubId} m={m} self={m.id === user?.uid} TeamChips={TeamChips} onDone={() => setEdit(null)} />
                ) : (
                  <tr key={m.id}>
                    <td><strong>{m.data.name}</strong><br /><span className="small muted">{m.data.email}</span></td>
                    <td>{m.data.titles?.length ? titleText(m.data.titles) : m.data.role === 'admin' ? '' : 'Lagleder'}{m.data.role === 'admin' && <>{m.data.titles?.length ? <br /> : null}<span className="pill">Baneansvarlig</span></>}</td>
                    <td>{teamNames(m.data.teamIds)}</td>
                    <td style={{ textAlign: 'right' }}><button className="small" onClick={() => setEdit(m.id)}>Endre</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {invites.length > 0 && (
          <div className="card">
            <h2>Invitert, ikke logget inn ennå</h2>
            <ul className="list">
              {invites.map((i) => (
                <li key={i.id} className="spread">
                  <div className="grow"><strong>{i.data.name || i.data.email}</strong> <span className="small muted">{i.data.email} · {[i.data.titles?.length ? titleText(i.data.titles).toLowerCase() : '', i.data.role === 'admin' ? 'baneansvarlig' : ''].filter(Boolean).join(', ') || 'lagleder'} · {teamNames(i.data.teamIds)}{i.data.sentAt ? ` · sendt ${new Date(i.data.sentAt).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' })}` : ' · ikke sendt på e-post'}</span></div>
                  <button className="small" disabled={busy} onClick={() => invite(i.data.email, true)}>{i.data.sentAt ? 'Send på nytt' : 'Send invitasjon'}</button>
                  <button className="small" disabled={busy} onClick={() => run(() => deleteDoc(doc(db, 'clubs', clubId, 'invites', i.id)), 'Invitasjonen er slettet')}>Slett</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <aside>
        <div className="card">
          <h2>Legg til person</h2>
          <p className="small muted" style={{ margin: 0 }}>Personen får en invitasjon på e-post, og får tilgang første gang de logger inn med denne e-postadressen (Google eller lenke på e-post).</p>
          <label className="field">E-post<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="navn@eksempel.no" /></label>
          <label className="field">Navn<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <TitleChips value={titles} onChange={setTitles} />
          <div className="stack" style={{ gap: 6 }}><span className="small" style={{ fontWeight: 600 }}>Lag</span><TeamChips value={teamIds} onChange={setTeamIds} /></div>
          <AccessSelect value={role} onChange={setRole} />
          <button className="primary" disabled={busy || !emailOk} onClick={() => {
            const e = email.trim().toLowerCase();
            void run(async () => {
              await setDoc(doc(db, 'clubs', clubId, 'invites', e), { email: e, name: name.trim(), role, teamIds, ...(titles.length ? { titles } : {}), createdAt: Date.now(), createdBy: user!.uid });
              setEmail(''); setName(''); setTeamIds([]); setTitles([]);
            }).then((ok) => { if (ok) invite(e, false); });
          }}>Legg til</button>
        </div>
        <TeamRolesCard />
        <PeopleImport members={members} invites={invites} />
      </aside>
    </div>
  );
}

/** Klubbens liste over roller rundt lagene. */
function TeamRolesCard() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const list = teamRoles(club);
  const [label, setLabel] = useState('');
  const save = (next: string[]) => run(() => updateDoc(doc(db, 'clubs', clubId), { teamRoles: next }), 'Rollene er lagret');
  const clean = label.trim().slice(0, 40);
  const dup = list.some((r) => r.toLowerCase() === clean.toLowerCase());
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2>Roller på lagene</h2>
      <p className="small muted" style={{ margin: 0 }}>Rollene vises på lagsiden for alle i klubben, så de ser hvem som er trener, lagleder og så videre. De styrer ikke hva personen har tilgang til.</p>
      <ul className="list">
        {list.map((r, i) => (
          <li key={r} className="spread">
            <span>{r}</span>
            <span className="row" style={{ gap: 4 }}>
              <button className="small ghost" disabled={busy || i === 0} aria-label={`Flytt ${r} opp`} onClick={() => save(list.map((x, j) => (j === i - 1 ? r : j === i ? list[i - 1] : x)))}>↑</button>
              <button className="small ghost" disabled={busy || list.length <= 1} onClick={() => confirm(`Fjerne rollen «${r}» fra listen? Personer som har den, beholder den til du endrer dem.`) && save(list.filter((x) => x !== r))}>Fjern</button>
            </span>
          </li>
        ))}
      </ul>
      {list.length < MAX_TEAM_ROLES && (
        <div className="row">
          <input aria-label="Ny rolle" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Keepertrener" style={{ flex: 1, minWidth: 0 }} />
          <button className="small" disabled={busy || clean.length < 2 || dup} onClick={() => { void save([...list, clean]); setLabel(''); }}>Legg til</button>
        </div>
      )}
    </div>
  );
}

/** Rollene rundt lagene (trener, lagleder …). Flere kan velges. Klubben bestemmer listen under Innstillinger. */
function TitleChips({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { club } = useClub();
  const roles = [...new Set([...teamRoles(club), ...value])];
  return (
    <fieldset className="fieldset" style={{ padding: '8px 12px' }}>
      <legend className="small" style={{ fontWeight: 600 }}>Rolle på laget</legend>
      <div className="row" style={{ gap: 6 }}>
        {roles.map((r) => (
          <label key={r} className="check small" style={{ marginRight: 8 }}>
            <input type="checkbox" checked={value.includes(r)} onChange={() => onChange(value.includes(r) ? value.filter((x) => x !== r) : [...value, r].slice(0, MAX_TITLES))} />{r}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Tilgang i appen. Rollen på laget over styrer ikke tilgangen. */
function AccessSelect({ value, disabled, onChange }: { value: Member['role']; disabled?: boolean; onChange: (v: Member['role']) => void }) {
  return (
    <label className="field">Tilgang
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Member['role'])}>
        <option value="leader">Lagene sine (booke, spillere, dugnad)</option>
        <option value="admin">Baneansvarlig (alt i klubben)</option>
      </select>
    </label>
  );
}

function MemberEdit({ clubId, m, self, TeamChips, onDone }: { clubId: string; m: WithId<Member>; self: boolean; TeamChips: (p: { value: string[]; onChange: (v: string[]) => void }) => ReactNode; onDone: () => void }) {
  const { busy, run } = useRun();
  const [role, setRole] = useState(m.data.role);
  const [teamIds, setTeamIds] = useState(m.data.teamIds);
  const [titles, setTitles] = useState(m.data.titles ?? []);
  const [name, setName] = useState(m.data.name);
  return (
    <tr>
      <td colSpan={4}>
        <div className="stack">
          <div className="grid-2">
            <label className="field">Navn<input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <AccessSelect value={role} disabled={self} onChange={setRole} />
          </div>
          <TitleChips value={titles} onChange={setTitles} />
          <TeamChips value={teamIds} onChange={setTeamIds} />
          <div className="row">
            <button className="primary small" disabled={busy} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId, 'members', m.id), { role, teamIds, titles, name: name.trim() }).then(onDone), 'Lagret')}>Lagre</button>
            <button className="small" onClick={onDone}>Avbryt</button>
            {!self && <button className="small danger" disabled={busy} onClick={() => confirm(`Fjerne tilgangen til ${m.data.name}?`) && run(() => deleteDoc(doc(db, 'clubs', clubId, 'members', m.id)).then(onDone), 'Tilgangen er fjernet')}>Fjern tilgang</button>}
          </div>
        </div>
      </td>
    </tr>
  );
}

// ---------------- Innstillinger ----------------

function Settings() {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const [s, setS] = useState({
    name: club?.name ?? '', shortName: club?.shortName ?? '', primaryColor: club?.primaryColor ?? '#2B6E1F', logoUrl: club?.logoUrl ?? '',
    bookingMode: club?.bookingMode ?? 'direct', lockerRooms: (club?.lockerRooms ?? []).join(', '),
    dayStartHour: club?.dayStartHour ?? 15, dayEndHour: club?.dayEndHour ?? 22,
    reminders: club?.reminders !== false,
    carpool: club?.carpool?.enabled !== false,
  });
  return (
    <div className="stack" style={{ gap: 18 }}>
    <SubscriptionCard clubId={clubId} />
    <AiKeyCard clubId={clubId} />
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>Innstillinger for klubben</h2>
      <div className="grid-2">
        <label className="field">Navn<input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></label>
        <label className="field">Kortnavn<input value={s.shortName} onChange={(e) => setS({ ...s, shortName: e.target.value })} placeholder="F.eks. EIL" /></label>
        <label className="field">Hovedfarge<input type="color" value={s.primaryColor} onChange={(e) => setS({ ...s, primaryColor: e.target.value })} style={{ padding: 4 }} /></label>
      </div>
      <div className="field">
        <span>Logo</span>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {s.logoUrl ? <img src={s.logoUrl} alt="Logo" className="logo-preview" /> : <span className="logo-preview empty" aria-hidden>?</span>}
          <label className="btn small">
            Last opp logo
            <input type="file" accept="image/*" className="sr-only" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try { setS({ ...s, logoUrl: await logoFromFile(f) }); toast('Logoen er klar. Trykk «Lagre» for å ta den i bruk.'); } catch (err) { toast((err as Error).message); }
            }} />
          </label>
          {s.logoUrl && <button type="button" className="small" onClick={() => setS({ ...s, logoUrl: '' })}>Fjern</button>}
        </div>
        <details className="small">
          <summary>Eller lim inn en lenke til logoen</summary>
          <input aria-label="Lenke til logo" value={s.logoUrl.startsWith('data:') ? '' : s.logoUrl} onChange={(e) => setS({ ...s, logoUrl: e.target.value })} placeholder="https://…/logo.png" />
        </details>
        <span className="small muted">Kvadratisk logo med gjennomsiktig bakgrunn blir best. Bildet skaleres ned automatisk.</span>
      </div>
      <label className="field">Booking fra lagledere
        <select value={s.bookingMode} onChange={(e) => setS({ ...s, bookingMode: e.target.value as BookingMode })}>
          <option value="direct">Bekreftes med en gang</option>
          <option value="approval">Må godkjennes av baneansvarlig</option>
        </select>
      </label>
      <label className="field">Garderober (kommaseparert)<input value={s.lockerRooms} onChange={(e) => setS({ ...s, lockerRooms: e.target.value })} placeholder="1, 2, 3, 4, Dommer" /></label>
      <div className="grid-2">
        <label className="field">Kalenderen viser fra kl.<input type="number" min={0} max={23} value={s.dayStartHour} onChange={(e) => setS({ ...s, dayStartHour: Number(e.target.value) })} /></label>
        <label className="field">til kl.<input type="number" min={1} max={24} value={s.dayEndHour} onChange={(e) => setS({ ...s, dayEndHour: Number(e.target.value) })} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={s.reminders} onChange={(e) => setS({ ...s, reminders: e.target.checked })} />Send påminnelse til lagledere kl. 17 dagen før</label>
      <label className="check"><input type="checkbox" checked={s.carpool} onChange={(e) => setS({ ...s, carpool: e.target.checked })} />Vis samkjøring til bortekamper på lagsidene (foreldre tilbyr eller ber om plass i bilen, med bare fornavn)</label>
      <button className="primary" disabled={busy || !s.name.trim() || s.dayEndHour <= s.dayStartHour} onClick={() => run(() => updateDoc(doc(db, 'clubs', clubId), {
        name: s.name.trim(), shortName: s.shortName.trim(), primaryColor: s.primaryColor, logoUrl: s.logoUrl.trim(), bookingMode: s.bookingMode,
        lockerRooms: s.lockerRooms.split(',').map((x) => x.trim()).filter(Boolean), dayStartHour: Math.round(s.dayStartHour), dayEndHour: Math.round(s.dayEndHour), reminders: s.reminders, carpool: { enabled: s.carpool },
      }), 'Innstillingene er lagret')}>Lagre</button>
    </div>
    <GroupColors />
    </div>
  );
}

/** Farge per gruppe av lag og baner. Lagres med en gang man velger. */
function GroupColors() {
  const { clubId, club, teamGroupColors, fieldGroupColors } = useClub();
  const { busy, run } = useRun();
  const set = (kind: 'teams' | 'fields', group: string, key: string | null) => {
    const cur = { teams: { ...(club?.groupColors?.teams ?? {}) }, fields: { ...(club?.groupColors?.fields ?? {}) } };
    if (key) cur[kind][group] = key; else delete cur[kind][group];
    // Fjern valg for grupper som ikke finnes lenger.
    const exists = (k: 'teams' | 'fields', g: string) => (k === 'teams' ? teamGroupColors : fieldGroupColors).has(g);
    for (const k of ['teams', 'fields'] as const) for (const g of Object.keys(cur[k])) if (!exists(k, g)) delete cur[k][g];
    return run(() => updateDoc(doc(db, 'clubs', clubId), { groupColors: cur }), 'Fargen er lagret');
  };
  const section = (kind: 'teams' | 'fields', title: string, map: Map<string, GroupColor>, hint: string) => (
    <div className="stack" style={{ gap: 10 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>{title}</h3>
      {map.size === 0 ? <p className="small muted" style={{ margin: 0 }}>{hint}</p> : [...map].map(([g, c]) => {
        const chosen = club?.groupColors?.[kind]?.[g];
        return (
          <div key={g} className="spread" style={{ alignItems: 'center', gap: 12 }}>
            <span style={{ minWidth: 120 }}><strong>{g}</strong>{!chosen && <span className="small muted"> · automatisk</span>}</span>
            <div className="swatch-pick" role="group" aria-label={`Farge for ${g}`}>
              {GROUP_PALETTE.map((p) => (
                <button key={p.key} type="button" title={p.label} aria-label={p.label} aria-pressed={c.key === p.key} disabled={busy}
                  style={colorVars(p)} onClick={() => set(kind, g, p.key === chosen ? null : p.key)} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>Farger på grupper</h2>
      <p className="small muted" style={{ margin: 0 }}>Hver gruppe av lag og baner får en farge i kalenderen og på lagsidene. Grupper uten valg får en farge automatisk. Trykk på valgt farge igjen for å gå tilbake til automatisk.</p>
      {section('teams', 'Lag', teamGroupColors, 'Ingen lag har gruppe ennå. Sett gruppe under Lag.')}
      <p className="small muted" style={{ margin: 0 }}>Lag får fargen til fargegruppen sin (for eksempel «8–9 år»), eller til gruppen når de ikke har fargegruppe. Fargegruppe settes på hvert lag under Lag.</p>
      {section('fields', 'Baner', fieldGroupColors, 'Ingen baner har gruppe ennå. Sett gruppe under Baner.')}
    </div>
  );
}

// ---------------- Logg ----------------

function Log() {
  const { clubId } = useClub();
  const [items, setItems] = useState<WithId<{ at: number; text: string; action: string }>[]>([]);
  useEffect(() => onSnapshot(query(collection(db, 'clubs', clubId, 'log'), orderBy('at', 'desc'), limit(100)), (s) =>
    setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as { at: number; text: string; action: string } }))), () => {}), [clubId]);
  return (
    <div className="card">
      <h2>Logg over endringer</h2>
      {items.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Ingen endringer ennå.</p> : (
        <ul className="list">
          {items.map((i) => (
            <li key={i.id} style={{ alignItems: 'flex-start' }}>
              <span className="small muted" style={{ width: 120, flex: 'none' }}>{formatDayShort(osloDay(i.data.at))} {osloTime(i.data.at)}</span>
              <span className="small">{i.data.text}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted" style={{ margin: 0 }}><Icon.check /> Loggen viser de 100 siste endringene.</p>
    </div>
  );
}
