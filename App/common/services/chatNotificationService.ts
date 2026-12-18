/**
 * Notificaciones de mensajes del chat del viaje (cliente <-> conductor, y admin).
 * Push remota vía sendPush (llega con la app en segundo plano o cerrada) y
 * aviso local si el destinatario tiene la app abierta y el push aún no avisó.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { SUPABASE_URL, SUPABASE_ANON_KEY, getSupabaseAuthHeaders } from '@/config/SupabaseConfig';
import type { ChatMessage, ChatRole } from '@/common/services/chatService';
import {
  chatNotificationTitle,
  claimChatNotice,
  hasChatNotice,
  truncateChatBody,
} from '@/common/utils/chatNotificationCopy';

export {
  chatNotificationTitle,
  claimChatNotice,
  hasChatNotice,
  truncateChatBody,
} from '@/common/utils/chatNotificationCopy';

// v3: Android no cambia el sonido de un canal ya creado; hay que crear uno nuevo
// para que suene sound_ms.mp3 en vez del default del canal anterior.
// v4: renombre sound-ms → sound_ms (Android no admite guion en resource names).
export const CHAT_CHANNEL_ID = 'chat-messages-v4';
export const CHAT_SOUND = 'sound_ms.mp3';
export const CHAT_PUSH_TYPE = 'chat-message';

let activeChatBookingId: string | null = null;

export function setActiveChatBooking(bookingId: string | null): void {
  activeChatBookingId = bookingId ? String(bookingId) : null;
}

export function isChatOpenFor(bookingId: unknown): boolean {
  const id = String(bookingId ?? '').trim();
  return !!id && id === String(activeChatBookingId || '');
}

export function shouldShowChatPush(data: Record<string, unknown> | undefined): boolean {
  if (!data || String(data.type) !== CHAT_PUSH_TYPE) return true;
  if (isChatOpenFor(data.bookingId)) return false;
  return claimChatNotice(data.messageId);
}

async function getNotifications() {
  if (Constants.appOwnership === 'expo') return null;
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

export async function ensureChatNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const N = await getNotifications();
  if (!N) return;
  await N.setNotificationChannelAsync(CHAT_CHANNEL_ID, {
    name: 'Mensajes del viaje',
    importance: N.AndroidImportance.HIGH,
    description: 'Avisos cuando el cliente, el conductor o el admin escriben en el chat',
    lightColor: '#00E5FF',
    sound: CHAT_SOUND,
    vibrationPattern: [0, 180, 120, 180],
    enableVibrate: true,
    lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    showBadge: true,
  });
}

export async function presentLocalChatNotification(
  msg: ChatMessage,
  recipientRole: ChatRole,
): Promise<void> {
  if (isChatOpenFor(msg.booking_id)) return;
  // No reclamar aquí: el handler de foreground reclama al mostrar. Si se
  // reclamara antes, el mismo aviso local se ocultaría a sí mismo.
  if (hasChatNotice(msg.id)) return;
  const N = await getNotifications();
  if (!N) return;
  await ensureChatNotificationChannel();
  await N.scheduleNotificationAsync({
    content: {
      title: chatNotificationTitle(msg.sender_role),
      body: truncateChatBody(msg.message),
      data: {
        type: CHAT_PUSH_TYPE,
        bookingId: msg.booking_id,
        messageId: msg.id,
        role: recipientRole,
      },
      // iOS usa el nombre del archivo; Android toma el sonido del channelId.
      sound: CHAT_SOUND,
      ...(Platform.OS === 'android' ? { channelId: CHAT_CHANNEL_ID } : {}),
    },
    trigger: null,
  });
}

async function fetchBookingParties(
  bookingId: string,
): Promise<{ customerId: string | null; driverId: string | null }> {
  const headers = await getSupabaseAuthHeaders();
  const url =
    `${SUPABASE_URL}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}` +
    `&select=customer_id,driver_id&limit=1`;
  const res = await fetch(url, { headers: { ...headers, Accept: 'application/json' } });
  if (!res.ok) return { customerId: null, driverId: null };
  const rows = await res.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  return {
    customerId: row?.customer_id ? String(row.customer_id) : null,
    driverId: row?.driver_id ? String(row.driver_id) : null,
  };
}

async function sendChatPush(
  userIds: string[],
  title: string,
  body: string,
  data: Record<string, unknown>,
): Promise<void> {
  const ids = userIds.filter(Boolean);
  if (!ids.length) return;
  const headers = await getSupabaseAuthHeaders(true);
  await fetch(`${SUPABASE_URL}/functions/v1/sendPush`, {
    method: 'POST',
    headers: { ...headers, apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({
      user_ids: ids,
      title,
      body,
      data,
      sound: 'chat',
      channelId: CHAT_CHANNEL_ID,
    }),
  });
}

/** Tras enviar un mensaje: avisar al otro participante del viaje. Best-effort. */
export async function notifyChatMessageSent(
  msg: ChatMessage,
  senderRole: ChatRole,
): Promise<void> {
  try {
    const { customerId, driverId } = await fetchBookingParties(msg.booking_id);
    const recipientId = senderRole === 'driver' ? customerId : driverId;
    const recipientRole: ChatRole = senderRole === 'driver' ? 'customer' : 'driver';
    if (!recipientId) return;
    await sendChatPush(
      [recipientId],
      chatNotificationTitle(senderRole),
      truncateChatBody(msg.message),
      {
        type: CHAT_PUSH_TYPE,
        bookingId: msg.booking_id,
        messageId: msg.id,
        role: recipientRole,
      },
    );
  } catch (e) {
    console.warn('[chatNotification] push falló:', e);
  }
}
