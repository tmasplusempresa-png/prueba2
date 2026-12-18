import { Buffer } from 'buffer';
import { SUPABASE_URL, getSupabaseAuthHeaders, hasUserAuthHeader } from '@/config/SupabaseConfig';

/**
 * Empresas en las que el usuario de la sesión es colaborador activo.
 *
 * Esquema core: RPC `app_mis_empresas()` (empresa_colaborador + perfil_empresa).
 * Solo devuelve vínculos activos de empresas no bloqueadas; lista vacía = sin servicio empresarial.
 */
export interface MyCompany {
  id: string;
  name: string;
  logoUrl: string | null;
  /** Empresa con flujo de usuarios aprobadores activo. */
  requiresApprovers: boolean;
  /** El usuario actual es aprobador en esta empresa. */
  isApprover: boolean;
  /** Aprobador asignado (si es usuario normal). */
  approverId: string | null;
  approverName: string | null;
}

/** Empresa a la que se factura un viaje, con los datos que le tocan a quien consulta. */
export interface BookingCompany extends MyCompany {
  /** Centro de costo o motivo: solo lo recibe el pasajero. */
  costCenter: string | null;
  /** Si T+Plus ya le pagó el viaje al conductor: solo lo recibe el conductor. */
  driverPaymentStatus: 'pagado' | 'sin_pagar' | null;
}

export type CorporateRequestStatus =
  | 'pendiente_aprobacion'
  | 'aprobada'
  | 'rechazada'
  | 'lanzada'
  | 'cancelada';

export interface CorporateTripRequest {
  id: string;
  companyId: string;
  companyName: string | null;
  collaboratorId: string;
  collaboratorName: string | null;
  approverId: string | null;
  approverName: string | null;
  bookingId: string | null;
  status: CorporateRequestStatus;
  pickupAddress: string;
  dropAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropLat: number;
  dropLng: number;
  categoryId: number | null;
  bookingType: 'immediate' | 'scheduled';
  requestedAt: string | null;
  distanceKm: number | null;
  durationSec: number | null;
  estimate: number | null;
  costEstimate: number | null;
  costCenter: string | null;
  observations: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

/**
 * Cabecera con la empresa elegida al crear una reserva con pago empresarial.
 * La lee el trigger de `reserva` (request.headers) cuando el colaborador pertenece a varias empresas.
 */
export const CORPORATE_COMPANY_HEADER = 'x-tplus-empresa';
/** Centro de costo o motivo del viaje empresarial (texto UTF-8 en base64: las cabeceras no admiten tildes). */
export const CORPORATE_COST_CENTER_HEADER = 'x-tplus-centro-costo';
export const COST_CENTER_MAX_LENGTH = 80;

export const encodeCostCenterHeader = (text: string): string =>
  Buffer.from(text.trim().slice(0, COST_CENTER_MAX_LENGTH), 'utf8').toString('base64');

const callRpc = async (
  fn: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<any> => {
  const headers = await getSupabaseAuthHeaders(true);
  if (!hasUserAuthHeader(headers)) return null;

  const resp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
    signal,
  });
  if (!resp.ok) {
    const text = await resp.text();
    console.warn(`[companiesService] ${fn}`, resp.status, text);
    const err: any = new Error(text || `Error en ${fn}`);
    err.status = resp.status;
    throw err;
  }
  return resp.json();
};

const callRpcRows = async (
  fn: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<any[]> => {
  try {
    const rows = await callRpc(fn, args, signal);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
};

const toCompany = (row: any): MyCompany => ({
  id: String(row.id_empresa),
  name: String(row.nombre || 'Empresa'),
  logoUrl: row.logo_url ? String(row.logo_url) : null,
  requiresApprovers: !!row.requiere_usuarios_aprobadores,
  isApprover: !!row.es_aprobador,
  approverId: row.id_aprobador ? String(row.id_aprobador) : null,
  approverName: row.aprobador_nombre ? String(row.aprobador_nombre) : null,
});

const toBookingCompany = (row: any): BookingCompany => ({
  ...toCompany(row),
  costCenter: row.centro_costo ? String(row.centro_costo) : null,
  driverPaymentStatus:
    row.estado_pago_conductor === 'pagado' || row.estado_pago_conductor === 'sin_pagar'
      ? row.estado_pago_conductor
      : null,
});

const toTripRequest = (row: any): CorporateTripRequest => {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const payloadName = payload.customer_name ? String(payload.customer_name) : null;
  return {
    id: String(row.id),
    companyId: String(row.id_empresa),
    companyName: row.empresa_nombre ? String(row.empresa_nombre) : null,
    collaboratorId: String(row.id_colaborador),
    collaboratorName: row.colaborador_nombre
      ? String(row.colaborador_nombre)
      : payloadName,
    approverId: row.id_aprobador ? String(row.id_aprobador) : null,
    approverName: row.aprobador_nombre ? String(row.aprobador_nombre) : null,
    bookingId: row.id_reserva ? String(row.id_reserva) : null,
    status: row.estado,
    pickupAddress: String(row.origen_direccion || ''),
    dropAddress: String(row.destino_direccion || ''),
    pickupLat: Number(row.origen_lat),
    pickupLng: Number(row.origen_lng),
    dropLat: Number(row.destino_lat),
    dropLng: Number(row.destino_lng),
    categoryId: row.id_categoria != null ? Number(row.id_categoria) : null,
    bookingType: row.tipo_reserva === 'scheduled' ? 'scheduled' : 'immediate',
    requestedAt: row.solicitado_en ? String(row.solicitado_en) : null,
    distanceKm: row.distancia_km != null ? Number(row.distancia_km) : null,
    durationSec: row.duracion_seg != null ? Number(row.duracion_seg) : null,
    estimate: row.precio_estimado != null ? Number(row.precio_estimado) : null,
    costEstimate: row.costo_estimado != null ? Number(row.costo_estimado) : null,
    costCenter: row.centro_costo ? String(row.centro_costo) : null,
    observations: row.observaciones ? String(row.observaciones) : null,
    payload,
    createdAt: String(row.creado_en || ''),
  };
};

export const fetchMyCompanies = async (signal?: AbortSignal): Promise<MyCompany[]> =>
  (await callRpcRows('app_mis_empresas', {}, signal))
    .filter((row) => row?.id_empresa)
    .map(toCompany);

/** Empresa a la que se factura un viaje (RPC `app_reserva_empresa`); solo pasajero, conductor o admin. */
export const fetchBookingCompany = async (
  bookingId: string,
  signal?: AbortSignal,
): Promise<BookingCompany | null> => {
  const rows = await callRpcRows('app_reserva_empresa', { p_reserva: bookingId }, signal);
  const row = rows[0];
  return row ? toBookingCompany(row) : null;
};

/** Igual que fetchBookingCompany para una lista de viajes (máx. 200), indexado por id de reserva. */
export const fetchBookingsCompanies = async (
  bookingIds: string[],
  signal?: AbortSignal,
): Promise<Record<string, BookingCompany>> => {
  if (bookingIds.length === 0) return {};
  const rows = await callRpcRows('app_reservas_empresa', { p_reservas: bookingIds.slice(0, 200) }, signal);
  return Object.fromEntries(rows.map((row) => [String(row.id_reserva), toBookingCompany(row)]));
};

export type CreateCorporateApprovalResult =
  | { requiresApproval: false; createBookingDirectly: true }
  | { requiresApproval: true; createBookingDirectly: false; requestId: string; status: string };

/** Decide si el viaje empresarial va directo a conductores o queda pendiente de aprobación. */
export const createCorporateApprovalGate = async (input: {
  companyId: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropAddress: string;
  dropLat: number;
  dropLng: number;
  categoryId?: number | null;
  bookingType?: 'immediate' | 'scheduled';
  requestedAt?: string | null;
  distanceKm?: number;
  durationSec?: number;
  estimate?: number;
  costEstimate?: number;
  costCenter?: string;
  observations?: string;
  payload?: Record<string, unknown>;
}): Promise<CreateCorporateApprovalResult> => {
  const result = await callRpc('app_empresa_crear_solicitud', {
    p_input: {
      id_empresa: input.companyId,
      origen_direccion: input.pickupAddress,
      origen_lat: input.pickupLat,
      origen_lng: input.pickupLng,
      destino_direccion: input.dropAddress,
      destino_lat: input.dropLat,
      destino_lng: input.dropLng,
      id_categoria: input.categoryId ?? null,
      tipo_reserva: input.bookingType || 'immediate',
      solicitado_en: input.requestedAt || null,
      distancia_km: input.distanceKm ?? null,
      duracion_seg: input.durationSec ?? null,
      precio_estimado: input.estimate ?? null,
      costo_estimado: input.costEstimate ?? null,
      centro_costo: input.costCenter || null,
      observaciones: input.observations || null,
      payload: input.payload || {},
    },
  });
  if (result?.crear_reserva_directa) {
    return { requiresApproval: false, createBookingDirectly: true };
  }
  return {
    requiresApproval: true,
    createBookingDirectly: false,
    requestId: String(result.id_solicitud),
    status: String(result.estado || 'pendiente_aprobacion'),
  };
};

export const fetchMyCorporateRequests = async (
  status?: CorporateRequestStatus | null,
  signal?: AbortSignal,
): Promise<CorporateTripRequest[]> =>
  (await callRpcRows('app_empresa_mis_solicitudes', { p_estado: status ?? null }, signal)).map(toTripRequest);

export const fetchCorporateRequestsToApprove = async (
  signal?: AbortSignal,
): Promise<CorporateTripRequest[]> =>
  (await callRpcRows('app_empresa_solicitudes_por_aprobar', {}, signal)).map(toTripRequest);

export const decideCorporateRequest = async (
  requestId: string,
  approve: boolean,
  note?: string,
): Promise<void> => {
  await callRpc('app_empresa_decidir_solicitud', {
    p_solicitud: requestId,
    p_aprobar: approve,
    p_nota: note || null,
  });
};

export const cancelCorporateRequest = async (requestId: string): Promise<void> => {
  await callRpc('app_empresa_cancelar_solicitud', { p_solicitud: requestId });
};

export const markCorporateRequestLaunched = async (
  requestId: string,
  bookingId: string,
): Promise<void> => {
  await callRpc('app_empresa_marcar_solicitud_lanzada', {
    p_solicitud: requestId,
    p_reserva: bookingId,
  });
};
