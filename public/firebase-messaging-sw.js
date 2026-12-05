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

function pickSwParam(paramKey) {
  const paramValue = urlParams.get(paramKey);
  return typeof paramValue === 'string' ? paramValue.trim() : '';
}

const swFirebaseConfig = {
  apiKey: pickSwParam('apiKey'),
  authDomain: pickSwParam('authDomain'),
  databaseURL: pickSwParam('databaseURL'),
  projectId: pickSwParam('projectId'),
  storageBucket: pickSwParam('storageBucket'),
  messagingSenderId: pickSwParam('messagingSenderId'),
  appId: pickSwParam('appId'),
};

const hasRequiredSwConfig = Boolean(
  swFirebaseConfig.apiKey &&
    swFirebaseConfig.projectId &&
    swFirebaseConfig.messagingSenderId &&
    swFirebaseConfig.appId
);

if (fcmInitialized && hasRequiredSwConfig) {
  if (firebase.apps.length === 0) {
    firebase.initializeApp(swFirebaseConfig);
  }

  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    // When `notification` or `webpush.notification` is included, the browser push service
    // already renders the notification automatically in the background. Avoid showing twice.
    if (payload.notification) {
      return undefined;
    }

    const data = payload.data || {};
    const title = data.title || 'WEBDEV Update';
    const body = data.body || '';
    const targetRoute = resolveSafePath(data.actionRoute || '/');
    const tag =
      data.dedupeKey || data.notificationId || `webdev-${Date.now()}`;
    const isUrgent = data.urgent === 'true' || data.essential === 'true';

    const options = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: isUrgent,
      requireInteraction: data.essential === 'true',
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
