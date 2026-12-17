import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import {
  onAuthStateChanged, User, GoogleAuthProvider, signInWithPopup, signOut,
  sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from './firebase';
import { api } from './api';

interface UserDoc {
  email?: string;
  name?: string;
  clubs?: Record<string, 'admin' | 'leader'>;
  emailNotifications?: boolean;
}

interface AuthState {
  user: User | null;
  userDoc: UserDoc | null;
  loading: boolean;
  /** Driftsansvarlig for hele Lagtid (driftssiden /drift) */
  platformAdmin: boolean;
}

const Ctx = createContext<AuthState>({ user: null, userDoc: null, loading: true, platformAdmin: false });

const EMAIL_KEY = 'klubbhuset.emailForSignIn';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, userDoc: null, loading: true, platformAdmin: false });

  useEffect(() => {
    let unsubDoc: (() => void) | null = null;
    const unsub = onAuthStateChanged(auth, async (user) => {
      unsubDoc?.();
      unsubDoc = null;
      if (!user) {
        setState({ user: null, userDoc: null, loading: false, platformAdmin: false });
        return;
      }
      setState((s) => ({ ...s, user, loading: s.userDoc === null }));
      // Gjør eventuelle invitasjoner om til medlemskap før vi viser appen.
      let platformAdmin = false;
      try {
        const r = await api.acceptInvites({});
        platformAdmin = r.platformAdmin === true;
        // Tilgangen til driftssiden ligger i innloggingen. Hent den på nytt hvis den er endret.
        const token = await user.getIdTokenResult();
        if ((token.claims.platformAdmin === true) !== platformAdmin) await user.getIdToken(true);
      } catch (e) {
        console.warn('Kunne ikke hente invitasjoner', e);
      }
      unsubDoc = onSnapshot(
        doc(db, 'users', user.uid),
        (snap) => setState({ user, userDoc: (snap.data() as UserDoc) ?? {}, loading: false, platformAdmin }),
        () => setState({ user, userDoc: {}, loading: false, platformAdmin }),
      );
    });
    return () => {
      unsub();
      unsubDoc?.();
    };
  }, []);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(auth, provider);
}

export async function sendEmailLink(email: string) {
  await sendSignInLinkToEmail(auth, email, {
    url: `${location.origin}/logg-inn?neste=${encodeURIComponent(location.pathname === '/logg-inn' ? '/' : location.pathname)}`,
    handleCodeInApp: true,
  });
  localStorage.setItem(EMAIL_KEY, email);
}

/** Fullfører innlogging hvis siden ble åpnet fra en e-postlenke. Returnerer true hvis det skjedde. */
export async function completeEmailLink(askEmail: () => string | null): Promise<boolean> {
  if (!isSignInWithEmailLink(auth, location.href)) return false;
  let email = localStorage.getItem(EMAIL_KEY);
  if (!email) email = askEmail();
  if (!email) return false;
  await signInWithEmailLink(auth, email, location.href);
  localStorage.removeItem(EMAIL_KEY);
  return true;
}

export const logout = () => signOut(auth);
