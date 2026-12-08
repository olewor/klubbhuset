const user = { uid: 'demo-admin', email: 'baneansvarlig@example.no', displayName: 'Kari Nordmann', emailVerified: true };
const signedIn = !new URLSearchParams(location.search).has('utlogget');
export const getAuth = () => ({ languageCode: 'no' });
export const connectAuthEmulator = () => {};
export function onAuthStateChanged(_a, cb) { setTimeout(() => cb(signedIn ? user : null), 10); return () => {}; }
export class GoogleAuthProvider { setCustomParameters() {} }
export const signInWithPopup = async () => {};
export const signOut = async () => {};
export const sendSignInLinkToEmail = async () => {};
export const isSignInWithEmailLink = () => false;
export const signInWithEmailLink = async () => {};
