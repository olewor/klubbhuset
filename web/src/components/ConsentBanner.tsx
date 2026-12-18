// Samtykke til Google-måling i appen. Brukes BARE på registreringen av ny klubb (/ny-klubb), så vi kan
// måle hvilke annonser som gir nye kunder. Resten av appen behandler data om medlemmer, barn og foreldre
// på vegne av klubbene, og der lastes ingen måling. Etter ekomloven § 3-15 lastes GTM først etter «Godta».
// Container-ID settes med VITE_GTM_ID ved bygging; uten den vises verken banner eller måling.
import { useEffect, useState } from 'react';

const GTM_ID = (import.meta.env.VITE_GTM_ID as string | undefined)?.trim() ?? '';
const KEY = 'lagtid-samtykke'; // 'ja' | 'nei'

type Layer = Record<string, unknown>[];
const layer = (): Layer => ((window as unknown as { dataLayer?: Layer }).dataLayer ??= []);

let loaded = false;
function loadGtm() {
  if (loaded || !GTM_ID) return;
  loaded = true;
  layer().push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(GTM_ID)}`;
  document.head.appendChild(s);
}

function stored(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

/** Sender en hendelse til GTM, men bare hvis brukeren har godtatt måling. */
export function trackConversion(event: string) {
  if (loaded) layer().push({ event });
}

/** Banner og lenke for samtykke. Laster GTM hvis brukeren allerede har sagt ja. */
export function ConsentBanner() {
  const [choice, setChoice] = useState<string | null>(stored);
  const [open, setOpen] = useState(choice === null);
  useEffect(() => { if (choice === 'ja') loadGtm(); }, [choice]);
  if (!GTM_ID) return null;

  const pick = (v: 'ja' | 'nei') => {
    try { localStorage.setItem(KEY, v); } catch { /* privat modus */ }
    setOpen(false);
    // Trukket samtykke etter at GTM er lastet: last siden på nytt, så skriptet forsvinner.
    if (v === 'nei' && loaded) location.reload();
    setChoice(v);
  };

  return (
    <>
      <p className="small muted" style={{ display: 'flex', justifyContent: 'center', margin: '12px 0 0' }}>
        <button type="button" className="link-btn" onClick={() => setOpen(true)}>Informasjonskapsler</button>
      </p>
      {open && (
        <section className="consent card" role="dialog" aria-labelledby="consent-title">
          <h2 id="consent-title">Informasjonskapsler</h2>
          <p style={{ margin: 0 }}>
            Vil du la oss måle med Google hvilke annonser som fikk deg hit? Det gjelder bare denne registreringssiden,
            ikke resten av Lagtid. Alt virker like godt om du sier nei.
          </p>
          <div className="row">
            <button type="button" className="primary" onClick={() => pick('ja')}>Godta</button>
            <button type="button" onClick={() => pick('nei')}>Bare nødvendige</button>
          </div>
        </section>
      )}
    </>
  );
}
