// Statisk demo med testdata i minnet, for å vise frem eller sende til klubber:
//   npx vite build --config vite.demo-static.config.ts   → dist-demo/
// Kan legges på hvilken som helst statisk vert. Starter i den oppdiktede klubben «Eksempel IL».
// HBK-demoen: DEMO_CLUB=hbk npx vite build --config vite.demo-static.config.ts → dist-demo-hbk/
import { defineConfig, mergeConfig } from 'vite';
import demo, { DEMO_CLUB } from './vite.demo.config';
import { fileURLToPath } from 'node:url';
import { copyFileSync } from 'node:fs';

const p = (f: string) => fileURLToPath(new URL(`./preview/${f}`, import.meta.url));

export default mergeConfig(demo, defineConfig({
  base: './',
  build: { outDir: DEMO_CLUB === 'hbk' ? 'dist-demo-hbk' : 'dist-demo', sourcemap: false, emptyOutDir: true },
  plugins: [{
    name: 'demo-router',
    enforce: 'pre',
    // Appens import av react-router går til demo-router.jsx, som selv henter den ekte pakken.
    async resolveId(id, importer, opts) {
      if (id === 'react-router-real') return this.resolve('react-router', importer, { ...opts, skipSelf: true });
      if (id === 'react-router' && importer && !importer.endsWith('demo-router.jsx')) return p('demo-router.jsx');
    },
    transformIndexHtml(html) {
      return html.replace('</title>', '</title>\n    <meta name="claude:search" content="Demo av Klubbhuset, en app for banebooking i idrettslag. Viser banekalender med hel, halv og kvart bane, booking for lagledere, kamper fra fotball.no, garderober, varsler, infoskjerm og admin. Testdata i minnet.">');
    },
    // HBK-logoen trengs bare i HBK-demoen.
    writeBundle(o) { if (DEMO_CLUB === 'hbk') copyFileSync(p('demo-logo.png'), `${o.dir}/demo-logo.png`); },
  }],
}));
