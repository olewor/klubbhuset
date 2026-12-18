import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth';
import { api } from '../api';
import { errorText } from '../firebase';
import { CenterSpinner } from '../components/ui';
import { ConsentBanner, trackConversion } from '../components/ConsentBanner';
import { DEFAULT_TRIAL_ENDS, PRICE_HALFYEAR, PRICE_MONTH, TRIAL_NOTICE_DAYS, validOrgNumber } from '@shared/subscription';
import { formatDayLong } from '@shared/time';

function slug(name: string) {
  return name.toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}

/** Klubben registrerer seg selv. Brukeren må være innlogget, så e-postadressen er bekreftet. */
export function RegisterClubPage() {
  const { user, userDoc, loading, platformAdmin } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [orgNumber, setOrgNumber] = useState('');
  const [contactName, setContactName] = useState('');
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (loading) return <CenterSpinner />;
  if (!user) {
    return (
      <div className="center-page">
        <div className="card" style={{ width: 'min(520px, 100%)', gap: 14 }}>
          <h1 className="display" style={{ fontSize: 34, margin: 0 }}>Start Lagtid for klubben</h1>
          <p style={{ margin: 0 }}>Gratis til og med {formatDayLong(DEFAULT_TRIAL_ENDS)}. Logg inn først, så registrerer du klubben på neste side. Du blir baneansvarlig og kan invitere andre etterpå.</p>
          <Link className="btn primary big" to="/logg-inn?neste=%2Fny-klubb">Logg inn og fortsett</Link>
        </div>
        <ConsentBanner />
      </div>
    );
  }

  const myClubs = Object.keys(userDoc?.clubs ?? {});
  const orgOk = validOrgNumber(orgNumber);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!orgOk) { setError('Organisasjonsnummeret er ikke gyldig. Det har 9 siffer.'); return; }
    setBusy(true);
    try {
      const r = await api.registerClub({ name, shortName, id: id || slug(name), orgNumber, contactName: contactName || user.displayName || '', acceptTerms: accept });
      trackConversion('klubb_registrert');
      navigate(`/c/${r.id}/oppstart`, { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="center-page">
      <form className="card" style={{ width: 'min(620px, 100%)', gap: 14 }} onSubmit={submit}>
        <h1 className="display" style={{ fontSize: 34, margin: 0 }}>Registrer klubben</h1>
        {(platformAdmin || myClubs.length > 0) && (
          <div className="alert ok small" role="note"><span>
            {myClubs.length > 0
              ? <>Du har allerede tilgang til {myClubs.length === 1 ? 'en klubb' : `${myClubs.length} klubber`}. <Link to="/">Gå til klubben</Link>. Fyll bare ut skjemaet hvis du skal registrere en ny klubb.</>
              : <>Du er logget inn som driftsansvarlig for Lagtid. Klubbene ser og oppretter du på <Link to="/drift">Driftssiden</Link>. Fyll bare ut skjemaet hvis du skal registrere en klubb der du selv blir baneansvarlig.</>}
          </span></div>
        )}
        <p style={{ margin: 0 }}>
          Lagtid er gratis til og med <strong>{formatDayLong(DEFAULT_TRIAL_ENDS)}</strong>. Du blir baneansvarlig, med e-postadressen <strong>{user.email}</strong>.
        </p>
        <div className="grid-2 drift-form">
          <label className="field">Klubbens navn
            <input required value={name} maxLength={100} autoComplete="organization"
              onChange={(e) => { setName(e.target.value); if (!idTouched) setId(slug(e.target.value)); }} />
          </label>
          <label className="field">Kortnavn (vises i menyen)
            <input value={shortName} maxLength={30} placeholder="F.eks. EIL" onChange={(e) => setShortName(e.target.value)} />
          </label>
          <label className="field">Organisasjonsnummer
            <input required inputMode="numeric" value={orgNumber} maxLength={11} placeholder="9 siffer"
              aria-invalid={orgNumber.length >= 9 && !orgOk} onChange={(e) => setOrgNumber(e.target.value)} />
            {orgNumber.replace(/\s/g, '').length >= 9 && !orgOk && <span className="small" style={{ color: 'var(--danger)' }}>Sjekk nummeret. Det står i Brønnøysundregistrene.</span>}
          </label>
          <label className="field">Ditt navn (kontaktperson)
            <input required value={contactName || user.displayName || ''} maxLength={100} autoComplete="name" onChange={(e) => setContactName(e.target.value)} />
          </label>
          <label className="field">Adresse til klubben
            <input required value={id} maxLength={30} pattern="[a-z0-9\-]{2,30}" onChange={(e) => { setId(e.target.value.toLowerCase()); setIdTouched(true); }} />
            <span className="small muted" style={{ fontWeight: 400 }}>Kalenderen får adressen /c/{id || '…'}. Kan ikke endres senere.</span>
          </label>
        </div>
        <div className="card tint" style={{ padding: 14, gap: 6 }}>
          <strong>Slik fungerer det</strong>
          <span>Gratis til og med {formatDayLong(DEFAULT_TRIAL_ENDS)}, med alle funksjoner.</span>
          <span>Deretter {PRICE_MONTH} kr i måneden, eller {PRICE_HALFYEAR.toLocaleString('nb-NO')} kr for et halvår: betal for fem måneder, få seks. Alle priser inkl. mva.</span>
          <span>Vil dere ikke fortsette, si fra senest {TRIAL_NOTICE_DAYS} dager før gratisperioden slutter. Vi sender påminnelse en måned før.</span>
        </div>
        <label className="check">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} required />
          Jeg har lov til å registrere klubben, og godtar prisen over og at Lagtid behandler klubbens data som databehandler.
        </label>
        {error && <p className="help-error" role="alert">{error}</p>}
        <div className="row">
          <button className="primary big" type="submit" disabled={busy || !accept}>{busy ? 'Registrerer …' : 'Registrer klubben'}</button>
          <Link to="/">Avbryt</Link>
        </div>
      </form>
      <ConsentBanner />
    </div>
  );
}
