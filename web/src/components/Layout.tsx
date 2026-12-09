import { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useAuth, logout } from '../auth';
import { useClub } from '../club';
import { useNotifications } from '../hooks';
import { Icon } from './ui';

export function ClubLayout({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  const { user } = useAuth();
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
