/**
 * Contacto de confianza + cambio de destino durante el viaje.
 * Backend: migración 026 (TmasPlus_webSite/database/core_web/026_contacto_confianza_cambio_destino.sql).
 * Las escrituras van por RPC; el push se envía con la Edge Function `sendPush` (user_ids = persona.id).
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY, getSupabaseAuthHeaders } from '@/config/SupabaseConfig';

async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const headers = await getSupabaseAuthHeaders(true);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...headers, apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* respuesta vacía */ }
  if (!res.ok) throw new Error(body?.message || `Error ${res.status}`);
  return body as T;
}

/** Push best-effort: nunca lanza. */
export async function pushToPersonas(
  userIds: string[],
  title: string,
  body: string,
  data: Record<string, unknown> = {},
) {
  if (!userIds.length) return;
  try {
    const headers = await getSupabaseAuthHeaders(true);
    await fetch(`${SUPABASE_URL}/functions/v1/sendPush`, {
      method: 'POST',
      headers: { ...headers, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ user_ids: userIds, title, body, data }),
    });
  } catch (e) {
    console.warn('[tripSafety] push falló:', e);
  }
}

// ───────────── Contacto de confianza ─────────────
export type ConfianzaEnviado = { id: string; estado: 'PENDIENTE' | 'ACEPTADO'; id_persona: string; nombre: string; telefono: string };
export type ConfianzaRecibido = { id: string; id_persona: string; nombre: string };

export const buscarClientePorTelefono = (telefono: string) =>
  rpc<{ id: string; nombre: string } | null>('buscar_cliente_por_telefono', { p_telefono: telefono });

export const listarContactosConfianza = () =>
  rpc<{ enviados: ConfianzaEnviado[]; recibidos: ConfianzaRecibido[] }>('listar_contactos_confianza');

export const eliminarContactoConfianza = (id: string) => rpc('eliminar_contacto_confianza', { p_id: id });

/** Teléfonos de los contactos ACEPTADOS. Ante un error devuelve [] para no bloquear el compartir. */
export async function telefonosContactosAceptados(): Promise<string[]> {
  try {
    const { enviados } = await listarContactosConfianza();
    return enviados.filter((c) => c.estado === 'ACEPTADO' && c.telefono).map((c) => c.telefono);
  } catch (e) {
    console.warn('[tripSafety] no se pudieron leer los contactos:', e);
    return [];
  }
}

export async function solicitarContactoConfianza(idContacto: string) {
  const r = await rpc<{ id: string; estado: string; nuevo: boolean; nombre_cliente?: string }>(
    'solicitar_contacto_confianza',
    { p_id_contacto: idContacto },
  );
  if (r.nuevo) {
    await pushToPersonas(
      [idContacto],
      'Contacto de confianza',
      `${r.nombre_cliente || 'Un cliente'} quiere agregarte como contacto de confianza. Ábrelo en Contacto de seguridad para aceptar.`,
      { type: 'trusted_contact_request', id: r.id },
    );
  }
  return r;
}

export async function responderContactoConfianza(id: string, acepta: boolean) {
  const r = await rpc<{ estado: string; id_cliente: string; nombre_contacto: string }>(
    'responder_contacto_confianza',
    { p_id: id, p_acepta: acepta },
  );
  await pushToPersonas(
    [r.id_cliente],
    'Contacto de confianza',
    `${r.nombre_contacto || 'Tu contacto'} ${acepta ? 'aceptó' : 'rechazó'} ser tu contacto de confianza.`,
    { type: 'trusted_contact_response', estado: r.estado },
  );
  return r;
}

// ───────────── Cambio de destino ─────────────
export type CambioDestino = {
  id: string;
  id_reserva: string;
  id_conductor: string;
  id_cliente: string;
  destino_direccion: string;
  destino_lat: number;
  destino_lng: number;
  estado: 'PENDIENTE' | 'ACEPTADO' | 'RECHAZADO' | 'CANCELADO';
  /** Migración 029: viaje empresarial -> el cambio lo decide la empresa, no el pasajero. */
  id_empresa?: string | null;
  /** CONDUCTOR: lo propuso el conductor. EMPRESA: lo cambió directamente la empresa/admin. */
  origen?: 'CONDUCTOR' | 'EMPRESA';
  aprobado_por?: string | null;
};

export async function solicitarCambioDestino(
  reservaId: string,
  place: { address: string; lat: number; lng: number },
) {
  const r = await rpc<{
    id: string;
    id_cliente: string;
    nombre_conductor: string;
    id_empresa?: string | null;
    aprobadores?: string[];
  }>('solicitar_cambio_destino', {
    p_reserva: reservaId,
    p_direccion: place.address,
    p_lat: place.lat,
    p_lng: place.lng,
  });
  if (r.id_empresa) {
    // Viaje empresarial: lo aprueba la empresa (web) o un aprobador; el pasajero solo es informado.
    await pushToPersonas(
      r.aprobadores || [],
      'Cambio de destino por aprobar',
      `${r.nombre_conductor || 'El conductor'} propone terminar el viaje en: ${place.address}.`,
      { type: 'destination_change_company_request', id: r.id, bookingId: reservaId },
    );
    await pushToPersonas(
      [r.id_cliente],
      'Cambio de destino solicitado',
      `Tu conductor propone terminar en: ${place.address}. Tu empresa debe aprobarlo; te avisaremos.`,
      { type: 'destination_change_request', id: r.id, bookingId: reservaId },
    );
  } else {
    await pushToPersonas(
      [r.id_cliente],
      'Cambio de destino',
      `Tu conductor propone terminar el viaje en: ${place.address}. Ábrelo para aceptar o rechazar.`,
      { type: 'destination_change_request', id: r.id, bookingId: reservaId },
    );
  }
  return r;
}

export async function responderCambioDestino(id: string, acepta: boolean) {
  const r = await rpc<{
    estado: string;
    id_conductor: string;
    id_reserva: string;
    direccion: string;
    contactos: string[];
    nombre_cliente: string;
  }>('responder_cambio_destino', { p_id: id, p_acepta: acepta });

  await pushToPersonas(
    [r.id_conductor],
    'Cambio de destino',
    acepta ? `El cliente aceptó terminar en: ${r.direccion}.` : 'El cliente rechazó el cambio de destino.',
    { type: 'destination_change_response', estado: r.estado, bookingId: r.id_reserva },
  );
  if (acepta && r.contactos?.length) {
    await pushToPersonas(
      r.contactos,
      'Cambio de destino de un viaje',
      `${r.nombre_cliente || 'Tu contacto'} cambió el destino de su viaje. Nuevo destino: ${r.direccion}.`,
      { type: 'destination_changed_contact', bookingId: r.id_reserva },
    );
  }
  return r;
}

/** Al cerrar el servicio: avisa al cliente y a sus contactos ACEPTADOS de dónde terminó. Best-effort. */
export async function notificarCierreServicio(reservaId: string, direccionFinal: string) {
  try {
    const r = await rpc<{ id_cliente: string; nombre_cliente: string; contactos: string[] }>(
      'contactos_confianza_de_reserva',
      { p_reserva: reservaId },
    );
    await pushToPersonas(
      [r.id_cliente],
      'Servicio finalizado',
      `Tu servicio terminó en: ${direccionFinal}.`,
      { type: 'service_ended', bookingId: reservaId },
    );
    await pushToPersonas(
      r.contactos || [],
      'Servicio finalizado',
      `${r.nombre_cliente || 'Tu contacto'} terminó su servicio en: ${direccionFinal}.`,
      { type: 'service_ended_contact', bookingId: reservaId },
    );
  } catch (e) {
    console.warn('[tripSafety] aviso de cierre falló:', e);
  }
}
