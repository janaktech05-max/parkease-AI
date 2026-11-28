/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyD4o7F9xBEqAZXiKRBELFpMkognaABu4H8',
  authDomain: 'firm-aviary-nfs6l.firebaseapp.com',
  projectId: 'firm-aviary-nfs6l',
  storageBucket: 'firm-aviary-nfs6l.firebasestorage.app',
  messagingSenderId: '884590789293',
  appId: '1:884590789293:web:ab89d320bd15c1203d3c24',
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload?.notification?.title || payload?.data?.title || 'ParkEase AI Alert';
  const body = payload?.notification?.body || payload?.data?.body || 'You have a live parking update.';
  self.registration.showNotification(title, {
    body,
    tag: payload?.data?.bookingId || 'parkease-fcm-alert',
    data: payload?.data || {},
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('/');
      }
      return undefined;
    })
  );
});
