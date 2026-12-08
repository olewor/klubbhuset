/* Service worker for push-varsler (Firebase Cloud Messaging).
   Firebase-oppsettet sendes inn som parametre i adressen når appen registrerer filen.
   Versjonen under bør følge firebase-pakken i web/package.json. */
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js');

const params = new URL(self.location.href).searchParams;
firebase.initializeApp({
  apiKey: params.get('apiKey'),
  projectId: params.get('projectId'),
  messagingSenderId: params.get('messagingSenderId'),
  appId: params.get('appId'),
});
const messaging = firebase.messaging();

// Varsler med «notification»-felt vises automatisk av FCM. Klikk åpner riktig side.
self.addEventListener('notificationclick', (event) => {
  const link = event.notification?.data?.FCM_MSG?.data?.link || '/';
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate(link); return c.focus(); }
    return clients.openWindow(link);
  }));
});
void messaging;
