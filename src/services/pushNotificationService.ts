import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { deleteToken, getToken, onMessage } from 'firebase/messaging';
import { firebaseConfig, firebaseVapidKey } from '../config/firebaseConfig';
import { auth, db, getMessagingClient } from '../lib/firebase';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';
import { emitAppRefreshEvent } from './apiSubscription';
import {
  NOTIFICATIONS_UPDATED_EVENT,
  NOTIF_PREFS_UPDATED_EVENT,
} from './notificationService';

const LOCAL_PUSH_TOKEN_KEY = 'webdev_active_push_token_v2';
const LEGACY_LOCAL_PUSH_TOKEN_KEY = 'webdev_active_push_token';
const PUSH_PROMPT_ACCEPTED_KEY = 'webdev_push_prompt_accepted';
const PUSH_PROMPT_DISMISS_UNTIL_KEY = 'webdev_push_prompt_dismiss_until';
const PUSH_DISMISS_COOLDOWN_MS = 20 * 60 * 1000;
const PUSH_DENIED_DISMISS_COOLDOWN_MS = 12 * 60 * 60 * 1000;

export type BrowserPushPermissionState =
  | NotificationPermission
  | 'unsupported';

export interface PushCapabilities {
  notificationApiSupported: boolean;
  serviceWorkerSupported: boolean;
  isIos: boolean;
  isAndroid: boolean;
  isStandalonePwa: boolean;
  isIosBrowserTab: boolean;
  permission: BrowserPushPermissionState;
  vapidConfigured: boolean;
  canEnablePush: boolean;
}

export interface ForegroundPushPayload {
  title: string;
  body: string;
  actionRoute?: string;
  notificationId?: string;
  dedupeKey?: string;
}

export function detectPushCapabilities(): PushCapabilities {
  if (typeof window === 'undefined') {
    return {
      notificationApiSupported: false,
      serviceWorkerSupported: false,
      isIos: false,
      isAndroid: false,
      isStandalonePwa: false,
      isIosBrowserTab: false,
      permission: 'unsupported',
      vapidConfigured: Boolean(firebaseVapidKey.trim()),
      canEnablePush: false,
    };
  }

  const ua = window.navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' &&
      window.navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    Boolean((window.navigator as { standalone?: boolean }).standalone);

  const notificationApiSupported = 'Notification' in window;
  const serviceWorkerSupported = 'serviceWorker' in window.navigator;
  const permission: BrowserPushPermissionState = notificationApiSupported
    ? Notification.permission
    : 'unsupported';
  const vapidConfigured = firebaseVapidKey.trim().length > 0;
  const isIosBrowserTab = isIos && !isStandalonePwa;
  const canEnablePush =
    notificationApiSupported && serviceWorkerSupported && !isIosBrowserTab;

  return {
    notificationApiSupported,
    serviceWorkerSupported,
    isIos,
    isAndroid,
    isStandalonePwa,
    isIosBrowserTab,
    permission,
    vapidConfigured,
    canEnablePush,
  };
}

function getPlatformTag(caps: PushCapabilities): 'android' | 'ios_pwa' | 'desktop' | 'web' {
  if (caps.isIos && caps.isStandalonePwa) return 'ios_pwa';
  if (caps.isAndroid) return 'android';
  if (!caps.isIos && !caps.isAndroid) return 'desktop';
  return 'web';
}

function getReadableDeviceLabel(caps: PushCapabilities): string {
  if (caps.isIos && caps.isStandalonePwa) return 'iPhone/iPad Home Screen App';
  if (caps.isAndroid) return 'Android Browser';
  return 'Desktop Browser';
}

function buildServiceWorkerUrl(): string {
  const params = new URLSearchParams({
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    databaseURL: firebaseConfig.databaseURL,
    projectId: firebaseConfig.projectId,
    storageBucket: firebaseConfig.storageBucket,
    messagingSenderId: firebaseConfig.messagingSenderId,
    appId: firebaseConfig.appId,
  });
  return `/firebase-messaging-sw.js?${params.toString()}`;
}

async function computeTokenDocId(token: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(token);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 40);
  }
  return token.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
}

const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

async function waitForServiceWorkerActivation(
  registration: ServiceWorkerRegistration
): Promise<ServiceWorkerRegistration> {
  if (registration.active) {
    return registration;
  }

  const candidate = registration.installing || registration.waiting;
  if (!candidate || candidate.state === 'activated') {
    return registration;
  }

  await new Promise<void>((resolve) => {
    const onStateChange = () => {
      if (candidate.state === 'activated' || candidate.state === 'redundant') {
        candidate.removeEventListener('statechange', onStateChange);
        resolve();
      }
    };
    candidate.addEventListener('statechange', onStateChange);
  });

  return registration;
}

async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  const swUrl = buildServiceWorkerUrl();
  const existing = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
  if (existing && (existing.active || existing.installing || existing.waiting)) {
    const scriptUrl =
      existing.active?.scriptURL ||
      existing.waiting?.scriptURL ||
      existing.installing?.scriptURL ||
      '';
    if (scriptUrl.endsWith(swUrl)) {
      void existing.update().catch(() => undefined);
      return waitForServiceWorkerActivation(existing);
    }
  }

  const registration = await navigator.serviceWorker.register(swUrl, {
    scope: FCM_SW_SCOPE,
  });
  return waitForServiceWorkerActivation(registration);
}

async function syncTokenWithBackend(
  action: 'REGISTER' | 'UNREGISTER',
  token: string,
  caps: PushCapabilities
): Promise<void> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in to manage push notifications.'
    );
  }

  const uid = auth.currentUser.uid;
  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/notifications/push-subscription', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action,
      token,
      platform: getPlatformTag(caps),
      userAgentLabel: getReadableDeviceLabel(caps),
    }),
  });

  const parsed = await parseApiResponse<{ active: boolean; updatedAt: string }>(
    response
  );

  if (parsed.ok) {
    emitAppRefreshEvent(NOTIF_PREFS_UPDATED_EVENT);
    return;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const docId = await computeTokenDocId(token);
    const tokenRef = doc(db, 'fcmTokens', docId);
    const now = new Date().toISOString();

    if (action === 'UNREGISTER') {
      await deleteDoc(tokenRef).catch(() => undefined);
      return;
    }

    await setDoc(tokenRef, {
      id: docId,
      userId: uid,
      token,
      platform: getPlatformTag(caps),
      userAgentLabel: getReadableDeviceLabel(caps),
      active: true,
      createdAt: now,
      updatedAt: now,
      lastSeenAt: now,
    });

    const prefsRef = doc(db, 'notificationPreferences', uid);
    const existingPrefs = await getDoc(prefsRef).catch(() => null);
    const existingData = existingPrefs?.exists()
      ? (existingPrefs.data() as Record<string, unknown>)
      : null;

    await setDoc(
      prefsRef,
      {
        userId: uid,
        announcements: existingData ? existingData.announcements !== false : true,
        classes: existingData ? existingData.classes !== false : true,
        attendance: existingData ? existingData.attendance !== false : true,
        pushEnabled: true,
        essentialAccountAlerts: true,
        updatedAt: now,
      },
      { merge: true }
    );
    return;
  }

  throw new AuthDomainError(
    parsed.code || 'push-subscription-failed',
    parsed.error || 'Unable to update push notification registration.'
  );
}

/**
 * Requests browser permission strictly on an explicit user click, registers the
 * notification service worker, obtains a push token, and registers it for the account.
 */
export async function enableBrowserPushNotifications(): Promise<{
  token: string;
}> {
  const caps = detectPushCapabilities();

  if (caps.isIosBrowserTab) {
    throw new AuthDomainError(
      'ios-home-screen-required',
      'On iPhone or iPad, first add this app to your Home Screen via Safari Share -> Add to Home Screen, then open the installed app to enable notifications.'
    );
  }

  if (!caps.notificationApiSupported || !caps.serviceWorkerSupported) {
    throw new AuthDomainError(
      'push-unsupported',
      'This browser does not support background push alerts.'
    );
  }

  if (caps.permission === 'denied') {
    throw new AuthDomainError(
      'permission-denied',
      'Notifications are currently blocked in your browser settings. Allow notifications for this site in browser settings, then try again.'
    );
  }

  if (!caps.vapidConfigured) {
    throw new AuthDomainError(
      'push-not-configured',
      'Browser push delivery key is not configured for this environment yet.'
    );
  }

  const permissionResult =
    caps.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (permissionResult === 'denied') {
    throw new AuthDomainError(
      'permission-denied',
      'Notification permission was declined. You can still view all alerts inside your dashboard.'
    );
  }

  if (permissionResult !== 'granted') {
    throw new AuthDomainError(
      'permission-dismissed',
      'Notification permission was dismissed before completing.'
    );
  }

  const messaging = await getMessagingClient();
  if (!messaging) {
    throw new AuthDomainError(
      'push-unsupported',
      'Push messaging is not supported in this browser session.'
    );
  }

  const registration = await registerPushServiceWorker();
  const token = await getToken(messaging, {
    vapidKey: firebaseVapidKey.trim(),
    serviceWorkerRegistration: registration,
  });

  if (!token) {
    throw new AuthDomainError(
      'push-token-unavailable',
      'Could not obtain a push subscription for this browser. Please try again.'
    );
  }

  await syncTokenWithBackend('REGISTER', token, caps);
  try {
    const uid = auth?.currentUser?.uid || '';
    window.localStorage.setItem(
      LOCAL_PUSH_TOKEN_KEY,
      uid ? `${uid}:${token}` : token
    );
    window.localStorage.setItem(PUSH_PROMPT_ACCEPTED_KEY, 'true');
    window.localStorage.removeItem(PUSH_PROMPT_DISMISS_UNTIL_KEY);
  } catch {
    // Ignore storage quota/privacy mode errors
  }

  return { token };
}

export async function disableBrowserPushNotifications(): Promise<void> {
  const caps = detectPushCapabilities();
  let storedToken = (() => {
    try {
      return window.localStorage.getItem(LOCAL_PUSH_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  })();

  const messaging = await getMessagingClient();
  if (!storedToken && messaging && caps.permission === 'granted' && caps.vapidConfigured) {
    try {
      const registration = await registerPushServiceWorker();
      storedToken =
        (await getToken(messaging, {
          vapidKey: firebaseVapidKey.trim(),
          serviceWorkerRegistration: registration,
        })) || '';
    } catch {
      storedToken = '';
    }
  }

  if (storedToken) {
    await syncTokenWithBackend('UNREGISTER', storedToken, caps).catch(() => undefined);
  }

  if (messaging) {
    await deleteToken(messaging).catch(() => undefined);
  }

  try {
    window.localStorage.removeItem(LOCAL_PUSH_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_LOCAL_PUSH_TOKEN_KEY);
    window.localStorage.removeItem(PUSH_PROMPT_ACCEPTED_KEY);
  } catch {
    // Ignore
  }
}

export function markPushPromptAccepted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUSH_PROMPT_ACCEPTED_KEY, 'true');
    window.localStorage.removeItem(PUSH_PROMPT_DISMISS_UNTIL_KEY);
  } catch {
    // Ignore
  }
}

export function clearPushPromptAccepted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PUSH_PROMPT_ACCEPTED_KEY);
  } catch {
    // Ignore
  }
}

export function hasPushPromptBeenAccepted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PUSH_PROMPT_ACCEPTED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function readPushPromptDismissUntil(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(PUSH_PROMPT_DISMISS_UNTIL_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export function dismissPushPromptTemporarily(isDenied = false): number {
  const nextUntil =
    Date.now() +
    (isDenied ? PUSH_DENIED_DISMISS_COOLDOWN_MS : PUSH_DISMISS_COOLDOWN_MS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        PUSH_PROMPT_DISMISS_UNTIL_KEY,
        String(nextUntil)
      );
    } catch {
      // Ignore
    }
  }
  return nextUntil;
}

export function subscribeNotificationPermissionChanges(
  onChange: (caps: PushCapabilities) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let active = true;
  let permissionStatus: PermissionStatus | null = null;

  const notify = () => {
    if (!active) return;
    const nextCaps = detectPushCapabilities();
    if (nextCaps.permission !== 'granted') {
      clearPushPromptAccepted();
    }
    onChange(nextCaps);
  };

  if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
    void navigator.permissions
      .query({ name: 'notifications' as PermissionName })
      .then((status) => {
        if (!active) return;
        permissionStatus = status;
        permissionStatus.onchange = notify;
      })
      .catch(() => undefined);
  }

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === PUSH_PROMPT_ACCEPTED_KEY ||
      event.key === PUSH_PROMPT_DISMISS_UNTIL_KEY ||
      event.key === LOCAL_PUSH_TOKEN_KEY
    ) {
      notify();
    }
  };

  window.addEventListener('focus', notify);
  window.addEventListener('storage', handleStorage);
  document.addEventListener('visibilitychange', notify);

  return () => {
    active = false;
    if (permissionStatus) {
      permissionStatus.onchange = null;
    }
    window.removeEventListener('focus', notify);
    window.removeEventListener('storage', handleStorage);
    document.removeEventListener('visibilitychange', notify);
  };
}

export async function requestDeviceNotificationPermission(): Promise<NotificationPermission> {
  const caps = detectPushCapabilities();

  if (caps.isIosBrowserTab) {
    throw new AuthDomainError(
      'ios-home-screen-required',
      'On iPhone or iPad, first add this app to your Home Screen via Safari Share -> Add to Home Screen, then open the installed app to allow notifications.'
    );
  }

  if (!caps.notificationApiSupported) {
    throw new AuthDomainError(
      'push-unsupported',
      'This browser does not support notifications.'
    );
  }

  if (caps.permission === 'granted') {
    return 'granted';
  }

  if (caps.permission === 'denied') {
    throw new AuthDomainError(
      'permission-denied',
      'Notifications are currently blocked in your browser or device settings.'
    );
  }

  return Notification.requestPermission();
}

let syncExistingInFlight: Promise<void> | null = null;
let lastPushTokenSyncUid = '';
let lastPushTokenSyncAt = 0;
const PUSH_TOKEN_SYNC_COOLDOWN_MS = 30_000;

/**
 * Quietly refreshes an existing push subscription ONLY when the browser
 * permission is already 'granted' and the user enabled push alerts.
 * Never prompts the user automatically.
 */
export async function syncExistingPushTokenIfGranted(
  force = false
): Promise<void> {
  const currentUid = auth?.currentUser?.uid || '';
  if (
    !force &&
    currentUid &&
    lastPushTokenSyncUid === currentUid &&
    Date.now() - lastPushTokenSyncAt < PUSH_TOKEN_SYNC_COOLDOWN_MS
  ) {
    return;
  }

  if (syncExistingInFlight) {
    return syncExistingInFlight;
  }

  syncExistingInFlight = (async () => {
    const caps = detectPushCapabilities();
    if (
      !caps.canEnablePush ||
      caps.permission !== 'granted' ||
      !caps.vapidConfigured ||
      !auth?.currentUser
    ) {
      return;
    }

    try {
      const uid = auth.currentUser.uid;
      let pushExplicitlyDisabled = false;
      let registeredTokenHashes: string[] | null = null;

      try {
        const idToken = await auth.currentUser.getIdToken();
        const prefsRes = await fetch('/api/notifications/preferences', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        const parsedPrefs = await parseApiResponse<{
          pushEnabled?: boolean;
          updatedAt?: string;
          registeredTokenHashes?: unknown;
        }>(prefsRes);
        if (parsedPrefs.ok && parsedPrefs.data) {
          pushExplicitlyDisabled =
            Boolean(parsedPrefs.data.updatedAt) &&
            parsedPrefs.data.pushEnabled === false;
          if (Array.isArray(parsedPrefs.data.registeredTokenHashes)) {
            registeredTokenHashes = parsedPrefs.data.registeredTokenHashes.filter(
              (item): item is string => typeof item === 'string'
            );
          }
        } else if (
          (parsedPrefs.code === 'ADMIN_NOT_CONFIGURED' ||
            parsedPrefs.code === 'API_UNAVAILABLE') &&
          db
        ) {
          const prefsSnap = await getDoc(
            doc(db, 'notificationPreferences', uid)
          ).catch(() => null);
          if (
            prefsSnap?.exists() &&
            prefsSnap.data()?.updatedAt &&
            prefsSnap.data()?.pushEnabled === false
          ) {
            pushExplicitlyDisabled = true;
          }
        }
      } catch {
        // Proceed with default check
      }

      if (pushExplicitlyDisabled) {
        return;
      }

      const messaging = await getMessagingClient();
      if (!messaging) return;
      const registration = await registerPushServiceWorker();
      const token = await getToken(messaging, {
        vapidKey: firebaseVapidKey.trim(),
        serviceWorkerRegistration: registration,
      });
      if (!token) return;

      const scopedValue = `${uid}:${token}`;
      let previous = '';
      try {
        previous = window.localStorage.getItem(LOCAL_PUSH_TOKEN_KEY) || '';
      } catch {
        previous = '';
      }

      const tokenHash = await computeTokenDocId(token);
      const missingOnServer =
        registeredTokenHashes !== null &&
        !registeredTokenHashes.includes(tokenHash);

      if (previous !== scopedValue || missingOnServer) {
        await syncTokenWithBackend('REGISTER', token, caps);
        try {
          window.localStorage.setItem(LOCAL_PUSH_TOKEN_KEY, scopedValue);
          window.localStorage.removeItem(LEGACY_LOCAL_PUSH_TOKEN_KEY);
          window.localStorage.setItem(PUSH_PROMPT_ACCEPTED_KEY, 'true');
        } catch {
          // Ignore
        }
      }
      lastPushTokenSyncUid = uid;
      lastPushTokenSyncAt = Date.now();
    } catch {
      // Non-fatal background refresh
    }
  })().finally(() => {
    syncExistingInFlight = null;
  });

  return syncExistingInFlight;
}

async function showForegroundBrowserNotification(params: {
  title: string;
  body: string;
  actionRoute?: string;
  dedupeKey?: string;
  requireInteraction?: boolean;
}): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return;
  }

  const tag = params.dedupeKey || `webdev-${Date.now()}`;
  const actionRoute =
    params.actionRoute &&
    params.actionRoute.startsWith('/') &&
    !params.actionRoute.startsWith('//')
      ? params.actionRoute
      : '/';

  try {
    if ('serviceWorker' in window.navigator) {
      const registration =
        (await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE)) ||
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.ready.catch(() => undefined));

      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(params.title, {
          body: params.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          renotify: true,
          requireInteraction: Boolean(params.requireInteraction),
          data: {
            actionRoute,
            dedupeKey: tag,
          },
        } as NotificationOptions);
        return;
      }
    }
  } catch {
    // Fall back to Notification constructor below
  }

  try {
    const notif = new Notification(params.title, {
      body: params.body,
      icon: '/pwa-192x192.png',
      tag,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
  } catch {
    // Some mobile browsers require ServiceWorker.showNotification only
  }
}

export async function sendTestPushNotification(): Promise<{
  notificationsCreated: number;
  pushSent: number;
  registeredDevices: number;
}> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in first to send a test notification.'
    );
  }

  await syncExistingPushTokenIfGranted(true).catch(() => undefined);

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/notifications/test', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  const parsed = await parseApiResponse<{
    notificationsCreated: number;
    pushSent: number;
    registeredDevices: number;
  }>(response);

  if (parsed.ok && parsed.data) {
    emitAppRefreshEvent(NOTIFICATIONS_UPDATED_EVENT);
    return parsed.data;
  }

  throw new AuthDomainError(
    parsed.code || 'test-push-failed',
    parsed.error || 'Unable to send test notification.'
  );
}

export function subscribeForegroundPushMessages(
  onReceive: (payload: ForegroundPushPayload) => void
): () => void {
  let active = true;
  let unsubMessaging: (() => void) | null = null;
  const seenKeys = new Set<string>();

  void getMessagingClient().then((messaging) => {
    if (!active || !messaging) return;
    unsubMessaging = onMessage(messaging, (payload) => {
      const data = (payload.data || {}) as Record<string, string | undefined>;
      const title =
        payload.notification?.title || data.title || 'WEBDEV Notification';
      const body = payload.notification?.body || data.body || '';
      const dedupeKey =
        data.dedupeKey || data.notificationId || payload.messageId || `${title}:${body}`;

      if (dedupeKey && seenKeys.has(dedupeKey)) {
        return;
      }
      if (dedupeKey) {
        if (seenKeys.size >= 100) {
          seenKeys.clear();
        }
        seenKeys.add(dedupeKey);
      }

      if (data.pushOnly !== 'true') {
        emitAppRefreshEvent(NOTIFICATIONS_UPDATED_EVENT);
      }

      void showForegroundBrowserNotification({
        title,
        body,
        actionRoute: data.actionRoute,
        dedupeKey,
        requireInteraction: data.essential === 'true',
      });

      onReceive({
        title,
        body,
        actionRoute: data.actionRoute,
        notificationId: data.notificationId,
        dedupeKey,
      });
    });
  });

  return () => {
    active = false;
    unsubMessaging?.();
  };
}

export function subscribeServiceWorkerNavigation(
  onNavigate: (actionRoute: string) => void
): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in window.navigator)) {
    return () => {};
  }

  const handler = (event: MessageEvent) => {
    const payload = event.data as
      | { type?: unknown; actionRoute?: unknown }
      | undefined;
    if (
      payload &&
      payload.type === 'WEBDEV_NOTIFICATION_NAVIGATE' &&
      typeof payload.actionRoute === 'string' &&
      payload.actionRoute.startsWith('/') &&
      !payload.actionRoute.startsWith('//')
    ) {
      onNavigate(payload.actionRoute);
    }
  };

  navigator.serviceWorker.addEventListener('message', handler);
  return () => {
    navigator.serviceWorker.removeEventListener('message', handler);
  };
}
