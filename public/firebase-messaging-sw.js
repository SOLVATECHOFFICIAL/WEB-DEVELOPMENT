/* eslint-disable no-undef */
/**
 * Firebase Cloud Messaging Background & Notification Click Service Worker for WEBDEV
 */
var fcmInitialized = false;
try {
  importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js');
  fcmInitialized = typeof firebase !== 'undefined';
} catch {
  fcmInitialized = false;
}

if (typeof self.__WB_MANIFEST === 'undefined') {
  self.addEventListener('install', () => {
    self.skipWaiting();
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
  });
}

const urlParams = new URLSearchParams(self.location.search);

function pickSwConfigValue(repoValue, paramKey) {
  const paramValue = urlParams.get(paramKey);
  if (typeof paramValue === 'string' && paramValue.trim().length > 0) {
    return paramValue.trim();
  }
  return typeof repoValue === 'string' ? repoValue.trim() : '';
}

const swFirebaseConfig = {
  apiKey: pickSwConfigValue('AIzaSyDnPX2z9JXmveRnUQwM8r9144wtOp2Hex4', 'apiKey'),
  authDomain: pickSwConfigValue('sap-webdevelopment.firebaseapp.com', 'authDomain'),
  databaseURL: pickSwConfigValue(
    'https://sap-webdevelopment-default-rtdb.firebaseio.com',
    'databaseURL'
  ),
  projectId: pickSwConfigValue('sap-webdevelopment', 'projectId'),
  storageBucket: pickSwConfigValue(
    'sap-webdevelopment.firebasestorage.app',
    'storageBucket'
  ),
  messagingSenderId: pickSwConfigValue('539783657589', 'messagingSenderId'),
  appId: pickSwConfigValue(
    '1:539783657589:web:08ca66c21b976a8bd1e03c',
    'appId'
  ),
};

if (fcmInitialized) {
  if (firebase.apps.length === 0) {
    firebase.initializeApp(swFirebaseConfig);
  }

  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const data = payload.data || {};
    const title =
      (payload.notification && payload.notification.title) ||
      data.title ||
      'WEBDEV Update';
    const body =
      (payload.notification && payload.notification.body) || data.body || '';
    const targetRoute = resolveSafePath(data.actionRoute || '/');
    const tag =
      data.dedupeKey || data.notificationId || `webdev-${Date.now()}`;

    const options = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: false,
      data: {
        ...data,
        actionRoute: targetRoute,
      },
    };

    return self.registration.showNotification(title, options);
  });
}

function resolveSafePath(rawRoute) {
  if (typeof rawRoute !== 'string' || !rawRoute.startsWith('/')) {
    return '/';
  }
  if (rawRoute.startsWith('//')) {
    return '/';
  }
  return rawRoute;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetPath = resolveSafePath(data.actionRoute || '/');
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            await client.focus();
            if ('navigate' in client) {
              try {
                await client.navigate(targetUrl);
              } catch {
                client.postMessage({
                  type: 'WEBDEV_NOTIFICATION_NAVIGATE',
                  actionRoute: targetPath,
                });
              }
            } else {
              client.postMessage({
                type: 'WEBDEV_NOTIFICATION_NAVIGATE',
                actionRoute: targetPath,
              });
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
