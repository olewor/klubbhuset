import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { completeEmailLink, loginWithGoogle, sendEmailLink, useAuth } from '../auth';
import { APP_NAME, errorText } from '../firebase';
import { Spinner } from '../components/ui';

/**
 * Hvor man havner etter innlogging. Lagledere kommer rett til Min side når de ellers
 * ville landet på forsiden eller klubbens kalender; lenker til en bestemt side følges.
 */
export function landingPath(next: string, clubs: Record<string, string> | undefined): string {
  const ids = Object.keys(clubs ?? {});
  const m = /^\/c\/([^/?#]+)\/?$/.exec(next);
  const clubId = m ? decodeURIComponent(m[1]) : next === '/' && ids.length === 1 ? ids[0] : null;
  if (clubId && clubs?.[clubId] === 'leader') return `/c/${clubId}/mine`;
  return next;
}

export function LoginPage() {
  const [params] = useSearchParams();
  const next = params.get('neste') || '/';
  const navigate = useNavigate();
  const { user, userDoc, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    setFinishing(true);
    completeEmailLink(() => window.prompt('Skriv inn e-postadressen du fikk lenken på:'))
      // Når innloggingen er fullført, sender effekten under brukeren videre.
      .catch((e) => setError(errorText(e)))
      .finally(() => setFinishing(false));
  }, [navigate, next]);

  useEffect(() => {
    if (!loading && user) navigate(landingPath(next, userDoc?.clubs), { replace: true });
  }, [loading, user, userDoc, navigate, next]);

  return (
    <div className="center-page">
      <div className="card" style={{ width: 'min(420px, 100%)', gap: 16 }}>
        <h1 className="display" style={{ fontSize: 34 }}>{APP_NAME}</h1>
        <p style={{ margin: 0 }} className="muted">Logg inn for å booke baner for laget ditt. Du trenger ikke passord.</p>
        {finishing ? <Spinner /> : sent ? (
          <div className="alert ok">
            Vi har sendt en innloggingslenke til <strong>{email}</strong>. Åpne e-posten på denne enheten og trykk på lenken.
          </div>
        ) : (
          <>
            <button className="big" onClick={() => loginWithGoogle().catch((e) => setError(errorText(e)))}>
              <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              Fortsett med Google
            </button>
            <div className="row muted small" style={{ justifyContent: 'center' }}>eller</div>
            <form className="stack" onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              sendEmailLink(email.trim()).then(() => setSent(true)).catch((err) => setError(errorText(err)));
            }}>
              <label className="field">E-postadresse
                <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="navn@eksempel.no" />
              </label>
              <button className="primary big" type="submit">Send meg en innloggingslenke</button>
            </form>
          </>
        )}
        {error && <div className="alert err" role="alert">{error}</div>}
        <p className="small muted" style={{ margin: 0 }}>Bruk samme e-postadresse som klubben har registrert på deg.</p>
      </div>
    </div>
  );
}
