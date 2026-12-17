import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { useAuth, logout } from '../auth';
import { api, type ClubOverview } from '../api';
import { db } from '../firebase';
import { CenterSpinner, Spinner } from '../components/ui';
import { useRun } from '../useRun';
import { CASE_STATUS_LABEL, type CaseReply, type CaseStatus, type HelpChat, type HelpMessage } from '@shared/platform';

const TABS = [
  ['klubber', 'Klubber'],
  ['support', 'Support'],
  ['henvendelser', 'Nettsiden'],
  ['ai', 'AI-samtaler'],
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
        {tab === 'ai' && <Chats />}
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
  const { busy, run } = useRun();
  const load = () => run(async () => setRows((await api.platformOverview({})).clubs));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  return (
    <div className="stack">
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
                  <th>Klubb</th><th>Adresse</th><th className="num">Lag</th><th className="num">Personer</th>
                  <th className="num">Venter på innlogging</th><th className="num">Bookinger 30 d</th><th>Sist endret</th><th>Opprettet</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.name}</strong></td>
                    <td><Link to={`/c/${c.id}`}>/c/{c.id}</Link></td>
                    <td className="num">{c.teams}</td>
                    <td className="num">{c.members}</td>
                    <td className="num">{c.invites}</td>
                    <td className="num">{c.bookings30}</td>
                    <td>{date(c.lastActivity)}</td>
                    <td>{date(c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <NewClub onCreated={load} />
    </div>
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
  const [done, setDone] = useState<{ id: string; emailed: boolean } | null>(null);
  const { busy, run } = useRun();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api.platformCreateClub({ id: id || slug(name), name, shortName, primaryColor: color, adminEmail, adminName });
      setDone(r);
      setName(''); setShortName(''); setId(''); setIdTouched(false); setAdminEmail(''); setAdminName('');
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
  status?: CaseStatus;
  replies?: CaseReply[];
  createdAt: number;
}

type Filter = 'open' | 'all' | 'closed';

function Cases({ kind }: { kind: 'support' | 'contact' }) {
  const col = kind === 'support' ? 'supportTickets' : 'contactMessages';
  const [items, setItems] = useState<{ id: string; data: CaseDoc }[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('open');

  useEffect(() => {
    setItems(null);
    return onSnapshot(query(collection(db, col), orderBy('createdAt', 'desc'), limit(200)),
      (s) => setItems(s.docs.map((d) => ({ id: d.id, data: d.data() as CaseDoc }))),
      (e) => setError(e.message));
  }, [col]);

  const shown = (items ?? []).filter((c) => {
    const st = c.data.status ?? 'new';
    return filter === 'all' || (filter === 'closed' ? st === 'closed' : st !== 'closed');
  });
  const newCount = (items ?? []).filter((c) => (c.data.status ?? 'new') === 'new').length;

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>
          {kind === 'support' ? 'Supportsaker fra appen' : 'Henvendelser fra kontaktskjemaet'}
          {newCount > 0 && <span className="badge-dot">{newCount}</span>}
        </h2>
        <label className="row small">Vis
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="open">Åpne</option>
            <option value="closed">Avsluttede</option>
            <option value="all">Alle</option>
          </select>
        </label>
      </div>
      {error && <p className="help-error">{error}</p>}
      {!items ? <Spinner /> : shown.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ingen her.</p> : (
        <div>{shown.map((c) => <CaseItem key={c.id} kind={kind} id={c.id} c={c.data} col={col} />)}</div>
      )}
      <p className="small muted" style={{ margin: 0 }}>Avsluttede saker slettes automatisk etter ett år.</p>
    </section>
  );
}

function CaseItem({ kind, id, c, col }: { kind: 'support' | 'contact'; id: string; c: CaseDoc; col: string }) {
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
        <span className="who-line">{c.name || c.email}</span>
        {club && <span className="muted">{club}</span>}
        <span className="muted small">{dateTime(c.createdAt)}</span>
        <span className="muted" style={{ flexBasis: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.message}</span>
      </summary>
      <div className="case-body">
        <p style={{ margin: 0 }}><a href={`mailto:${c.email}`}>{c.email}</a>{c.clubId && <> · <Link to={`/c/${c.clubId}`}>{c.clubId}</Link></>}{c.club && <> · {c.club}</>}</p>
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
          <label className="field">Svar på e-post til {c.email}
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} maxLength={8000} />
          </label>
          <div className="row">
            <button className="primary" type="submit" disabled={busy || reply.trim().length < 2}>Send svar</button>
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
