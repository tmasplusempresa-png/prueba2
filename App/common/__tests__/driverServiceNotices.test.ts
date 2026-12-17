import {
  TAKEN_SERVICE_TTL_MS,
  parseBookingTakenAtMs,
} from '@/common/services/driverServiceNotices';

describe('TAKEN_SERVICE_TTL_MS', () => {
  it('dura 2 minutos', () => {
    expect(TAKEN_SERVICE_TTL_MS).toBe(2 * 60 * 1000);
  });
});

describe('parseBookingTakenAtMs', () => {
  it('lee updated_at del booking', () => {
    const ms = parseBookingTakenAtMs({ updated_at: '2026-12-17T14:00:00.000Z' });
    expect(ms).toBe(Date.parse('2026-12-17T14:00:00.000Z'));
  });

  it('devuelve null si no hay fecha', () => {
    expect(parseBookingTakenAtMs({})).toBeNull();
    expect(parseBookingTakenAtMs(null)).toBeNull();
  });
});
