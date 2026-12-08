// Forhåndsvisning med testdata i minnet, uten Firebase. Bare for utvikling og skjermbilder:
//   npx vite --config vite.demo.config.ts
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const p = (f: string) => fileURLToPath(new URL(`./preview/${f}`, import.meta.url));

export default mergeConfig(base, defineConfig({
  resolve: {
    alias: {
      'firebase/firestore': p('fake-firestore.js'),
      'firebase/auth': p('fake-auth.js'),
      'firebase/functions': p('fake-functions.js'),
      'firebase/messaging': p('fake-misc.js'),
      'firebase/app': p('fake-misc.js'),
    },
  },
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
