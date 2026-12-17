import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { fetchMessages, type ChatRole } from '@/common/services/chatService';
import {
  presentLocalChatNotification,
  setActiveChatBooking,
} from '@/common/services/chatNotificationService';

const POLL_MS = 4000;

/**
 * Mientras hay un viaje activo, avisa si llega un mensaje nuevo y el chat no
 * está abierto. El primer ciclo solo memoriza los ids ya existentes para no
 * disparar el historial. Los mensajes de cliente/conductor también llegan por
 * push; el claim evita el doble aviso. El admin (web) no envía push: este
 * polling cubre ese caso con la app abierta.
 */
export function useIncomingChatAlerts(
  bookingId: string | null | undefined,
  myRole: ChatRole,
  chatOpen: boolean,
  enabled = true,
): void {
  const seenRef = useRef<Set<string>>(new Set());
  const primedRef = useRef(false);

  useEffect(() => {
    if (chatOpen && bookingId) setActiveChatBooking(String(bookingId));
    else setActiveChatBooking(null);
    return () => setActiveChatBooking(null);
  }, [chatOpen, bookingId]);

  useFocusEffect(
    useCallback(() => {
      if (!bookingId || !enabled) return;

      seenRef.current = new Set();
      primedRef.current = false;
      let cancelled = false;

      const tick = async () => {
        const messages = await fetchMessages(bookingId);
        if (cancelled) return;

        if (!primedRef.current) {
          messages.forEach((m) => seenRef.current.add(m.id));
          primedRef.current = true;
          return;
        }

        const appActive = AppState.currentState === 'active';
        for (const m of messages) {
          if (seenRef.current.has(m.id)) continue;
          seenRef.current.add(m.id);
          if (m.sender_role === myRole) continue;
          if (!appActive) continue;
          await presentLocalChatNotification(m, myRole);
        }
      };

      tick();
      const id = setInterval(tick, POLL_MS);
      return () => {
        cancelled = true;
        clearInterval(id);
      };
    }, [bookingId, myRole, enabled]),
  );
}
