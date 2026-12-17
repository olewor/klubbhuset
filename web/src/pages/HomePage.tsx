import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { doc, getDoc } from 'firebase/firestore';
import { useAuth, logout } from '../auth';
import { APP_NAME, db } from '../firebase';
import { CenterSpinner } from '../components/ui';
import { landingPath } from './LoginPage';
import { HelpButton } from '../components/HelpPanel';

/** Forsiden: sender brukeren til sin klubb, eller viser klubbene de har tilgang til. */
export function HomePage() {
  const { user, userDoc, loading, platformAdmin } = useAuth();
  const clubIds = Object.keys(userDoc?.clubs ?? {});
  const [names, setNames] = useState<Record<string, string>>({});
  const last = localStorage.getItem('klubbhuset.lastClub');

  useEffect(() => {
    clubIds.forEach((id) => getDoc(doc(db, 'clubs', id)).then((s) => setNames((n) => ({ ...n, [id]: (s.get('name') as string) ?? id }))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubIds.join(',')]);

  if (loading) return <CenterSpinner />;
  if (clubIds.length === 1 && !platformAdmin) return <Navigate to={landingPath(`/c/${clubIds[0]}`, userDoc?.clubs)} replace />;
  if (!user && last) return <Navigate to={`/c/${last}`} replace />;

  return (
    <div className="center-page">
      <div className="card" style={{ width: 'min(480px, 100%)', gap: 14 }}>
        <h1 className="display" style={{ fontSize: 36 }}>{APP_NAME}</h1>
        {!user ? (
          <>
            <p style={{ margin: 0 }}>Banebooking for idrettslag. Lagledere booker selv, kamper fra fotball.no legges inn automatisk, og alle får varsel når noe endres.</p>
            <Link className="btn primary big" to="/logg-inn">Logg inn</Link>
            <p className="small muted" style={{ margin: 0 }}>Skal du bare se banekalenderen? Bruk lenken klubben din har delt.</p>
          </>
        ) : clubIds.length === 0 && platformAdmin ? (
          <p style={{ margin: 0 }}>Du er logget inn som driftsansvarlig. På Driftssiden ser du alle klubbene, legger til nye og åpner en klubb som admin.</p>
        ) : clubIds.length === 0 ? (
          <>
            <p style={{ margin: 0 }}>Du er logget inn som <strong>{user.email}</strong>, men har ikke tilgang til noen klubb ennå.</p>
            <p className="muted" style={{ margin: 0 }}>Be baneansvarlig i klubben om å legge deg til med denne e-postadressen. Logg så inn på nytt.</p>
            <p style={{ margin: 0 }}>Er klubben ikke i Lagtid ennå? <Link to="/ny-klubb">Registrer klubben</Link>.</p>
            <button onClick={() => logout()}>Logg ut</button>
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>Velg klubb:</p>
            {clubIds.map((id) => <Link key={id} className="btn big" to={`/c/${id}`}>{names[id] ?? id}</Link>)}
          </>
        )}
        {platformAdmin && <Link className="btn big primary" to="/drift">Driftssiden</Link>}
        <div><HelpButton /></div>
      </div>
    </div>
  );
}
