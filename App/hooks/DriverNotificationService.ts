/**
 * DriverNotificationService.ts
 * Manages persistent Android/iOS notifications for the driver mode.
 * - Shows an ongoing (sticky) notification when the driver is online
 * - Updates content during trip phases (navigating, arrived, in-trip)
 * - Tapping the notification brings the app to the foreground
 * - Dismissed automatically when the driver goes offline
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { shouldShowChatPush } from '@/common/services/chatNotificationService';

let Notifications: typeof import('expo-notifications') | null = null;

async function getNotifications() {
  // Skip entirely in Expo Go — push notifications are not supported
  if (Constants.appOwnership === 'expo') return null;
  if (!Notifications) {
    try {
      Notifications = await import('expo-notifications');
    } catch {
      console.warn('DriverNotificationService: expo-notifications not available');
      return null;
    }
  }
  return Notifications;
}

const DRIVER_NOTIFICATION_ID = 'driver-active-notification';
const DRIVER_CHANNEL_ID = 'driver-active';
const NEW_BOOKING_CHANNEL_ID = 'driver-new-booking';
const REPEAT_BOOKING_CHANNEL_ID = 'bookings-repeat-v2';
export const REPEAT_BOOKING_NOTICE_MS = 32_000;

/* ── Setup the persistent notification channel (Android only, call once) ── */
export async function setupDriverNotificationChannel() {
  if (Platform.OS !== 'android') return;
  const N = await getNotifications();
  if (!N) return;
  await N.setNotificationChannelAsync(DRIVER_CHANNEL_ID, {
    name: 'Conductor Activo',
    importance: N.AndroidImportance.LOW,          // Low = no sound, still shows in bar
    description: 'Notificación persistente cuando estás en modo conductor',
    lightColor: '#00E5FF',
    lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    showBadge: false,
    enableVibrate: false,
  });
  await N.setNotificationChannelAsync(NEW_BOOKING_CHANNEL_ID, {
    name: 'Nuevos servicios',
    importance: N.AndroidImportance.HIGH,         // High = banner + sound + heads-up
    description: 'Avisa cuando llega un nuevo servicio disponible',
    lightColor: '#00E5FF',
    lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    showBadge: true,
    enableVibrate: true,
    vibrationPattern: [0, 250, 200, 250],
  });
  await N.setNotificationChannelAsync(REPEAT_BOOKING_CHANNEL_ID, {
    name: 'Servicios pendientes',
    importance: N.AndroidImportance.HIGH,
    description: 'Vuelve a avisar si un servicio sigue sin conductor',
    lightColor: '#00E5FF',
    lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    showBadge: true,
    enableVibrate: true,
    vibrationPattern: [0, 500, 500, 500],
  });
}

/* ── Un solo aviso por servicio nuevo ──
 * El backend envía push (new-service-loop / booking-scheduled) y la cartelera, si está abierta, lanza una
 * notificación local del mismo servicio. Quien llegue primero "reclama" el bookingId y el otro se omite.
 */
const NEW_BOOKING_PUSH_TYPES = new Set(['new-service-loop', 'booking-scheduled']);
const DEDUPE_MS = 10 * 60 * 1000;
const claimedBookings = new Map<string, number>();

export function claimNewBookingNotice(bookingId: unknown): boolean {
  const id = String(bookingId ?? '').trim();
  if (!id) return true;
  const now = Date.now();
  for (const [key, at] of claimedBookings) if (now - at > DEDUPE_MS) claimedBookings.delete(key);
  if (claimedBookings.has(id)) return false;
  claimedBookings.set(id, now);
  return true;
}

/** Marca el instante del primer aviso para que el reintento de 32 s no salga de inmediato. */
export function rememberBookingNotice(bookingId: unknown): void {
  const id = String(bookingId ?? '').trim();
  if (!id) return;
  const now = Date.now();
  for (const [key, at] of claimedBookings) if (now - at > DEDUPE_MS) claimedBookings.delete(key);
  if (!claimedBookings.has(id)) claimedBookings.set(id, now);
}

/** Permite otro aviso del mismo servicio si ya pasaron 32 s y sigue libre. */
export function claimRepeatBookingNotice(bookingId: unknown): boolean {
  const id = String(bookingId ?? '').trim();
  if (!id) return true;
  const now = Date.now();
  for (const [key, at] of claimedBookings) if (now - at > DEDUPE_MS) claimedBookings.delete(key);
  const last = claimedBookings.get(id) ?? 0;
  if (last && now - last < REPEAT_BOOKING_NOTICE_MS) return false;
  claimedBookings.set(id, now);
  return true;
}

/** Comportamiento en primer plano: oculta el push de un servicio que la cartelera ya avisó. */
export function foregroundNotificationBehavior(notification: any) {
  const data = notification?.request?.content?.data as Record<string, unknown> | undefined;
  const chatShow = shouldShowChatPush(data);
  const show =
    chatShow &&
    (!data || !NEW_BOOKING_PUSH_TYPES.has(String(data.type)) || claimNewBookingNotice(data.bookingId));
  return {
    shouldShowAlert: show,
    shouldPlaySound: show,
    shouldSetBadge: false,
    shouldShowBanner: show,
    shouldShowList: show,
  };
}

/* ── Notify the driver about a brand-new booking that just appeared ── */
export async function notifyNewBooking(
  title: string,
  body: string,
  data?: Record<string, unknown>,
) {
  const N = await getNotifications();
  if (!N) return;
  const repeat = Boolean(data?.repeat);
  await N.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: { type: 'new-booking', ...(data || {}) },
      sound: true,
      ...(Platform.OS === 'android'
        ? { channelId: repeat ? REPEAT_BOOKING_CHANNEL_ID : NEW_BOOKING_CHANNEL_ID }
        : {}),
    },
    trigger: null,
  });
}

/* ── Silenciar notificación de "nueva reserva" cuando otro conductor la toma ──
 *
 * El backend dispara push type='booking-taken' con el mismo bookingId al que
 * antes envió 'new-service-loop'. Esta función busca en las notificaciones
 * presentes en el sistema (Android/iOS) las que tengan ese bookingId en su
 * data.bookingId y las descarta.
 *
 * Nota: NO cancela sonidos que ya se están reproduciendo (Android/iOS los
 * corren a nivel OS y no son abortables), pero sí quita la notificación
 * visual y evita que el conductor la siga tocando. Cuando arme el loop real
 * (fase futura con scheduleNotificationAsync + delays), esta función también
 * cancelará las notifs pendientes en cola.
 */
export async function stopNewServiceLoop(bookingId: string): Promise<void> {
  const N = await getNotifications();
  if (!N || !bookingId) return;
  try {
    const presented = await N.getPresentedNotificationsAsync();
    const matches = presented.filter((n: any) => {
      const d = n?.request?.content?.data;
      return d?.bookingId === bookingId;
    });
    await Promise.all(
      matches.map((n: any) =>
        N.dismissNotificationAsync(n.request.identifier).catch(() => {}),
      ),
    );
    if (matches.length > 0) {
      console.log(
        `[DriverNotificationService] stopNewServiceLoop: dismissed ${matches.length} notif(s) for booking ${bookingId}`,
      );
    }
  } catch (e) {
    console.warn('[DriverNotificationService] stopNewServiceLoop error:', e);
  }
}

/* ── Show the initial "driver is online" persistent notification ── */
export async function showDriverActiveNotification(driverName?: string) {
  const N = await getNotifications();
  if (!N) return;
  await N.scheduleNotificationAsync({
    identifier: DRIVER_NOTIFICATION_ID,
    content: {
      title: '🚗 T+Plus — Conductor Activo',
      body: driverName
        ? `${driverName}, estás en línea recibiendo solicitudes`
        : 'Estás en línea recibiendo solicitudes',
      data: { type: 'driver-active', screen: 'Home' },
      sound: false,
      sticky: true,                              // Android: non-dismissable
      autoDismiss: false,
      ...(Platform.OS === 'android' ? { channelId: DRIVER_CHANNEL_ID } : {}),
    },
    trigger: null,                                // Show immediately
  });
}

/* ── Update the persistent notification (e.g. during a trip) ── */
export async function updateDriverNotification(
  title: string,
  body: string,
  extraData?: Record<string, unknown>,
) {
  const N = await getNotifications();
  if (!N) return;
  await N.scheduleNotificationAsync({
    identifier: DRIVER_NOTIFICATION_ID,           // Same ID → replaces existing
    content: {
      title,
      body,
      data: { type: 'driver-active', ...(extraData || {}) },
      sound: false,
      sticky: true,
      autoDismiss: false,
      ...(Platform.OS === 'android' ? { channelId: DRIVER_CHANNEL_ID } : {}),
    },
    trigger: null,
  });
}

/* ── Dismiss the persistent notification (driver goes offline) ── */
export async function dismissDriverNotification() {
  const N = await getNotifications();
  if (!N) return;
  try {
    await N.dismissNotificationAsync(DRIVER_NOTIFICATION_ID);
  } catch {
    // Notification might not exist — safe to ignore
  }
}
