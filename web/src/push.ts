// Push-varsler med Firebase Cloud Messaging.
// På iPhone virker push bare når appen er lagt til på hjemskjermen (iOS 16.4+).
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { doc, setDoc } from 'firebase/firestore';
import { app, db, firebaseConfig, VAPID_KEY } from './firebase';

export async function pushAvailable(): Promise<boolean> {
  if (!VAPID_KEY || !('serviceWorker' in navigator) || !('Notification' in window)) return false;
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

export function pushPermission(): NotificationPermission | 'unsupported' {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

export async function enablePush(uid: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Du må tillate varsler i nettleseren.');
  const params = new URLSearchParams({
    apiKey: firebaseConfig.apiKey,
    projectId: firebaseConfig.projectId,
    messagingSenderId: firebaseConfig.messagingSenderId ?? '',
    appId: firebaseConfig.appId ?? '',
  });
  const reg = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params}`);
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error('Fikk ikke registrert enheten for varsler.');
  await setDoc(doc(db, 'users', uid, 'tokens', token), { createdAt: Date.now(), ua: navigator.userAgent.slice(0, 200) });
}

/** Viser varsler som kommer mens appen er åpen. */
export async function listenForeground(show: (title: string, body: string) => void) {
  if (!(await pushAvailable()) || Notification.permission !== 'granted') return;
  onMessage(getMessaging(app), (p) => show(p.notification?.title ?? 'Varsel', p.notification?.body ?? ''));
}
