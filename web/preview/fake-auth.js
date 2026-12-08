// Innlogging i demoen. Man kan bytte mellom roller i demostripen øverst (se demo-router.jsx).
export const DEMO_USERS = {
  admin: { uid: 'demo-admin', email: 'baneansvarlig@example.no', displayName: 'Kari Nordmann', emailVerified: true },
  leder: { uid: 'u2', email: 'ola@example.no', displayName: 'Ola Hansen', emailVerified: true },
  ekstern: { uid: 'u3', email: 'eva@example.no', displayName: 'Eva Berg', emailVerified: true },
};
let current = new URLSearchParams(location.search).has('utlogget') ? null : DEMO_USERS.admin;
const listeners = new Set();
const emit = () => listeners.forEach((cb) => setTimeout(() => cb(current), 10));

/** Bytter hvem som er innlogget i demoen: 'admin', 'leder', 'ekstern' eller null (ikke innlogget). */
export function setDemoUser(key) {
  current = key ? DEMO_USERS[key] : null;
  emit();
}
export const demoUserKey = () => Object.keys(DEMO_USERS).find((k) => DEMO_USERS[k] === current) ?? null;

export const getAuth = () => ({ languageCode: 'no' });
export const connectAuthEmulator = () => {};
export function onAuthStateChanged(_a, cb) {
  listeners.add(cb);
  setTimeout(() => cb(current), 10);
  return () => listeners.delete(cb);
}
export class GoogleAuthProvider { setCustomParameters() {} }
// «Logg inn» i demoen logger inn som baneansvarlig.
export const signInWithPopup = async () => setDemoUser('admin');
export const signOut = async () => setDemoUser(null);
export const sendSignInLinkToEmail = async () => {};
export const isSignInWithEmailLink = () => false;
export const signInWithEmailLink = async () => {};
