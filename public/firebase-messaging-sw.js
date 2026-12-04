/* eslint-disable no-undef */
/**
 * Firebase Cloud Messaging Background Service Worker for WEBDEV
 */
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js');

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

const urlParams = new URLSearchParams(self.location.search);

const swFirebaseConfig = {
  apiKey: urlParams.get('apiKey') || 'AIzaSyDnPX2z9JXmveRnUQwM8r9144wtOp2Hex4',
  authDomain: urlParams.get('authDomain') || 'sap-webdevelopment.firebaseapp.com',
  databaseURL: urlParams.get('databaseURL') || 'https://sap-webdevelopment-default-rtdb.firebaseio.com',
  projectId: urlParams.get('projectId') || 'sap-webdevelopment',
  storageBucket: urlParams.get('storageBucket') || 'sap-webdevelopment.firebasestorage.app',
  messagingSenderId: urlParams.get('messagingSenderId') || '539783657589',
  appId: urlParams.get('appId') || '1:539783657589:web:08ca66c21b976a8bd1e03c',
};

if (firebase.apps.length === 0) {
  firebase.initializeApp(swFirebaseConfig);
}

const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'WEBDEV Update';
  const options = {
    body: payload.notification?.body || '',
    icon: '/web.webp',
    badge: '/web.webp',
    data: payload.data || {},
  };
  self.registration.showNotification(title, options);
});
