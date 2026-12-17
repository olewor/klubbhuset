import { FormEvent, useState } from 'react';
import { useClub } from '../club';
import { api } from '../api';
import { errorText } from '../firebase';
import { CenterSpinner } from '../components/ui';
import { TRIAL_KEEP_DAYS } from '@shared/trial';
import { osloDay } from '@shared/time';

/** Prøvetrening: /c/{klubb}/provetrening. Åpent skjema for nye barn, uten innlogging. */
export function TrialPage() {
  const { clubId, club, loading } = useClub();
  const year = Number(osloDay(Date.now()).slice(0, 4));
  const [v, setV] = useState({ childName: '', birthYear: '', gender: '', parentName: '', phone: '', email: '', message: '', consent: false, website: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string[] | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  if (loading) return <CenterSpinner />;
  const name = club?.name ?? '';
  const frame = (children: React.ReactNode) => (
    <div className="center-page shop-page">
      <div className="card" style={{ width: 'min(560px, 100%)', gap: 14 }}>
        <div className="row" style={{ gap: 10 }}>
          {club?.logoUrl && <img src={club.logoUrl} alt="" style={{ width: 40, height: 40, objectFit: 'contain' }} />}
          <span className="muted">{name}</span>
        </div>
        <h1 className="display" style={{ fontSize: 32, margin: 0 }}>Prøv å trene</h1>
        {children}
      </div>
    </div>
  );
  if (!club?.trial?.enabled) return frame(<p style={{ margin: 0 }}>Klubben tar ikke imot påmelding til prøvetrening her. Ta kontakt med klubben direkte.</p>);
  if (done) {
    return frame(
      <div className="card ok" role="status" style={{ margin: 0, gap: 6 }}>
        <strong>Takk! Forespørselen er sendt.</strong>
        <span>{done.length ? `Den har gått til lagleder for ${done.join(', ')}.` : 'Den har gått til klubben, som finner riktig lag.'} Du blir kontaktet.</span>
      </div>,
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.trialRequest({ clubId, ...v, birthYear: Number(v.birthYear) });
      setDone(r.teams);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return frame(
    <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
      <p style={{ margin: 0 }}>{club.trial.info?.trim() || `Vil barnet ditt begynne i ${name}? Fyll ut skjemaet, så tar lagleder for riktig årskull kontakt.`}</p>
      <div className="grid-2">
        <label className="field">Barnets fornavn<input required value={v.childName} maxLength={60} onChange={set('childName')} autoComplete="off" /></label>
        <label className="field">Fødselsår
          <select required value={v.birthYear} onChange={set('birthYear')}>
            <option value="">Velg</option>
            {Array.from({ length: 20 }, (_, i) => year - 4 - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>
      <fieldset className="fieldset">
        <legend>Lag for (valgfritt)</legend>
        <div className="row" style={{ gap: 16 }}>
          {[['gutt', 'Gutter'], ['jente', 'Jenter'], ['', 'Spiller ingen rolle']].map(([val, label]) => (
            <label key={val} className="check" style={{ margin: 0 }}><input type="radio" name="gender" checked={v.gender === val} onChange={() => setV({ ...v, gender: val })} />{label}</label>
          ))}
        </div>
      </fieldset>
      <label className="field">Ditt navn<input required value={v.parentName} maxLength={80} onChange={set('parentName')} autoComplete="name" /></label>
      <div className="grid-2">
        <label className="field">Telefon<input type="tel" value={v.phone} maxLength={30} onChange={set('phone')} autoComplete="tel" /></label>
        <label className="field">E-post<input type="email" value={v.email} maxLength={200} onChange={set('email')} autoComplete="email" /></label>
      </div>
      <label className="field">Melding (valgfritt)<textarea rows={3} value={v.message} maxLength={1000} onChange={set('message')} placeholder="For eksempel om barnet har spilt før" /></label>
      <label className="sr-only" aria-hidden="true">Nettside<input tabIndex={-1} autoComplete="off" value={v.website} onChange={set('website')} /></label>
      <label className="check"><input type="checkbox" checked={v.consent} onChange={(e) => setV({ ...v, consent: e.target.checked })} />Lagleder kan kontakte meg om prøvetrening. Opplysningene slettes etter {TRIAL_KEEP_DAYS} dager.</label>
      {error && <div className="alert err" role="alert">{error}</div>}
      <button className="primary big" type="submit" disabled={busy || !v.consent}>{busy ? 'Sender …' : 'Send'}</button>
    </form>,
  );
}
