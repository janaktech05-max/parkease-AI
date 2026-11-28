import {
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type MessagePayload,
} from 'firebase/messaging';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { app, auth, db } from './firebase';
import type { RealtimeAlertEventType, UserRole } from '../types';

export interface FcmRegistrationState {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  token: string | null;
  vapidConfigured: boolean;
  statusMessage: string;
}

function hashTokenId(uid: string, token: string): string {
  let hash = 0;
  for (let i = 0; i < token.length; i++) {
    hash = (hash * 31 + token.charCodeAt(i)) >>> 0;
  }
  return `fcm-${uid.slice(0, 20)}-${hash.toString(36)}`;
}

export async function getFcmCapabilityState(): Promise<FcmRegistrationState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      supported: false,
      permission: 'unsupported',
      token: null,
      vapidConfigured: Boolean(import.meta.env.VITE_FIREBASE_VAPID_KEY),
      statusMessage: 'Browser notifications unavailable in this context; using Firestore real-time alerts.',
    };
  }

  const supported = await isSupported().catch(() => false);
  const vapidConfigured = Boolean(import.meta.env.VITE_FIREBASE_VAPID_KEY);
  return {
    supported,
    permission: Notification.permission,
    token: null,
    vapidConfigured,
    statusMessage:
      Notification.permission === 'granted'
        ? vapidConfigured
          ? 'FCM push & live Firestore alerts active.'
          : 'Browser alerts & live Firestore stream active (set VITE_FIREBASE_VAPID_KEY for background Web Push tokens).'
        : 'Enable notifications for instant booking & parking session push alerts.',
  };
}

export async function registerForFcmNotifications(
  uid: string,
  role: UserRole,
  requestPermission = false
): Promise<FcmRegistrationState> {
  const base = await getFcmCapabilityState();
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return base;
  }

  let permission = Notification.permission;
  if (requestPermission && permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    return {
      ...base,
      permission,
      statusMessage:
        permission === 'denied'
          ? 'Browser notifications blocked; receiving live in-app Firestore alerts.'
          : 'Click Enable Push Alerts to receive browser notifications.',
    };
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
  if (!base.supported || !vapidKey) {
    return {
      ...base,
      permission,
      statusMessage:
        'Browser alerts & live Firestore stream active (add VITE_FIREBASE_VAPID_KEY for background FCM device tokens).',
    };
  }

  try {
    let swReg: ServiceWorkerRegistration | undefined;
    if ('serviceWorker' in navigator) {
      swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    }

    const messaging = getMessaging(app);
    const fcmToken = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });

    if (!fcmToken) {
      return {
        ...base,
        permission,
        statusMessage: 'FCM token not issued yet; live in-app Firestore alerts remain active.',
      };
    }

    const tokenId = hashTokenId(uid, fcmToken);
    await setDoc(doc(db, 'fcm_tokens', tokenId), {
      id: tokenId,
      userId: uid,
      role,
      token: fcmToken.slice(0, 512),
      platform: 'web',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      await fetch('/api/fcm/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ token: fcmToken, role }),
      }).catch(() => {});
    }

    return {
      supported: true,
      permission,
      token: fcmToken,
      vapidConfigured: true,
      statusMessage: 'FCM device token registered for foreground & background push alerts.',
    };
  } catch (err) {
    console.warn('FCM token registration fallback:', err);
    return {
      ...base,
      permission,
      statusMessage: 'Live Firestore & foreground browser alerts active.',
    };
  }
}

export async function subscribeForegroundFcm(
  onPayload: (payload: { title: string; body: string; bookingId?: string }) => void
): Promise<() => void> {
  const supported = await isSupported().catch(() => false);
  if (!supported) return () => {};

  try {
    const messaging = getMessaging(app);
    return onMessage(messaging, (msg: MessagePayload) => {
      const title = msg.notification?.title || msg.data?.title || 'ParkEase AI Alert';
      const body = msg.notification?.body || msg.data?.body || 'Live parking update received.';
      onPayload({ title, body, bookingId: msg.data?.bookingId });
    });
  } catch {
    return () => {};
  }
}

export function showBrowserNotification(title: string, body: string, tag?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag: tag || 'parkease-realtime-alert',
    });
  } catch {
    // Some embedded contexts require ServiceWorker showNotification
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            tag: tag || 'parkease-realtime-alert',
          })
        )
        .catch(() => {});
    }
  }
}

export async function dispatchRealtimeAlert(params: {
  bookingId: string;
  recipientId: string;
  recipientRole: 'customer' | 'owner';
  eventType: RealtimeAlertEventType;
  title: string;
  body: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;

  const alertId = `alert-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const safeTitle = params.title.trim().slice(0, 120);
  const safeBody = params.body.trim().slice(0, 400);

  let fcmDispatched = false;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/fcm/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        recipientId: params.recipientId,
        recipientRole: params.recipientRole,
        bookingId: params.bookingId,
        eventType: params.eventType,
        title: safeTitle,
        body: safeBody,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { dispatched?: boolean };
      fcmDispatched = Boolean(data.dispatched);
    }
  } catch {
    // Fall through to Firestore real-time alert delivery
  }

  try {
    await setDoc(doc(db, 'realtime_alerts', alertId), {
      id: alertId,
      bookingId: params.bookingId,
      senderId: user.uid,
      recipientId: params.recipientId,
      recipientRole: params.recipientRole,
      eventType: params.eventType,
      title: safeTitle,
      body: safeBody,
      read: false,
      fcmDispatched,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not persist realtime_alerts document:', err);
  }
}
