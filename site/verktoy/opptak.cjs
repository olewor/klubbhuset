// Spiller inn en gjennomgang av den ekte demoen, klipp for klipp, med teksting og peker.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = __dirname + '/clips/';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4599';
const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&display=swap">';
const LOGO = require('fs').readFileSync(__dirname + '/../logo/klubbhuset-logo-negativ.svg', 'utf8').replace(/#111111/g, '#1f5a17').replace('<svg ', '<svg style="height:54px;width:auto;display:block" ');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const OVERLAY_CSS = `
[aria-label="Demo"], .intro, .intro-show { display: none !important; }
#cap { position: fixed; left: 0; right: 0; bottom: 0; z-index: 99999; pointer-events: none; display: flex; justify-content: flex-start; padding: 0 40px 34px; }
#cap div { background: #111; color: #fff; font: 600 23px/1.35 Archivo, Inter, sans-serif; padding: 14px 20px 15px; max-width: 900px; opacity: 0; transform: translateY(8px); transition: opacity .35s, transform .35s; }
#cap div.on { opacity: 1; transform: none; }
#cap small { display: block; font: 800 14px/1 Archivo, sans-serif; font-stretch: 80%; letter-spacing: .02em; color: #9fd08f; margin-bottom: 7px; }
#cur { position: fixed; z-index: 100000; left: 640px; top: 760px; width: 22px; height: 30px; pointer-events: none; transition: left .75s cubic-bezier(.3,.7,.2,1), top .75s cubic-bezier(.3,.7,.2,1); }
#cur svg { width: 22px; height: 30px; filter: drop-shadow(0 1px 1px rgba(0,0,0,.35)); }
#cur i { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; border: 2px solid #ff7a45; opacity: 0; }
#cur i.go { animation: clk .5s ease-out; }
@keyframes clk { from { opacity: 1; transform: scale(.4); } to { opacity: 0; transform: scale(1.4); } }
`;

async function setup(p) {
  await p.evaluate(({ css, font }) => {
    if (document.getElementById('cap')) return;
    document.head.insertAdjacentHTML('beforeend', font + '<style>' + css + '</style>');
    document.body.insertAdjacentHTML('beforeend', '<div id="cap"><div></div></div><div id="cur"><i></i><svg viewBox="0 0 22 30"><path d="M2 2 L2 24 L8 18.5 L12 28 L16 26.3 L12 17 L20 17 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>');
  }, { css: OVERLAY_CSS, font: FONT });
}
async function cap(p, who, text) {
  await p.evaluate(([who, text]) => {
    const d = document.querySelector('#cap div');
    d.classList.remove('on');
    setTimeout(() => { d.innerHTML = (who ? '<small>' + who + '</small>' : '') + text; d.classList.add('on'); }, 250);
  }, [who, text]);
  await wait(400);
}
async function point(p, loc) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await p.evaluate(([x, y]) => { const c = document.getElementById('cur'); c.style.left = x + 'px'; c.style.top = y + 'px'; }, [b.x + Math.min(b.width * 0.55, 60), b.y + b.height * 0.6]);
  await wait(850);
}
async function click(p, loc) {
  await point(p, loc);
  await p.evaluate(() => { const i = document.querySelector('#cur i'); i.classList.remove('go'); void i.offsetWidth; i.classList.add('go'); });
  await wait(120);
  await loc.click();
  await wait(500);
}
async function scrollTo(p, loc, offset = 140) {
  const y = await loc.evaluate((e, o) => e.getBoundingClientRect().top + window.scrollY - o, offset);
  await p.evaluate((y) => window.scrollTo({ top: y, behavior: 'smooth' }), y);
  await wait(1100);
}
const go = (p, u) => p.evaluate((u) => { const a = document.createElement('a'); a.href = u; document.body.appendChild(a); a.click(); a.remove(); }, u);

const marks = [];
async function clip(b, name, role, url, body) {
  const t0 = Date.now();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, locale: 'nb-NO', recordVideo: { dir: OUT + name, size: { width: 1920, height: 1080 } } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(name, 'ERR', e.message));
  if (url) {
    await p.goto(BASE + '/'); await p.waitForTimeout(900);
    if (role) { await p.getByRole('button', { name: role, exact: true }).click(); await p.waitForTimeout(900); }
    await go(p, url); await p.waitForTimeout(1300);
    await setup(p);
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
  }
  const start = (Date.now() - t0) / 1000;
  await body(p);
  const end = (Date.now() - t0) / 1000;
  const v = p.video(); await ctx.close();
  marks.push({ name, file: await v.path(), start, end });
  console.log(name, start.toFixed(2), end.toFixed(2));
}

const CARD = (h, sub, small) => `<!doctype html><html><head>${FONT}<style>
html,body{margin:0;height:100%;background:#1f5a17;color:#f6f8f2;font-family:Archivo,sans-serif}
main{position:absolute;left:96px;right:96px;bottom:110px}
h1{font-size:104px;line-height:.95;font-weight:800;font-stretch:72%;margin:0;letter-spacing:-.01em}
p{font-size:30px;line-height:1.3;margin:22px 0 0;max-width:900px}
small{display:block;font-size:20px;color:#bcd8b0;margin-top:28px}
hr{position:absolute;left:96px;right:96px;top:96px;border:0;border-top:2px solid #f6f8f2;margin:0}
span{position:absolute;left:96px;top:124px}
.a{opacity:0;animation:in .6s ease forwards}.b{animation-delay:.35s}.c{animation-delay:.8s}
@keyframes in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
</style></head><body><hr><span>${LOGO}</span><main><h1 class="a">${h}</h1><p class="a b">${sub}</p>${small ? `<small class="a c">${small}</small>` : ''}</main></body></html>`;

(async () => {
  const b = await chromium.launch({ args: ['--lang=nb-NO', '--force-device-scale-factor=1.5'], env: { ...process.env, LANG: 'nb_NO.UTF-8', LANGUAGE: 'nb_NO' } });

  await clip(b, '00-tittel', null, null, async (p) => {
    await p.setContent(CARD('Banebooking og dugnader<br>for idrettslag', 'Slik bruker klubben Klubbhuset. Opptaket er fra demoen, med den oppdiktede klubben Eksempel IL.'));
    await p.evaluate(() => document.fonts.ready);
    marks.pending = true; await wait(4200);
  });

  await clip(b, '01-kalender', null, '/c/demo?visning=uke', async (p) => {
    await cap(p, 'Kalenderen', 'Hele klubben i én kalender: alle baner, delt i hel, halv og kvart bane.');
    await wait(1500);
    await p.evaluate(() => window.scrollTo({ top: 330, behavior: 'smooth' })); await wait(2000);
    await click(p, p.getByRole('button', { name: /^Neste/ }));
    await wait(1200);
    await cap(p, 'Kalenderen', 'Se uka etter bane eller etter lag. Barn, ungdom, voksne og kamper har hver sin farge.');
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await wait(700);
    await click(p, p.getByRole('button', { name: 'Lag', exact: true }).first());
    await wait(2600);
  });

  await clip(b, '02-booking', 'Lagleder', '/c/demo/book', async (p) => {
    await cap(p, 'Lagleder', 'Lagledere booker selv. Velg tid og bane, og se med en gang hva som er ledig.');
    await wait(900);
    const dag = p.locator('label.field', { hasText: 'Dato' }).locator('input');
    const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + 1);
    const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    await point(p, dag); await dag.fill(ds); await wait(500);
    const fra = p.locator('label.field', { hasText: 'Fra' }).locator('select');
    await point(p, fra); await fra.selectOption('18:30'); await wait(500);
    const til = p.locator('label.field', { hasText: 'Til' }).locator('select');
    await point(p, til); await til.selectOption('20:00'); await wait(500);
    await click(p, p.getByRole('button', { name: 'Kunstgress 2', exact: true }));
    await wait(600);
    const names = await p.locator('main button').allTextContents(); console.log('PARTS', names.join(' | '));
    await click(p, p.locator('main button').filter({ hasText: /^Halv B$/ }).last());
    await wait(900);
    await cap(p, 'Lagleder', 'Opptatt tid kan ikke bookes. Klubben bestemmer om bookinger må godkjennes.');
    await wait(1200);
    await click(p, p.locator('button.primary.big'));
    await wait(2600);
  });

  await clip(b, '03-oversikt', null, '/c/demo/admin', async (p) => {
    await cap(p, 'Baneansvarlig', 'Forespørsler og det som må flyttes, samlet på ett sted.');
    await wait(1200);
    await scrollTo(p, p.getByRole('heading', { name: 'Forespørsler' }), 90);
    await wait(500);
    await click(p, p.getByRole('button', { name: 'Godkjenn', exact: true }).first());
    await wait(1400);
    const mf = p.getByRole('heading', { name: 'Må flyttes' });
    await scrollTo(p, mf, 160);
    await cap(p, 'Kamper', 'Hjemmekampene hentes fra fotball.no. En trening som krasjer med en kamp, merkes «Må flyttes», og laget får varsel.');
    await point(p, mf); await wait(3400);
  });

  await clip(b, '04-lagside', 'Ikke innlogget', '/c/demo/lag/g2014', async (p) => {
    await cap(p, 'Foreldre', 'Hvert lag har sin egen side: treninger, kamper og datoer. Den deles med foreldrene.');
    await wait(1800);
    await scrollTo(p, p.getByRole('heading', { name: 'Dugnader fra klubben' }), 80);
    await cap(p, 'Dugnad', 'Foreldre melder seg på dugnad uten å logge inn.');
    await wait(700);
    await scrollTo(p, p.getByRole('button', { name: 'Meld deg på' }).nth(1), 150);
    await click(p, p.getByRole('button', { name: 'Meld deg på' }).nth(2));
    const inp = p.locator('input[autocomplete="name"]');
    await point(p, inp); await inp.click();
    await inp.pressSequentially('Line Berg', { delay: 110 }); await wait(400);
    await click(p, p.getByRole('button', { name: /^Meld meg på/ }));
    await wait(1400);
    await cap(p, 'Dugnad', 'Lagleder ser hvem som kommer. Bare navnet til den voksne lagres.');
    await wait(2600);
  });

  await clip(b, '05-dugnader', null, '/c/demo/admin', async (p) => {
    await click(p, p.getByRole('tab', { name: 'Dugnader', exact: true }));
    await cap(p, 'Klubben', 'Klubben fordeler dugnader på lagene, lager kampdugnader fra hjemmekampene og ser hvor mange hvert lag stiller med.');
    await wait(1500);
    await p.evaluate(() => window.scrollTo({ top: 260, behavior: 'smooth' })); await wait(3600);
  });

  await clip(b, '06-trening', null, '/c/demo/admin', async (p) => {
    await click(p, p.getByRole('tab', { name: 'Treningsønsker', exact: true }));
    await cap(p, 'Sesongstart', 'Lagene sender ønsker om treningstider. Klubben lager et forslag med ett trykk.');
    await wait(900);
    await click(p, p.getByRole('button', { name: 'Lag forslag', exact: true }));
    await wait(500);
    await scrollTo(p, p.locator('.card', { hasText: 'Fordeling (' }).first(), 70);
    await cap(p, 'Sesongstart', 'Juster det som trengs, og lagre alle treningene for sesongen på én gang.');
    await wait(3400);
  });

  await clip(b, '07-slutt', null, null, async (p) => {
    await p.setContent(CARD('Prøv demoen selv', 'Bytt rolle øverst i demoen: baneansvarlig, lagleder, ekstern klubb eller forelder uten innlogging.', 'Eksempel IL er en oppdiktet klubb. Ingenting du gjør i demoen blir lagret.'));
    await p.evaluate(() => document.fonts.ready);
    await wait(5200);
  });

  fs.writeFileSync(OUT + 'marks.json', JSON.stringify(marks, null, 1));
  await b.close();
})();
