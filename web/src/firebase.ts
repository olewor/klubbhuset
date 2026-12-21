import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'demo-key',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'localhost',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'demo-klubbhuset',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const APP_NAME = env.VITE_APP_NAME || 'Lagtid';
export const VAPID_KEY = env.VITE_FIREBASE_VAPID_KEY || '';
export const USE_EMULATORS = env.VITE_USE_EMULATORS === 'true';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'no';
export const db = getFirestore(app);
export const functions = getFunctions(app, 'europe-west1');

if (USE_EMULATORS) {
  const host = location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
}

export function callable<I, O>(name: string, timeout?: number) {
  const fn = httpsCallable<I, O>(functions, name, timeout ? { timeout } : undefined);
  return async (data: I): Promise<O> => (await fn(data)).data;
}

/** Gjør Firebase-feil om til en kort norsk melding. */
export function errorText(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const msg = err?.message ?? String(e);
  if (err?.code === 'functions/unavailable' || /network/i.test(msg)) return 'Fikk ikke kontakt med serveren. Sjekk nettet og prøv igjen.';
  if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') return 'Innloggingen ble avbrutt.';
  if (err?.code === 'auth/popup-blocked') return 'Nettleseren stoppet innloggingsvinduet. Tillat popup-vinduer for denne siden, eller logg inn med lenke på e-post.';
  if (err?.code === 'auth/unauthorized-domain') return `Innlogging er ikke slått på for ${location.hostname} ennå. Logg inn med lenke på e-post, eller si fra til support.`;
  if (err?.code === 'auth/operation-not-allowed') return 'Denne innloggingsmåten er ikke slått på. Logg inn med lenke på e-post, eller si fra til support.';
  if (err?.code === 'permission-denied') return 'Du har ikke tilgang til dette.';
  // Tekniske rester som statuskoder («[400]») og Firebase-koder skal ikke vises for brukeren.
  const clean = msg.replace(/^Firebase: /, '').replace(/\s*\(.*\)\.?$/, '').replace(/\s*\[\d{3}\]\s*/g, ' ').trim();
  if (!clean || /^(internal|INTERNAL|bad request|Bad Request)$/.test(clean)) return 'Noe gikk galt. Prøv igjen, eller si fra til support hvis det skjer flere ganger.';
  return clean;
}
