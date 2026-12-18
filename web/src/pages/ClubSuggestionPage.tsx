import { FormEvent, useState } from 'react';
import { useClub } from '../club';
import { useAuth } from '../auth';
import { api } from '../api';
import { errorText } from '../firebase';
import { CenterSpinner } from '../components/ui';

/** Klubbens forslagskasse: /c/{klubb}/forslag. Åpent skjema, med eller uten innlogging. */
export function ClubSuggestionPage() {
  const { clubId, club, loading } = useClub();
  const { user } = useAuth();
  const [v, setV] = useState({ message: '', name: '', email: '', anonymous: false, website: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  if (loading) return <CenterSpinner />;
  if (user && !prefilled) {
    setPrefilled(true);
    setV({ ...v, name: user.displayName ?? '', email: user.email ?? '' });
  }
  const name = club?.name ?? '';
  const frame = (children: React.ReactNode) => (
    <div className="center-page shop-page">
      <div className="card" style={{ width: 'min(560px, 100%)', gap: 14 }}>
        <div className="row" style={{ gap: 10 }}>
          {club?.logoUrl && <img src={club.logoUrl} alt="" style={{ width: 40, height: 40, objectFit: 'contain' }} />}
          <span className="muted">{name}</span>
        </div>
        <h1 className="display" style={{ fontSize: 32, margin: 0 }}>Forslagskasse</h1>
        {children}
      </div>
    </div>
  );
  if (!club?.suggestionBox?.enabled) return frame(<p style={{ margin: 0 }}>Klubben tar ikke imot forslag her. Ta kontakt med klubben direkte.</p>);
  if (done) {
    return frame(
      <div className="stack" style={{ gap: 10 }}>
        <div className="card ok" role="status" style={{ margin: 0, gap: 6 }}>
          <strong>Takk for forslaget!</strong>
          <span>Det har gått til baneansvarlig i {name}.{!v.anonymous && v.email ? ' De kan svare deg på e-post.' : ''}</span>
        </div>
        <button className="small" onClick={() => { setDone(false); setV({ ...v, message: '' }); }}>Send et forslag til</button>
      </div>,
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.clubSuggestion({ clubId, ...v });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return frame(
    <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
      <p style={{ margin: 0 }}>{club.suggestionBox.info?.trim() || `Har du en idé eller noe ${name} kan gjøre bedre? Skriv det her, så leser klubben det.`}</p>
      <label className="field">Forslag<textarea required rows={6} value={v.message} maxLength={3000} onChange={(e) => setV({ ...v, message: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={v.anonymous} onChange={(e) => setV({ ...v, anonymous: e.target.checked })} />Send anonymt</label>
      {!v.anonymous && (
        <div className="grid-2">
          <label className="field">Navn (valgfritt)<input value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} autoComplete="name" /></label>
          <label className="field">E-post (valgfritt)<input type="email" value={v.email} maxLength={200} onChange={(e) => setV({ ...v, email: e.target.value })} autoComplete="email" /></label>
        </div>
      )}
      <label className="sr-only" aria-hidden="true">Nettside<input tabIndex={-1} autoComplete="off" value={v.website} onChange={(e) => setV({ ...v, website: e.target.value })} /></label>
      {error && <div className="alert err" role="alert">{error}</div>}
      <button className="primary big" type="submit" disabled={busy || v.message.trim().length < 5}>{busy ? 'Sender …' : 'Send forslag'}</button>
      <p className="small muted" style={{ margin: 0 }}>
        {v.anonymous ? 'Forslaget sendes uten navn og e-post, og klubben kan ikke se hvem det er fra.' : 'Navn og e-post brukes bare til å svare deg.'} Forslaget slettes etter ett år. Ikke skriv personopplysninger om andre.
      </p>
    </form>,
  );
}
