/**
 * Cierre de tarifa (addActualsToBooking) con datos inventados.
 * Sin red ni base: Supabase y el respaldo local de GPS están simulados;
 * FareCalculator, detección de aeropuerto y distancia GPS son los reales.
 */
import { addActualsToBooking } from '@/common/other/sharedFunctions';

const mockDb: { tracking: any[]; updates: any[] } = { tracking: [], updates: [] };

const NOW = new Date('2026-01-15T15:00:00.000Z');
const TRIP_MINUTES = 10;

// Tarifas inventadas: $1.000/km, $200/min, base $3.000, aeropuerto $10.000.
const mockCarType = {
  name: 'PRUEBA',
  price_per_km: 1000,
  rate_per_hour: 200,
  base_price: 3000,
  min_fare: 5000,
  delta_aeropuerto: 10000,
  delta_aeropuerto_prog: 4000,
  convenience_fee: 0,
};

jest.mock('@/config/SupabaseConfig', () => ({
  __esModule: true,
  default: {
    from: (table: string) => {
      const query: any = {
        select: () => query,
        eq: () => query,
        limit: async () => ({ data: [mockCarType], error: null }),
        order: async () => ({ data: mockDb.tracking, error: null }),
        maybeSingle: async () => ({
          data: { trip_start_time: '2026-01-15T14:50:00.000Z', distance: null },
          error: null,
        }),
        update: (values: any) => {
          mockDb.updates.push({ table, values });
          return { eq: async () => ({ error: null }) };
        },
      };
      return query;
    },
  },
}));

jest.mock('@/common/services/driverLocationTask', () => ({
  getLocalTrackingBackup: jest.fn(async () => []),
  clearLocalTrackingBackup: jest.fn(async () => {}),
}));

// Puntos lejos de cualquier aeropuerto y un punto sobre El Dorado.
const PICKUP = { lat: 4.6, lng: -74.08, add: 'Origen inventado' };
const CITY_DROP = { lat: 4.65, lng: -74.06, add: 'Destino en la ciudad' };
const AIRPORT_DROP = { lat: 4.6988, lng: -74.1414, add: 'Aeropuerto El Dorado' };

/** Ruta recta hacia el norte: cada paso son ~556 m cada 30 s. */
const setRoute = (steps: number) => {
  const start = NOW.getTime() - TRIP_MINUTES * 60_000;
  mockDb.tracking = Array.from({ length: steps + 1 }, (_, i) => ({
    lat: PICKUP.lat + i * 0.005,
    lng: PICKUP.lng,
    created_at: new Date(start + i * 30_000).toISOString(),
  }));
};

const makeBooking = (extra: Record<string, any> = {}) => ({
  id: 'reserva-inventada',
  carType: 'PRUEBA',
  status: 'COMPLETE',
  pickup: PICKUP,
  drop: CITY_DROP,
  distance: '5',
  trip_cost: 9000,
  payment_mode: 'cash',
  ...extra,
});

const lastUpdate = () => mockDb.updates[mockDb.updates.length - 1].values;

beforeAll(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.setSystemTime(NOW);
  mockDb.tracking = [];
  mockDb.updates = [];
});

describe('addActualsToBooking', () => {
  it('(a) distancia real mayor que la cotizada: cobra por la real', async () => {
    setRoute(20); // ~11,1 km

    const result = await addActualsToBooking(makeBooking());

    // 11.119 (km) + 2.000 (10 min) + 3.000 (base) = 16.119 -> 16.200
    expect(result.distance).toBe('11'); // se guarda sin decimales (settings.decimal = 0)
    expect(result.trip_cost).toBe(16200);
    expect(lastUpdate()).toMatchObject({ trip_cost: 16200, price: 16200, driver_share: 16200 });
  });

  it('(b) distancia real menor: respeta el mínimo cotizado', async () => {
    setRoute(4); // ~2,2 km -> recálculo 7.300

    const result = await addActualsToBooking(makeBooking({ trip_cost: 15000 }));

    expect(result.distance).toBe('2');
    expect(result.trip_cost).toBe(15000);
  });

  describe('(c) recargo de aeropuerto según el destino vigente', () => {
    beforeEach(() => setRoute(4));

    it('destino original en aeropuerto: suma el recargo', async () => {
      const result = await addActualsToBooking(makeBooking({ drop: AIRPORT_DROP, trip_cost: 5000 }));

      expect(result.trip_cost).toBe(17300);
    });

    it('destino nuevo fuera del aeropuerto: no suma el recargo y guarda el nuevo', async () => {
      const result = await addActualsToBooking(makeBooking({ drop: CITY_DROP, trip_cost: 5000 }));

      expect(result.trip_cost).toBe(7300);
      expect(lastUpdate()).toMatchObject({
        drop_lat: CITY_DROP.lat,
        drop_lng: CITY_DROP.lng,
        drop_address: CITY_DROP.add,
      });
    });

    it('destino nuevo en aeropuerto: suma el recargo y guarda el nuevo', async () => {
      const result = await addActualsToBooking(makeBooking({ drop: AIRPORT_DROP, trip_cost: 7000 }));

      expect(result.trip_cost).toBe(17300);
      expect(lastUpdate().drop_address).toBe(AIRPORT_DROP.add);
    });

    it('se cotizó al aeropuerto y cambió a la ciudad: el mínimo cotizado se mantiene', async () => {
      const result = await addActualsToBooking(makeBooking({ drop: CITY_DROP, trip_cost: 20000 }));

      expect(result.trip_cost).toBe(20000);
    });
  });

  it('(d) reserva recomendada: el precio fijo no cambia', async () => {
    setRoute(20);

    const result = await addActualsToBooking(
      makeBooking({ payment_mode: 'recomendado', trip_cost: 12000, drop: AIRPORT_DROP }),
      { isScheduled: true },
    );

    expect(result.trip_cost).toBe(12000);
    expect(result.price).toBe(12000);
  });
});
