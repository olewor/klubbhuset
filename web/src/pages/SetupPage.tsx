// Oppstartsveiviser for en ny klubb: klubben, baner, lag, lagledere. Hvert steg kan hoppes over,
// og alt kan endres senere under Admin. Skriver med de samme reglene som Admin-skjemaene.
import { FormEvent, ReactNode, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub } from '../club';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { api } from '../api';
import { logoFromFile } from '../logo';
import { CenterSpinner, useToast } from '../components/ui';
import { ClubLayout } from '../components/Layout';
import { freeId, slug } from './AdminPage';
import type { BookingMode, Field, PartCount, Team } from '@shared/model';

const STEPS = [
  ['klubb', 'Klubben'],
  ['baner', 'Baner'],
  ['lag', 'Lag'],
  ['personer', 'Lagledere'],
  ['ferdig', 'Ferdig'],
] as const;
type Step = (typeof STEPS)[number][0];

export function SetupPage() {
  const { clubId, club, isAdmin, loading } = useClub();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const step = (STEPS.find(([id]) => id === params.get('steg'))?.[0] ?? 'klubb') as Step;
  const index = STEPS.findIndex(([id]) => id === step);
  const go = (s: Step) => { setParams({ steg: s }); window.scrollTo(0, 0); };
  const next = () => go(STEPS[Math.min(index + 1, STEPS.length - 1)][0]);

  if (loading) return <CenterSpinner />;
  if (!user || !isAdmin) return <Navigate to={`/c/${clubId}`} replace />;

  return (
    <ClubLayout narrow>
      <div className="setup-card card">
        <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h1 className="display" style={{ fontSize: 30, margin: 0 }}>Kom i gang med {club?.shortName || club?.name}</h1>
          <Link className="small" to={`/c/${clubId}/admin`}>Hopp over og gå til Admin</Link>
        </div>
        <ol className="setup-steps" aria-label="Steg">
          {STEPS.map(([id, label], i) => (
            <li key={id} className={i < index ? 'done' : i === index ? 'now' : ''} aria-current={i === index ? 'step' : undefined}>
              <button type="button" onClick={() => go(id)}><span className="n">{i < index ? '✓' : i + 1}</span>{label}</button>
            </li>
          ))}
        </ol>
        {step === 'klubb' && <ClubStep onNext={next} />}
        {step === 'baner' && <FieldsStep onNext={next} />}
        {step === 'lag' && <TeamsStep onNext={next} />}
        {step === 'personer' && <PeopleStep onNext={next} />}
        {step === 'ferdig' && <DoneStep />}
      </div>
    </ClubLayout>
  );
}

function StepHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <h2 style={{ margin: 0 }}>{title}</h2>
      <p className="muted" style={{ margin: 0 }}>{children}</p>
    </div>
  );
}

function Nav({ onNext, label = 'Neste', disabled }: { onNext: () => void; label?: string; disabled?: boolean }) {
  return <div className="row setup-nav"><button type="button" className="primary big" disabled={disabled} onClick={onNext}>{label}</button></div>;
}

// ---------- 1. Klubben ----------

function ClubStep({ onNext }: { onNext: () => void }) {
  const { clubId, club } = useClub();
  const { busy, run } = useRun();
  const toast = useToast();
  const [s, setS] = useState({
    name: club?.name ?? '', shortName: club?.shortName ?? '', primaryColor: club?.primaryColor ?? '#2B6E1F',
    logoUrl: club?.logoUrl ?? '', bookingMode: (club?.bookingMode ?? 'direct') as BookingMode,
  });
  const save = () => void run(async () => {
    await updateDoc(doc(db, 'clubs', clubId), { name: s.name.trim(), shortName: s.shortName.trim(), primaryColor: s.primaryColor, logoUrl: s.logoUrl, bookingMode: s.bookingMode });
  }).then((ok) => { if (ok) onNext(); });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <StepHead title="1. Klubben">Navn, farge og logo vises i menyen, på infoskjermen og på lagsidene.</StepHead>
      <div className="grid-2">
        <label className="field">Klubbens navn<input value={s.name} maxLength={100} onChange={(e) => setS({ ...s, name: e.target.value })} /></label>
        <label className="field">Kortnavn (vises i menyen)<input value={s.shortName} maxLength={30} placeholder="F.eks. EIL" onChange={(e) => setS({ ...s, shortName: e.target.value })} /></label>
      </div>
      <div className="row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label className="field" style={{ width: 140 }}>Hovedfarge<input type="color" value={s.primaryColor} onChange={(e) => setS({ ...s, primaryColor: e.target.value })} style={{ padding: 4 }} /></label>
        <div className="field">
          <span>Logo</span>
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            {s.logoUrl ? <img src={s.logoUrl} alt="Logo" className="logo-preview" /> : <span className="logo-preview empty" aria-hidden>?</span>}
            <label className="btn small">Last opp logo
              <input type="file" accept="image/*" className="sr-only" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (!f) return;
                try { setS({ ...s, logoUrl: await logoFromFile(f) }); } catch (err) { toast((err as Error).message); }
              }} />
            </label>
          </div>
        </div>
      </div>
      <fieldset className="stack setup-choice" style={{ gap: 6 }}>
        <legend>Når lagledere booker en bane</legend>
        <label className="check"><input type="radio" name="mode" checked={s.bookingMode === 'direct'} onChange={() => setS({ ...s, bookingMode: 'direct' })} />Bekreftes med en gang (anbefalt). Dobbeltbooking er umulig uansett.</label>
        <label className="check"><input type="radio" name="mode" checked={s.bookingMode === 'approval'} onChange={() => setS({ ...s, bookingMode: 'approval' })} />Må godkjennes av baneansvarlig først.</label>
      </fieldset>
      <Nav onNext={save} label="Lagre og gå videre" disabled={busy || !s.name.trim()} />
    </div>
  );
}

// ---------- 2. Baner ----------

const FIELD_TYPES: Array<{ label: string; group: string; parts: PartCount; resource?: boolean }> = [
  { label: 'Kunstgress', group: 'Kunstgress', parts: 4 },
  { label: 'Gress', group: 'Gress', parts: 4 },
  { label: 'Hall', group: 'Hall', parts: 2 },
  { label: 'Rom (møterom, klubbhus)', group: 'Rom', parts: 1 },
  { label: 'Utstyr (minibuss, ballmaskin)', group: 'Utstyr', parts: 1, resource: true },
];

function FieldsStep({ onNext }: { onNext: () => void }) {
  const { clubId, fields } = useClub();
  const { busy, run } = useRun();
  const [name, setName] = useState('');
  const [type, setType] = useState(0);
  const [parts, setParts] = useState<PartCount>(4);
  const active = fields.filter((f) => f.data.active);
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = FIELD_TYPES[type];
    void run(async () => {
      const data: Field = { name: name.trim(), group: t.group, parts: t.resource ? 1 : parts, order: fields.length + 1, matchNames: [], active: true, favorite: !t.resource };
      if (t.resource) data.resource = true;
      await setDoc(doc(db, 'clubs', clubId, 'fields', await freeId(`clubs/${clubId}/fields`, slug(data.name))), data);
      setName('');
    }, `${name.trim()} er lagt til`);
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <StepHead title="2. Baner, haller og rom">Legg inn det lagene booker. En bane kan deles i halve og kvarte, så flere lag kan trene samtidig.</StepHead>
      {active.length > 0 && (
        <ul className="setup-list">{active.map((f) => <li key={f.id}><strong>{f.data.name}</strong> <span className="small muted">{f.data.group}{f.data.resource ? '' : ` · ${f.data.parts === 1 ? 'bare hel' : f.data.parts === 2 ? 'hel og halv' : 'hel, halv og kvart'}`}</span></li>)}</ul>
      )}
      <form className="setup-add" onSubmit={add}>
        <label className="field">Navn<input required value={name} maxLength={60} placeholder="Kunstgress 1" onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Type
          <select value={type} onChange={(e) => { const i = Number(e.target.value); setType(i); setParts(FIELD_TYPES[i].parts); }}>
            {FIELD_TYPES.map((t, i) => <option key={t.label} value={i}>{t.label}</option>)}
          </select>
        </label>
        {!FIELD_TYPES[type].resource && (
          <label className="field">Kan deles i
            <select value={parts} onChange={(e) => setParts(Number(e.target.value) as PartCount)}>
              <option value={4}>Hel, halv og kvart</option>
              <option value={2}>Hel og halv</option>
              <option value={1}>Bare hel</option>
            </select>
          </label>
        )}
        <button className="primary" type="submit" disabled={busy || !name.trim()}>Legg til</button>
      </form>
      <p className="small muted" style={{ margin: 0 }}>Delingen kan ikke endres senere. Navnet banen har på fotball.no, utleie og mer legger du inn under Admin → Baner og utstyr.</p>
      <Nav onNext={onNext} label={active.length ? 'Neste' : 'Hopp over'} disabled={busy} />
    </div>
  );
}

// ---------- 3. Lag ----------

function TeamsStep({ onNext }: { onNext: () => void }) {
  const { clubId, teams } = useClub();
  const { busy, run } = useRun();
  const [name, setName] = useState('');
  const [group, setGroup] = useState('Barn');
  const [ical, setIcal] = useState('');
  const own = teams.filter((t) => t.data.active && !t.data.external);
  const add = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const data: Team = { name: name.trim(), group, colorGroup: '', icalUrl: ical.trim(), matchBlockMinutes: group === 'Barn' ? 75 : 120, warmupMinutes: 30, matchParts: [], active: true, order: teams.length + 1 };
      await setDoc(doc(db, 'clubs', clubId, 'teams', await freeId(`clubs/${clubId}/teams`, slug(data.name))), data);
      setName(''); setIcal('');
    }, `${name.trim()} er lagt til`);
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <StepHead title="3. Lag">Legg inn lagene i klubben. Med kalenderlenken fra fotball.no kommer hjemmekampene inn i kalenderen av seg selv hver natt.</StepHead>
      {own.length > 0 && <ul className="setup-list">{own.map((t) => <li key={t.id}><strong>{t.data.name}</strong> <span className="small muted">{t.data.group}{t.data.icalUrl ? ' · kamper fra fotball.no' : ''}</span></li>)}</ul>}
      <form className="setup-add" onSubmit={add}>
        <label className="field">Navn<input required value={name} maxLength={60} placeholder="G2014" onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Gruppe
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option>Barn</option><option>Ungdom</option><option>Voksen</option>
          </select>
        </label>
        <label className="field setup-wide">Kalenderlenke fra fotball.no (valgfritt)<input value={ical} placeholder="webcal://www.fotball.no/…" onChange={(e) => setIcal(e.target.value)} /></label>
        <button className="primary" type="submit" disabled={busy || !name.trim()}>Legg til</button>
      </form>
      <details className="small">
        <summary>Hvor finner jeg kalenderlenken?</summary>
        <p style={{ margin: '6px 0 0' }}>Søk opp laget på fotball.no, åpne «Kamper» og trykk «Abonner på kalender». Kopier lenken og lim den inn her. Har du mange lag i et regneark, kan du bruke «Importer med AI» under Admin → Lag i stedet.</p>
      </details>
      <Nav onNext={onNext} label={own.length ? 'Neste' : 'Hopp over'} disabled={busy} />
    </div>
  );
}

// ---------- 4. Lagledere ----------

function PeopleStep({ onNext }: { onNext: () => void }) {
  const { clubId, teams } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [teamId, setTeamId] = useState('');
  const [role, setRole] = useState<'leader' | 'admin'>('leader');
  const [added, setAdded] = useState<string[]>([]);
  const own = teams.filter((t) => t.data.active && !t.data.external);
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const add = (e: FormEvent) => {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    let emailed = false;
    void run(async () => {
      await setDoc(doc(db, 'clubs', clubId, 'invites', em), { email: em, name: name.trim(), role, teamIds: role === 'leader' && teamId ? [teamId] : [], createdAt: Date.now(), createdBy: user!.uid });
      emailed = (await api.sendInvite({ clubId, email: em })).emailed;
    }).then((done) => {
      if (!done) return;
      setAdded([...added, `${name.trim() || em}${emailed ? '' : ' (send lenken selv)'}`]);
      setEmail(''); setName('');
      toast(emailed ? `Invitasjon sendt til ${em}` : `Lagt til. E-posten kunne ikke sendes; send ${location.origin}/c/${clubId} til ${em} selv.`);
    });
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <StepHead title="4. Lagledere og trenere">De får en invitasjon på e-post og kan booke for laget sitt når de logger inn. Flere lag per person og flere baneansvarlige legger du til under Admin → Personer.</StepHead>
      {added.length > 0 && <ul className="setup-list">{added.map((a) => <li key={a}>{a}</li>)}</ul>}
      <form className="setup-add" onSubmit={add}>
        <label className="field">E-post<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="navn@eksempel.no" /></label>
        <label className="field">Navn<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Rolle
          <select value={role} onChange={(e) => setRole(e.target.value as 'leader' | 'admin')}>
            <option value="leader">Lagleder / trener</option>
            <option value="admin">Baneansvarlig (admin)</option>
          </select>
        </label>
        {role === 'leader' && (
          <label className="field">Lag
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Velg lag</option>
              {own.map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}
            </select>
          </label>
        )}
        <button className="primary" type="submit" disabled={busy || !ok || (role === 'leader' && !teamId)}>Inviter</button>
      </form>
      {own.length === 0 && <p className="small muted" style={{ margin: 0 }}>Legg inn lag i forrige steg for å kunne velge lag for laglederne.</p>}
      <Nav onNext={onNext} label={added.length ? 'Neste' : 'Hopp over'} disabled={busy} />
    </div>
  );
}

// ---------- 5. Ferdig ----------

function DoneStep() {
  const { clubId, fields, teams } = useClub();
  const { busy, run } = useRun();
  const hasIcal = teams.some((t) => t.data.icalUrl);
  const link = (to: string, title: string, text: string) => (
    <Link className="setup-next card" to={`/c/${clubId}${to}`}><strong>{title}</strong><span className="small muted">{text}</span></Link>
  );
  return (
    <div className="stack" style={{ gap: 14 }}>
      <StepHead title="Klubben er klar">
        {fields.length} {fields.length === 1 ? 'bane' : 'baner'} og {teams.length} lag er lagt inn. Her er det vanlige å gjøre videre:
      </StepHead>
      {hasIcal && (
        <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="primary" disabled={busy} onClick={() => void run(async () => { await api.syncMatchesNow({ clubId }); }, 'Kampene er hentet')}>{busy ? 'Henter …' : 'Hent kamper fra fotball.no nå'}</button>
          <span className="small muted">Ellers hentes de i natt.</span>
        </div>
      )}
      <div className="setup-grid">
        {link('/admin?fane=treningstider', 'Fordel treningstider', 'Be lagene om ønsker, og legg faste tider inn i kalenderen med ett trykk.')}
        {link('', 'Se kalenderen', 'Banekalenderen er åpen for alle. Del lenken med lagene.')}
        {link('/admin?fane=oversikt', 'Infoskjerm i klubbhuset', 'Adressen til skjermen står under Admin → Oversikt.')}
        {link('/admin?fane=innstillinger', 'Flere innstillinger', 'Garderober, åpningstider, påminnelser, AI-nøkkel og abonnement.')}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Du finner denne veiviseren igjen under Admin → Oversikt. Trykk «Hjelp» øverst hvis du lurer på noe.</p>
    </div>
  );
}
