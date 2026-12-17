/** Textos y deduplicado de avisos de chat. Sin React Native ni Supabase. */

export type ChatNoticeRole = 'driver' | 'customer' | 'admin';

const CLAIM_TTL_MS = 10 * 60 * 1000;
const claimed = new Map<string, number>();

export function chatNotificationTitle(senderRole: ChatNoticeRole): string {
  if (senderRole === 'driver') return 'Mensaje Conductor';
  if (senderRole === 'admin') return 'Mensaje Admin';
  return 'Mensaje Cliente';
}

export function truncateChatBody(message: string, max = 180): string {
  const text = String(message || '').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

function pruneClaims(now: number): void {
  for (const [key, at] of claimed) {
    if (now - at > CLAIM_TTL_MS) claimed.delete(key);
  }
}

export function hasChatNotice(messageId: unknown): boolean {
  const id = String(messageId ?? '').trim();
  if (!id) return false;
  pruneClaims(Date.now());
  return claimed.has(id);
}

/** True si este mensaje aún no avisó. El primero gana. */
export function claimChatNotice(messageId: unknown): boolean {
  const id = String(messageId ?? '').trim();
  if (!id) return true;
  const now = Date.now();
  pruneClaims(now);
  if (claimed.has(id)) return false;
  claimed.set(id, now);
  return true;
}
