// Samtykke til statistikk og annonsemåling (Google Tag Manager) på produktsiden.
// Etter ekomloven § 3-15 må besøkende si ja før vi setter informasjonskapsler
// som ikke er nødvendige. GTM lastes derfor først etter «Godta», og valget kan
// endres fra lenken «Informasjonskapsler» nederst på siden.
(() => {
  // Statistikk og Google Ads. Begge lastes bare etter «Godta».
  const GTM_IDS = ['GTM-PNM38MSG', 'GTM-MND627GC'];
  const KEY = 'lagtid-samtykke'; // 'ja' | 'nei'

  window.dataLayer = window.dataLayer || [];

  let lastet = false;
  function lastGtm() {
    if (lastet) return;
    lastet = true;
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    for (const id of GTM_IDS) {
      const s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtm.js?id=' + id;
      document.head.appendChild(s);
    }
  }

  const css = `
.samtykke{position:fixed;z-index:50;left:max(16px,env(safe-area-inset-left,0px));right:max(16px,env(safe-area-inset-right,0px));bottom:max(16px,env(safe-area-inset-bottom,0px));max-width:560px;margin:0 auto;padding:18px 20px;background:var(--bg,#fff);color:var(--ink,#111);border:2px solid var(--ink,#111);box-shadow:0 8px 30px rgba(0,0,0,.18);font:16px/1.5 Archivo,system-ui,sans-serif}
.samtykke h2{font-size:20px;font-stretch:85%;font-weight:700;margin:0 0 6px;line-height:1.2}
.samtykke p{margin:0 0 14px;color:var(--ink2,#555b52);max-width:none}
.samtykke .knapper{display:flex;gap:10px;flex-wrap:wrap}
.samtykke button{min-height:44px;padding:0 18px;font:inherit;font-weight:700;cursor:pointer;border:2px solid var(--ink,#111);background:transparent;color:inherit}
.samtykke button.ja{background:var(--ink,#111);color:var(--bg,#fff)}
.samtykke button:focus-visible{outline:3px solid #ff6a2b;outline-offset:3px}`;

  function visBanner() {
    if (document.querySelector('.samtykke')) return;
    if (!document.getElementById('samtykke-css')) {
      const st = document.createElement('style');
      st.id = 'samtykke-css';
      st.textContent = css;
      document.head.appendChild(st);
    }
    const el = document.createElement('section');
    el.className = 'samtykke';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-labelledby', 'samtykke-tittel');
    el.innerHTML = `
      <h2 id="samtykke-tittel">Informasjonskapsler</h2>
      <p>Vil du la oss måle besøk på siden og effekten av annonsene våre med Google? Det hjelper oss å forbedre siden. Den virker like godt om du sier nei.</p>
      <div class="knapper">
        <button type="button" class="ja">Godta</button>
        <button type="button" class="nei">Bare nødvendige</button>
      </div>`;
    const velg = (svar) => {
      try { localStorage.setItem(KEY, svar); } catch { /* privat modus */ }
      el.remove();
      if (svar === 'ja') lastGtm();
      // Har man trukket samtykket etter at GTM er lastet, må siden lastes på nytt
      else if (lastet) location.reload();
    };
    el.querySelector('.ja').addEventListener('click', () => velg('ja'));
    el.querySelector('.nei').addEventListener('click', () => velg('nei'));
    document.body.appendChild(el);
    el.querySelector('.ja').focus({ preventScroll: true });
  }

  let valg = null;
  try { valg = localStorage.getItem(KEY); } catch { /* privat modus */ }

  const start = () => {
    if (valg === 'ja') lastGtm();
    else if (valg !== 'nei') visBanner();
    document.querySelectorAll('[data-samtykke]').forEach((a) =>
      a.addEventListener('click', (e) => { e.preventDefault(); visBanner(); }));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
