import { ReactNode, useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { HelpButton } from './HelpPanel';
import { useAuth, logout } from '../auth';
import { useClub } from '../club';
import { useNotifications } from '../hooks';
import { Icon } from './ui';

/** Navnene på klubbene brukeren er med i, for å bytte klubb. */
function useMyClubs(): { id: string; name: string }[] {
  const { userDoc } = useAuth();
  const ids = Object.keys(userDoc?.clubs ?? {}).sort();
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (ids.length < 2) return;
    ids.forEach((id) => getDoc(doc(db, 'clubs', id)).then((s) => {
      const n = (s.get('shortName') as string | undefined) || (s.get('name') as string | undefined) || id;
      setNames((m) => ({ ...m, [id]: n }));
    }).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);
  return ids.map((id) => ({ id, name: names[id] ?? id }));
}

export function ClubLayout({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  const { user, platformAdmin } = useAuth();
  const myClubs = useMyClubs();
  const navigate = useNavigate();
  const { clubId, club, member, isAdmin, fields } = useClub();
  const rental = !!club?.rental?.terms && fields.some((f) => f.data.active && f.data.rental?.enabled);
  const notes = useNotifications(user?.uid);
  const unread = notes.filter((n) => !n.data.read && n.data.clubId === clubId).length;
  const base = `/c/${clubId}`;
  const short = club?.shortName ?? club?.name ?? '';
  const tabs = 2 + (member ? 2 : 0) + (isAdmin ? 1 : 0) + (user ? 0 : 1) + (rental && !member ? 1 : 0);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to={base} className="brand" aria-label={`${club?.name ?? ''} banebooking`}>
            {club?.logoUrl ? <img src={club.logoUrl} alt="" /> : <span className="brand-mark" aria-hidden="true">{short.slice(0, 2)}</span>}
            <span>{short || 'Banebooking'}</span>
          </Link>
          <nav className="nav" aria-label="Hovedmeny">
            <NavLink to={base} end>Kalender</NavLink>
            <NavLink to={`${base}/lag`}>Lag</NavLink>
            {member && <NavLink to={`${base}/book`}>Ny booking</NavLink>}
            {rental && <NavLink to={`${base}/leie`}>Leie</NavLink>}
            {member && (
              <NavLink to={`${base}/mine`}>
                Min side{unread > 0 && <span className="badge-dot">{unread}</span>}
              </NavLink>
            )}
            {isAdmin && <NavLink to={`${base}/admin`}>Admin</NavLink>}
          </nav>
          <div className="who">
            {myClubs.length > 1 && (
              <select
                className="club-switch" aria-label="Bytt klubb" value={clubId}
                onChange={(e) => navigate(`/c/${e.target.value}`)}
              >
                {!myClubs.some((c) => c.id === clubId) && <option value={clubId}>{short || clubId}</option>}
                {myClubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {platformAdmin && <Link className="btn small drift-link" to="/drift">Drift</Link>}
            <HelpButton clubId={clubId} clubBox={!!club?.suggestionBox?.enabled} />
            {user ? (
              <>
                <span className="who-name">{member?.name || user.displayName || user.email}</span>
                <button className="small" onClick={() => logout()}>Logg ut</button>
              </>
            ) : (
              <Link className="btn small primary" to={`/logg-inn?neste=${encodeURIComponent(location.pathname)}`}>Logg inn</Link>
            )}
          </div>
        </div>
      </header>
      {club?.readOnly && (
        <div className="readonly-bar" role="status">Klubben har sagt opp Lagtid. Dere kan se alt, men ikke gjøre endringer.</div>
      )}
      <main className={`page${narrow ? ' narrow' : ''}`}>{children}</main>
      <nav className="tabbar" aria-label="Meny" style={{ ['--tabs' as string]: tabs }}>
        <NavLink to={base} end><Icon.calendar />Kalender</NavLink>
        <NavLink to={`${base}/lag`}><Icon.team />Lag</NavLink>
        {member && <NavLink to={`${base}/book`}><Icon.plus />Book</NavLink>}
        {member && (
          <NavLink to={`${base}/mine`}>
            <Icon.list />Mine{unread > 0 && <span className="badge-dot">{unread}</span>}
          </NavLink>
        )}
        {isAdmin && <NavLink to={`${base}/admin`}><Icon.gear />Admin</NavLink>}
        {rental && !member && <NavLink to={`${base}/leie`}><Icon.list />Leie</NavLink>}
        {!user && <NavLink to={`/logg-inn?neste=${encodeURIComponent(base)}`}><Icon.bell />Logg inn</NavLink>}
      </nav>
    </>
  );
}
