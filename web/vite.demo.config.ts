// Forhåndsvisning med testdata i minnet, uten Firebase. Bare for utvikling og skjermbilder:
//   npx vite --config vite.demo.config.ts
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const p = (f: string) => fileURLToPath(new URL(`./preview/${f}`, import.meta.url));

// Standard er den oppdiktede klubben «Eksempel IL» (seed-demo.js), som kan vises til hvem som helst.
// DEMO_CLUB=hbk gir demoen med HBKs baner og lag (seed.js).
export const DEMO_CLUB = process.env.DEMO_CLUB === 'hbk' ? 'hbk' : 'demo';

export default mergeConfig(base, defineConfig({
  resolve: {
    alias: {
      'firebase/firestore': p('fake-firestore.js'),
      'firebase/auth': p('fake-auth.js'),
      'firebase/functions': p('fake-functions.js'),
      'firebase/messaging': p('fake-misc.js'),
      'firebase/app': p('fake-misc.js'),
      '@demo-seed': p(DEMO_CLUB === 'hbk' ? 'seed.js' : 'seed-demo.js'),
    },
  },
  define: { __DEMO_CLUB__: JSON.stringify(DEMO_CLUB), __DEMO_START__: JSON.stringify(`/c/${DEMO_CLUB}`) },
  publicDir: 'public',
  server: { port: 5174 },
  plugins: [{
    name: 'demo-logo',
    configureServer(server) {
      server.middlewares.use('/demo-logo.png', (_req, res) => {
        res.setHeader('Content-Type', 'image/png');
        res.end(readFileSync(p('demo-logo.png')));
      });
    },
  }],
}));
