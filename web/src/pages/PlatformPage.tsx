import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, updateDoc, where } from 'firebase/firestore';
import { useAuth, logout } from '../auth';
import { api, type CaseKind, type ClubOverview } from '../api';
import { db } from '../firebase';
import { CenterSpinner, Spinner } from '../components/ui';
import { useRun } from '../useRun';
import {
  DEFAULT_TRIAL_ENDS, PLAN_LABEL, incomeForecast, STATUS_LABEL, invoiceCsv, invoiceLines, trialNoticeDate, formatOrgNumber,
  type Billing, type Plan, type SubscriptionStatus,
} from '@shared/subscription';
import { addMonths, osloDay } from '@shared/time';
import { USAGE_KEYS, summarizeUsage, type UsageKey, type UsageMonth } from '@shared/appStats';
import { CASE_STATUS_LABEL, SUGGESTION_AREAS, type CaseReply, type CaseStatus, type HelpChat, type HelpMessage, type SuggestionArea } from '@shared/platform';

const TABS = [
  ['klubber', 'Klubber'],
  ['support', 'Support'],
  ['henvendelser', 'Nettsiden'],
  ['forslag', 'Forslag'],
  ['ai', 'AI-samtaler'],
  ['faktura', 'Fakturagrunnlag'],
  ['bruk', 'Bruk'],
] as const;

const dateTime = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString('nb-NO', { timeZone: 'Europe/Oslo', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
const date = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString('nb-NO', { timeZone: 'Europe/Oslo', day: 'numeric', month: 'short', year: 'numeric' }) : '–';

/** Driftssiden for leverandøren: alle klubber, supportsaker, henvendelser og AI-samtaler. */
export function PlatformPage() {
  const { user, loading, platformAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('fane') ?? 'klubber';

  if (loading) return <CenterSpinner />;
  if (!user || !platformAdmin) {
    return (
      <div className="center-page">
        <div className="card" style={{ width: 'min(480px, 100%)' }}>
          <h1 style={{ fontSize: 24, margin: 0 }}>Driftssiden</h1>
          <p style={{ margin: 0 }}>{user ? 'Du har ikke tilgang til driftssiden.' : 'Logg inn for å bruke driftssiden.'}</p>
          {!user && <Link className="btn primary" to="/logg-inn?neste=%2Fdrift">Logg inn</Link>}
          <Link to="/">Til forsiden</Link>
        </div>
      </div>
    );
  }
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/drift" className="brand"><span className="brand-mark" aria-hidden="true">Lt</span><span>Lagtid drift</span></Link>
          <div className="who">
            <Link className="btn small drift-link" to="/">Til appen</Link>
            <button className="small" onClick={() => logout()}>Logg ut</button>
          </div>
        </div>
      </header>
      <main className="page">
        <h1 className="display" style={{ fontSize: 34 }}>Drift</h1>
        <div className="tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setParams({ fane: id }, { replace: true })}>{label}</button>
          ))}
        </div>
        {tab === 'klubber' && <Clubs />}
        {tab === 'support' && <Cases kind="support" />}
        {tab === 'henvendelser' && <Cases kind="contact" />}
        {tab === 'forslag' && <Cases kind="suggestion" />}
        {tab === 'ai' && <Chats />}
        {tab === 'faktura' && <Invoices />}
        {tab === 'bruk' && <Usage />}
      </main>
    </>
  );
}

// ---------------- Klubber ----------------

function slug(name: string) {
  return name.toLowerCase().normalize('NFKD').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}

function Clubs() {
  const [rows, setRows] = useState<ClubOverview[] | null>(null);
  const [edit, setEdit] = useState<ClubOverview | null>(null);
  const { busy, run } = useRun();
  const load = () => run(async () => setRows((await api.platformOverview({})).clubs));
  const navigate = useNavigate();
  const { userDoc } = useAuth();
  const openAdmin = (c: ClubOverview) => {
    if (userDoc?.clubs?.[c.id] === 'admin') { navigate(`/c/${c.id}/admin`); return; }
    if (!confirm(`Gi deg selv tilgang som baneansvarlig i ${c.name}? Klubben ser det under Personer og i loggen, og kan fjerne tilgangen.`)) return;
    void run(async () => {
      await api.platformJoinClub({ clubId: c.id });
      // Medlemskapet føres over til brukeren av en funksjon; vent litt før vi går inn.
      await new Promise((r) => setTimeout(r, 2500));
      navigate(`/c/${c.id}/admin`);
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  return (
    <div className="stack">
      {rows && rows.length > 0 && <Income rows={rows} />}
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Klubber{rows ? ` (${rows.length})` : ''}</h2>
          <button className="small" onClick={load} disabled={busy}>{busy ? 'Henter …' : 'Oppdater'}</button>
        </div>
        {!rows ? <Spinner /> : rows.length === 0 ? <p className="muted">Ingen klubber ennå.</p> : (
          <div className="table-wrap">
            <table className="drift-table">
              <thead>
                <tr>
                  <th>Klubb</th><th>Abonnement</th><th>Gratis til</th><th>Adresse</th><th className="num">Lag</th><th className="num">Personer</th>
                  <th className="num">Venter på innlogging</th><th className="num">Bookinger 30 d</th><th>Sist endret</th><th>Opprettet</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td><button className="ghost small" style={{ fontWeight: 700, padding: 0, minHeight: 0 }} onClick={() => setEdit(c)}>{c.name}</button></td>
                    <td>{c.billing ? <>{STATUS_LABEL[c.billing.status]}{c.billing.plan ? `, ${c.billing.plan === 'month' ? 'mnd' : 'halvår'}` : ''}</> : '–'}</td>
                    <td>{c.billing?.status === 'free' ? 'Varig' : c.billing?.status === 'trial' ? c.billing.trialEnds : c.billing?.status === 'cancelled' ? `Tilgang til ${c.billing.accessUntil}` : '–'}</td>
                    <td><Link to={`/c/${c.id}`}>/c/{c.id}</Link></td>
                    <td className="num">{c.teams}</td>
                    <td className="num">{c.members}</td>
                    <td className="num">{c.invites}</td>
                    <td className="num">{c.bookings30}</td>
                    <td>{date(c.lastActivity)}</td>
                    <td>{date(c.createdAt)}</td>
                    <td><button className="small" disabled={busy} onClick={() => openAdmin(c)}>Åpne som admin</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {edit && <BillingEditor key={edit.id} club={edit} onDone={() => { setEdit(null); void load(); }} />}
      <NewClub onCreated={load} />
    </div>
  );
}

const kr = (n: number) => `${n.toLocaleString('nb-NO')} kr`;
const span = (min: number, max: number) => (min === max ? kr(min) : `${kr(min)}–${kr(max)}`);

/** Potensiell inntekt per år. Klubber med gratis avtale og oppsagte regnes ikke med. */
function Income({ rows }: { rows: ClubOverview[] }) {
  const f = incomeForecast(rows.map((r) => r.billing));
  return (
    <section className="card">
      <h2 style={{ margin: 0 }}>Potensiell inntekt</h2>
      <div className="stats">
        <div className="stat"><span className="muted small">Betaler nå ({f.paying.clubs})</span><strong>{kr(f.paying.perYear)}</strong><span className="muted small">per år</span></div>
        <div className="stat"><span className="muted small">I prøveperiode ({f.trial.clubs})</span><strong>{span(f.trial.min, f.trial.max)}</strong><span className="muted small">per år hvis alle fortsetter</span></div>
        <div className="stat"><span className="muted small">Til sammen</span><strong>{span(f.total.min, f.total.max)}</strong><span className="muted small">per år, ca. {span(Math.round(f.total.min / 12), Math.round(f.total.max / 12))} per måned</span></div>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Alle beløp inkl. mva. Uten valgt betaling regnes spennet mellom halvår ({kr(2490)}/år) og månedlig ({kr(2988)}/år).
        Ikke med: {f.free} med gratis avtale, {f.cancelled} oppsagt{f.missing ? `, ${f.missing} uten abonnement (åpne klubben for å sette det)` : ''}.
      </p>
    </section>
  );
}

function BillingEditor({ club, onDone }: { club: ClubOverview; onDone: () => void }) {
  const b = club.billing;
  const [v, setV] = useState({
    status: (b?.status ?? 'trial') as SubscriptionStatus,
    plan: (b?.plan ?? '') as Plan | '',
    trialEnds: b?.trialEnds ?? DEFAULT_TRIAL_ENDS,
    billingFrom: b?.billingFrom ?? '',
    accessUntil: b?.accessUntil ?? '',
    contactName: b?.contactName ?? '',
    contactEmail: b?.contactEmail ?? '',
    orgNumber: formatOrgNumber(b?.orgNumber ?? ''),
    note: b?.note ?? '',
    platformAi: b?.platformAi ?? false,
  });
  const { busy, run } = useRun();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.platformUpdateBilling({ clubId: club.id, ...v, plan: v.plan || null, billingFrom: v.billingFrom || null, accessUntil: v.accessUntil || null });
      onDone();
    }, 'Abonnementet er lagret');
  };
  return (
    <section className="card">
      <h2 style={{ margin: 0 }}>Abonnement: {club.name}</h2>
      {!b && <p className="muted" style={{ margin: 0 }}>Klubben har ikke abonnement ennå. Lagre for å opprette det.</p>}
      {v.status === 'free' && <p className="muted" style={{ margin: 0 }}>Gratis avtale: klubben faktureres aldri, får ikke varsel om slutt på gratisperioden og kan ikke si opp selv.</p>}
      {b?.status === 'trial' && <p className="muted" style={{ margin: 0 }}>Frist for å si fra: {trialNoticeDate(v.trialEnds)}. Varsel sendes 30 dager før {v.trialEnds}.</p>}
      <form className="stack" onSubmit={save}>
        <div className="grid-2 drift-form">
          <label className="field">Status
            <select value={v.status} onChange={set('status')}>
              {(Object.keys(STATUS_LABEL) as SubscriptionStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="field">Betaling
            <select value={v.plan} onChange={set('plan')}>
              <option value="">Ikke valgt</option>
              {(Object.keys(PLAN_LABEL) as Plan[]).map((k) => <option key={k} value={k}>{PLAN_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="field">Gratis til og med<input type="date" required value={v.trialEnds} onChange={set('trialEnds')} /></label>
          <label className="field">Første fakturamåned<input type="month" value={v.billingFrom} onChange={set('billingFrom')} /></label>
          {v.status === 'cancelled' && <label className="field">Full tilgang til og med<input type="date" value={v.accessUntil} onChange={set('accessUntil')} /></label>}
          <label className="field">Kontaktperson<input value={v.contactName} onChange={set('contactName')} /></label>
          <label className="field">E-post for faktura<input type="email" value={v.contactEmail} onChange={set('contactEmail')} /></label>
          <label className="field">Organisasjonsnummer<input value={v.orgNumber} onChange={set('orgNumber')} /></label>
        </div>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={v.platformAi} onChange={(e) => setV({ ...v, platformAi: e.target.checked })} />
          Kan bruke Lagtids nøkkel til Claude for AI-forslag (ellers må klubben legge inn egen)
        </label>
        <label className="field">Merknad (bare her)<textarea value={v.note} onChange={set('note')} rows={3} placeholder="F.eks. ringt 1. juni, fortsetter med halvår" /></label>
        <div className="row">
          <button className="primary" type="submit" disabled={busy}>Lagre</button>
          <button type="button" onClick={onDone}>Lukk</button>
        </div>
      </form>
    </section>
  );
}

// ---------------- Fakturagrunnlag ----------------

function Invoices() {
  const [month, setMonth] = useState(addMonths(osloDay(Date.now()), 1).slice(0, 7));
  const [clubs, setClubs] = useState<{ id: string; name: string; billing: Billing }[] | null>(null);
  const { run } = useRun();
  useEffect(() => {
    void run(async () => {
      const [bs, cs] = await Promise.all([getDocs(collection(db, 'billing')), getDocs(collection(db, 'clubs'))]);
      const names = new Map(cs.docs.map((d) => [d.id, (d.get('name') as string) ?? d.id]));
      setClubs(bs.docs.map((d) => ({ id: d.id, name: names.get(d.id) ?? d.id, billing: d.data() as Billing })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lines = clubs ? invoiceLines(clubs, month) : [];
  const total = lines.reduce((a, l) => a + l.amount, 0);
  const download = () => {
    const blob = new Blob(['\ufeff' + invoiceCsv(lines)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fakturagrunnlag-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const overdue = (clubs ?? []).filter((c) => c.billing.status === 'trial' && c.billing.trialEnds < osloDay(Date.now()));
  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Fakturagrunnlag</h2>
        <label className="row small">Måned<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Forskuddsvis: månedlige klubber for måneden, halvår når perioden starter 1. mars eller 1. september.
        Starter et halvår midt i en periode, faktureres resten av perioden med månedspris. Alle beløp inkl. mva.
      </p>
      {overdue.length > 0 && (
        <p className="card warn" style={{ margin: 0 }}>
          Gratisperioden er ute for {overdue.map((c) => c.name).join(', ')}. Sett dem til aktiv (med betaling) eller oppsagt under Klubber.
        </p>
      )}
      {!clubs ? <Spinner /> : lines.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ingenting å fakturere for denne måneden.</p> : (
        <>
          <div className="table-wrap">
            <table className="drift-table">
              <thead><tr><th>Klubb</th><th>Kontaktperson</th><th>E-post</th><th>Org.nr.</th><th>Periode</th><th className="num">Beløp</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.clubId}>
                    <td>{l.club}</td><td>{l.contactName}</td><td>{l.contactEmail}</td><td>{formatOrgNumber(l.orgNumber)}</td>
                    <td>{l.periodFrom} – {l.periodTo}</td><td className="num">{l.amount.toLocaleString('nb-NO')} kr</td>
                  </tr>
                ))}
                <tr><td colSpan={5}><strong>Sum</strong></td><td className="num"><strong>{total.toLocaleString('nb-NO')} kr</strong></td></tr>
              </tbody>
            </table>
          </div>
          <div><button onClick={download}>Last ned CSV</button></div>
        </>
      )}
    </section>
  );
}

function NewClub({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [color, setColor] = useState('#2b6e1f');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminName, setAdminName] = useState('');
  const [trialEnds, setTrialEnds] = useState(DEFAULT_TRIAL_ENDS);
  const [orgNumber, setOrgNumber] = useState('');
  const [done, setDone] = useState<{ id: string; emailed: boolean } | null>(null);
  const { busy, run } = useRun();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api.platformCreateClub({ id: id || slug(name), name, shortName, primaryColor: color, adminEmail, adminName, trialEnds, orgNumber });
      setDone(r);
      setName(''); setShortName(''); setId(''); setIdTouched(false); setAdminEmail(''); setAdminName(''); setOrgNumber('');
      onCreated();
    }, 'Klubben er opprettet');
  };

  return (
    <section className="card">
      <h2 style={{ margin: 0 }}>Ny klubb</h2>
      <p className="muted" style={{ margin: 0 }}>
        Klubben opprettes med standardoppsett. Baneansvarlig får tilgang første gang de logger inn med e-postadressen under,
        og legger selv inn baner, lag og lagledere under «Admin».
      </p>
      {done && (
        <p className="card ok" role="status" style={{ margin: 0 }}>
          Opprettet: <Link to={`/c/${done.id}`}>/c/{done.id}</Link>.{' '}
          {done.emailed ? 'Baneansvarlig har fått e-post.' : 'E-post er ikke satt opp, så send lenken til baneansvarlig selv.'}
        </p>
      )}
      <form className="stack" onSubmit={submit}>
        <div className="grid-2 drift-form">
          <label className="field">Klubbens navn
            <input required value={name} maxLength={100} placeholder="Eksempel IL"
              onChange={(e) => { setName(e.target.value); if (!idTouched) setId(slug(e.target.value)); }} />
          </label>
          <label className="field">Kortnavn (vises i menyen)
            <input value={shortName} maxLength={30} placeholder="EIL" onChange={(e) => setShortName(e.target.value)} />
          </label>
          <label className="field">Adresse
            <input required value={id} maxLength={30} pattern="[a-z0-9\-]{2,30}" placeholder="eksempel-il"
              onChange={(e) => { setId(e.target.value.toLowerCase()); setIdTouched(true); }} />
            <span className="small muted" style={{ fontWeight: 400 }}>Klubben får adressen /c/{id || '…'}. Kan ikke endres senere.</span>
          </label>
          <label className="field">Klubbfarge
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ height: 44, padding: 4 }} />
          </label>
          <label className="field">E-post til første baneansvarlig
            <input type="email" required value={adminEmail} maxLength={200} onChange={(e) => setAdminEmail(e.target.value)} />
          </label>
          <label className="field">Navn på baneansvarlig
            <input value={adminName} maxLength={100} onChange={(e) => setAdminName(e.target.value)} />
          </label>
          <label className="field">Organisasjonsnummer
            <input value={orgNumber} inputMode="numeric" maxLength={11} onChange={(e) => setOrgNumber(e.target.value)} />
          </label>
          <label className="field">Gratis til og med
            <input type="date" required value={trialEnds} onChange={(e) => setTrialEnds(e.target.value)} />
          </label>
        </div>
        <div><button className="primary" type="submit" disabled={busy}>{busy ? 'Oppretter …' : 'Opprett klubb'}</button></div>
      </form>
    </section>
  );
}

// ---------------- Support og henvendelser ----------------

interface CaseDoc {
  email: string;
  name?: string;
  club?: string;
  clubId?: string | null;
  message: string;
  chat?: HelpMessage[];
  area?: SuggestionArea;
  status?: CaseStatus;
  replies?: CaseReply[];
  createdAt: number;
}

type Filter = 'open' | 'all' | 'closed';

const CASES: Record<CaseKind, { col: string; title: string }> = {
  support: { col: 'supportTickets', title: 'Supportsaker fra appen' },
  contact: { col: 'contactMessages', title: 'Henvendelser fra kontaktskjemaet' },
  suggestion: { col: 'suggestions', title: 'Forslagskassen' },
};

function Cases({ kind }: { kind: CaseKind }) {
  const { col, title } = CASES[kind];
  const [items, setItems] = useState<{ id: string; data: CaseDoc }[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [area, setArea] = useState<SuggestionArea | ''>('');

  useEffect(() => {
    setItems(null);
    return onSnapshot(query(collection(db, col), orderBy('createdAt', 'desc'), limit(200)),
      (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as CaseDoc }))),
      (e) => setError(e.message));
  }, [col]);

  const shown = (items ?? []).filter((c) => {
    const st = c.data.status ?? 'new';
    if (area && (c.data.area ?? 'annet') !== area) return false;
    return filter === 'all' || (filter === 'closed' ? st === 'closed' : st !== 'closed');
  });
  const newCount = (items ?? []).filter((c) => (c.data.status ?? 'new') === 'new').length;

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>
          {title}
          {newCount > 0 && <span className="badge-dot">{newCount}</span>}
        </h2>
        <div className="row">
        {kind === 'suggestion' && (
          <label className="row small">Område
            <select value={area} onChange={(e) => setArea(e.target.value as SuggestionArea | '')}>
              <option value="">Alle</option>
              {(Object.keys(SUGGESTION_AREAS) as SuggestionArea[]).map((a) => <option key={a} value={a}>{SUGGESTION_AREAS[a]}</option>)}
            </select>
          </label>
        )}
        <label className="row small">Vis
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="open">Åpne</option>
            <option value="closed">Avsluttede</option>
            <option value="all">Alle</option>
          </select>
        </label>
        </div>
      </div>
      {error && <p className="help-error">{error}</p>}
      {!items ? <Spinner /> : shown.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ingen her.</p> : (
        <div>{shown.map((c) => <CaseItem key={c.id} kind={kind} id={c.id} c={c.data} col={col} />)}</div>
      )}
      <p className="small muted" style={{ margin: 0 }}>Avsluttede saker slettes automatisk etter ett år.</p>
    </section>
  );
}

function CaseItem({ kind, id, c, col }: { kind: CaseKind; id: string; c: CaseDoc; col: string }) {
  const [reply, setReply] = useState('');
  const { busy, run } = useRun();
  const status = c.status ?? 'new';
  const club = c.clubId ? `/c/${c.clubId}` : c.club;

  const setStatus = (s: CaseStatus) => run(() => updateDoc(doc(db, col, id), { status: s, updatedAt: Date.now() }));
  const send = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { await api.platformReply({ kind, id, text: reply }); setReply(''); }, 'Svaret er sendt');
  };

  return (
    <details className="case">
      <summary>
        <span className={`pill st-${status}`}>{CASE_STATUS_LABEL[status]}</span>
        <span className="who-line">{c.name || c.email || 'Anonym'}</span>
        {c.area && <span className="pill">{SUGGESTION_AREAS[c.area] ?? c.area}</span>}
        {club && <span className="muted">{club}</span>}
        <span className="muted small">{dateTime(c.createdAt)}</span>
        <span className="muted" style={{ flexBasis: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.message}</span>
      </summary>
      <div className="case-body">
        <p style={{ margin: 0 }}>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : <span className="muted">Ingen e-post – kan ikke besvares</span>}{c.clubId && <> · <Link to={`/c/${c.clubId}`}>{c.clubId}</Link></>}{c.club && <> · {c.club}</>}</p>
        <p className="case-text">{c.message}</p>
        {c.chat && c.chat.length > 0 && (
          <details>
            <summary className="small">Samtalen med AI-hjelpen ({c.chat.length} meldinger)</summary>
            <Transcript messages={c.chat} />
          </details>
        )}
        {(c.replies ?? []).map((r, i) => (
          <p key={i} className="case-reply"><span className="small muted">Svar {dateTime(r.at)} · {r.by}</span>{'\n'}{r.text}</p>
        ))}
        <form className="stack" onSubmit={send}>
          {c.email && (
            <label className="field">Svar på e-post til {c.email}
              <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} maxLength={8000} />
            </label>
          )}
          <div className="row">
            {c.email && <button className="primary" type="submit" disabled={busy || reply.trim().length < 2}>Send svar</button>}
            <label className="row small">Status
              <select value={status} onChange={(e) => setStatus(e.target.value as CaseStatus)} disabled={busy}>
                {(Object.keys(CASE_STATUS_LABEL) as CaseStatus[]).map((s) => <option key={s} value={s}>{CASE_STATUS_LABEL[s]}</option>)}
              </select>
            </label>
          </div>
        </form>
      </div>
    </details>
  );
}

function Transcript({ messages }: { messages: HelpMessage[] }): ReactNode {
  return (
    <div className="help-log" style={{ maxHeight: 'none', minHeight: 0, marginTop: 8 }}>
      {messages.map((m, i) => <div key={i} className={`help-msg ${m.role}`}>{m.content}</div>)}
    </div>
  );
}

// ---------------- AI-samtaler ----------------

const ROLE_LABEL = { admin: 'Baneansvarlig', leader: 'Lagleder' } as const;

function Chats() {
  const [items, setItems] = useState<{ id: string; data: HelpChat }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => onSnapshot(query(collection(db, 'helpChats'), orderBy('updatedAt', 'desc'), limit(100)),
    (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as HelpChat }))),
    (e) => setError(e.message)), []);

  return (
    <section className="card">
      <h2 style={{ margin: 0 }}>Samtaler med AI-hjelpen</h2>
      <p className="muted" style={{ margin: 0 }}>
        Bruk dette til å se hva brukerne lurer på og forbedre brukerveiledningen. Samtalene viser ikke hvem brukeren er, bare klubb og rolle, og slettes etter 90 dager.
      </p>
      {error && <p className="help-error">{error}</p>}
      {!items ? <Spinner /> : items.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ingen samtaler ennå.</p> : items.map(({ id, data }) => (
        <details key={id} className="case">
          <summary>
            <span className="who-line">{data.messages.find((m) => m.role === 'user')?.content.slice(0, 90) ?? '–'}</span>
            <span className="muted small">{data.clubId ? `/c/${data.clubId}` : 'Ingen klubb'} · {data.role ? ROLE_LABEL[data.role] : 'Uten rolle'} · {Math.ceil(data.messages.length / 2)} spørsmål · {dateTime(data.updatedAt)}</span>
          </summary>
          <div className="case-body"><Transcript messages={data.messages} /></div>
        </details>
      ))}
    </section>
  );
}

// ---------------- Bruk ----------------

const PERIODS = [['0', 'Denne måneden'], ['1', 'Forrige måned'], ['3', 'Siste tre måneder']] as const;

/** Anonym bruksstatistikk per klubb: hvilke funksjoner som brukes, og hvor mange dager klubben var aktiv. */
function Usage() {
  const [period, setPeriod] = useState<'0' | '1' | '3'>('0');
  const [rows, setRows] = useState<Array<{ id: string; name: string; total: Partial<Record<UsageKey, number>>; activeDays: number }> | null>(null);
  useEffect(() => {
    let gone = false;
    setRows(null);
    const now = osloDay(Date.now()).slice(0, 7) + '-01';
    const months = period === '0' ? [now] : period === '1' ? [addMonths(now, -1)] : [now, addMonths(now, -1), addMonths(now, -2)];
    const keys = months.map((m) => m.slice(0, 7));
    Promise.all([
      getDocs(query(collection(db, 'usageStats'), where('month', 'in', keys))),
      getDocs(collection(db, 'clubs')),
    ]).then(([u, c]) => {
      if (gone) return;
      const sum = summarizeUsage(u.docs.map((d) => d.data() as UsageMonth));
      setRows(c.docs.map((d) => ({ id: d.id, name: (d.get('name') as string) ?? d.id, ...(sum.get(d.id) ?? { total: {}, activeDays: 0 }) }))
        .sort((a, b) => b.activeDays - a.activeDays || a.name.localeCompare(b.name, 'nb')));
    }).catch(() => { if (!gone) setRows([]); });
    return () => { gone = true; };
  }, [period]);
  const keys = Object.keys(USAGE_KEYS) as UsageKey[];
  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>Bruk per klubb</h2>
        <div className="segmented" role="group" aria-label="Periode">
          {PERIODS.map(([id, label]) => <button key={id} aria-pressed={period === id} onClick={() => setPeriod(id)}>{label}</button>)}
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Bare tellere per klubb og dag, ingen personer og ingen informasjonskapsler. «Økter» er antall ganger noen åpnet appen innlogget. Telles fra 18. desember 2026.</p>
      {!rows ? <Spinner /> : (
        <div className="table-wrap">
          <table className="drift-table">
            <thead><tr><th>Klubb</th><th className="num">Aktive dager</th>{keys.map((k) => <th key={k} className="num">{USAGE_KEYS[k]}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong></td>
                  <td className="num">{r.activeDays}</td>
                  {keys.map((k) => <td key={k} className="num">{r.total[k] ?? ''}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
