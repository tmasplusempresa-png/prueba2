import {
  CURTAIN_BUMP_MS,
  orderCurtainServices,
  rememberCurtainSightings,
} from '@/common/utils/driverCurtainOrder';

const item = (id: string, createdAt: string) => ({ id, created_at: createdAt });

describe('orderCurtainServices', () => {
  it('pone primero el servicio más nuevo', () => {
    const ordered = orderCurtainServices(
      [
        item('old', '2026-12-17T10:00:00.000Z'),
        item('new', '2026-12-17T10:05:00.000Z'),
      ],
      { now: Date.parse('2026-12-17T10:06:00.000Z'), bumpAt: 0 },
    );
    expect(ordered.map((row) => row.id)).toEqual(['new', 'old']);
  });

  it('a los 35 s el servicio que sigue esperando vuelve arriba', () => {
    const started = Date.parse('2026-12-17T10:00:00.000Z');
    const bumpAt = started + CURTAIN_BUMP_MS;
    const ordered = orderCurtainServices(
      [
        item('waiting', '2026-12-17T10:00:00.000Z'),
        item('newer', '2026-12-17T10:00:20.000Z'),
      ],
      { now: bumpAt, bumpAt },
    );
    expect(ordered.map((row) => row.id)).toEqual(['waiting', 'newer']);
  });

  it('un servicio que llega después del salto queda otra vez arriba', () => {
    const started = Date.parse('2026-12-17T10:00:00.000Z');
    const bumpAt = started + CURTAIN_BUMP_MS;
    const ordered = orderCurtainServices(
      [
        item('waiting', '2026-12-17T10:00:00.000Z'),
        item('fresh', '2026-12-17T10:00:40.000Z'),
      ],
      { now: started + 40_000, bumpAt },
    );
    expect(ordered.map((row) => row.id)).toEqual(['fresh', 'waiting']);
  });
});

describe('rememberCurtainSightings', () => {
  it('guarda la primera vez que se ve un servicio y olvida los que salieron', () => {
    const first = rememberCurtainSightings([{ id: 'a' }], {}, 1000);
    expect(first).toEqual({ a: 1000 });
    const second = rememberCurtainSightings([{ id: 'b' }], first, 2000);
    expect(second).toEqual({ b: 2000 });
  });
});
