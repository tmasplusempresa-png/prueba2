export const CURTAIN_BUMP_MS = 35_000;
export const REPEAT_BOOKING_NOTICE_MS = 32_000;

export function bookingCreatedMs(item: any): number {
  const raw = item?.created_at ?? item?.creado_en ?? item?.booking_date ?? item?.solicitado_en;
  if (raw == null || raw === '') return 0;
  const normalized = String(raw).includes('T') ? String(raw) : String(raw).replace(' ', 'T');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

function waitingSinceMs(item: any, firstSeenAt: Record<string, number>, now: number): number {
  const created = bookingCreatedMs(item);
  if (created > 0) return created;
  const seen = firstSeenAt[String(item?.id ?? '')];
  return seen && seen > 0 ? seen : now;
}

/**
 * Nuevos arriba. Cada 35 s, un servicio que sigue esperando vuelve al tope
 * (clave de orden = instante del último salto). Un servicio más nuevo que
 * llega después de ese salto queda otra vez arriba hasta el siguiente ciclo.
 */
export function orderCurtainServices<T extends { id?: unknown }>(
  items: T[],
  opts: {
    now: number;
    bumpAt: number;
    firstSeenAt?: Record<string, number>;
  },
): T[] {
  const firstSeenAt = opts.firstSeenAt ?? {};
  const now = opts.now;
  const bumpAt = opts.bumpAt;

  const sortKey = (item: T): number => {
    const since = waitingSinceMs(item, firstSeenAt, now);
    const waitingLongEnough = bumpAt > 0 && bumpAt - since >= CURTAIN_BUMP_MS;
    return waitingLongEnough ? bumpAt : since;
  };

  return [...items].sort((a, b) => {
    const keyDiff = sortKey(b) - sortKey(a);
    if (keyDiff !== 0) return keyDiff;
    return bookingCreatedMs(b) - bookingCreatedMs(a);
  });
}

export function rememberCurtainSightings(
  items: { id?: unknown }[],
  firstSeenAt: Record<string, number>,
  now: number,
): Record<string, number> {
  const next = { ...firstSeenAt };
  const alive = new Set(items.map((item) => String(item?.id ?? '')).filter(Boolean));
  for (const id of Object.keys(next)) {
    if (!alive.has(id)) delete next[id];
  }
  for (const id of alive) {
    if (!next[id]) next[id] = now;
  }
  return next;
}
