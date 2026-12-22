/**
 * Cambio de destino durante el viaje (migración 026; viajes empresariales: migración 029).
 *  - Conductor (viaje STARTED): botón "Terminar en otra ubicación" → busca la dirección → envía la solicitud.
 *  - Cliente (viaje particular): recibe la solicitud (realtime + push) y la acepta o rechaza. Al aceptar, el destino
 *    de la reserva cambia y se notifica al conductor y a los contactos de confianza aceptados.
 *  - Viaje empresarial (id_empresa): NO lo responde el pasajero; lo aprueba la empresa/admin desde la web (o un
 *    aprobador). El pasajero y el conductor solo reciben el aviso del resultado. La empresa también puede cambiar
 *    el destino directamente (origen = 'EMPRESA').
 * La tarifa NO se toca aquí: el cobro final se calcula al terminar el viaje con la lógica existente.
 * Los avisos usan CustomAlert (estilo T+ de toda la app), no el Alert nativo.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, TouchableOpacity, View } from 'react-native';
import { GooglePlacesAutocomplete } from 'react-native-google-places-autocomplete';
import supabase from '@/config/SupabaseConfig';
import { API_KEY } from '@/config/AppConfig';
import CustomAlert, { AlertButton, AlertType } from '@/components/CustomAlert';
import {
  CambioDestino,
  responderCambioDestino,
  solicitarCambioDestino,
} from '@/common/services/tripSafetyService';

type Props = { booking: any; user: any };

type Dialog = {
  type: AlertType;
  title: string;
  message: string;
  buttons?: AlertButton[];
  dismissable?: boolean;
};

// Ventana en que un cambio ya respondido sigue mostrándose al abrir la app (viaje empresarial).
const RECENT_RESPONSE_MS = 10 * 60 * 1000;

const COLS =
  'id,id_reserva,id_conductor,id_cliente,destino_direccion,destino_lat,destino_lng,estado,id_empresa,origen,aprobado_por';

// Paleta T+ (la misma de CustomAlert).
const BG = '#051A26';
const CARD = 'rgba(8,38,56,0.97)';
const CYAN = '#00E5FF';
const ON_CYAN = '#051A26';

const DestinationChangeManager = ({ booking, user }: Props) => {
  const isDriver = user?.usertype === 'driver';
  const bookingId: string | undefined = booking?.id;
  const started = booking?.status === 'STARTED';

  const [dialog, setDialog] = useState<Dialog | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  // ── Conductor ──
  const [pickerOpen, setPickerOpen] = useState(false);
  const [place, setPlace] = useState<{ address: string; lat: number; lng: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [waitingCompany, setWaitingCompany] = useState(false);
  const myRequestRef = useRef<string | null>(null);

  // ── Cliente (viaje particular) ──
  const [incoming, setIncoming] = useState<CambioDestino | null>(null);
  // Id de la solicitud que se está respondiendo: ignora doble toque y eventos realtime duplicados.
  const answeringRef = useRef<string | null>(null);
  // `id:estado` ya mostrado al pasajero de un viaje empresarial (carga inicial vs realtime).
  const shownCorporateRef = useRef<string | null>(null);

  const handleRow = useCallback(
    (row: CambioDestino | undefined | null) => {
      if (!row) return;
      const corporate = !!row.id_empresa;
      if (isDriver) {
        // La empresa cambió el destino directamente (no fue solicitud de este conductor).
        if (row.origen === 'EMPRESA' && row.estado === 'ACEPTADO' && row.id !== myRequestRef.current) {
          setDialog({
            type: 'success',
            title: 'Destino actualizado',
            message: `Tu empresa cambió el destino. Puedes finalizar el servicio en: ${row.destino_direccion}.`,
          });
          return;
        }
        if (row.id !== myRequestRef.current || row.estado === 'PENDIENTE') return;
        setWaiting(false);
        setWaitingCompany(false);
        myRequestRef.current = null;
        if (row.estado === 'ACEPTADO') {
          setDialog({
            type: 'success',
            title: 'Destino actualizado',
            message: `${corporate ? 'Tu empresa aprobó' : 'El cliente aceptó'}. Puedes finalizar el servicio en: ${row.destino_direccion}.`,
          });
        } else if (row.estado === 'RECHAZADO') {
          setDialog({
            type: 'warning',
            title: 'Cambio rechazado',
            message: corporate
              ? 'La empresa no aprobó el cambio de destino.'
              : 'El cliente no aceptó el cambio de destino.',
          });
        }
        return;
      }

      // Pasajero.
      if (corporate) {
        // Viaje empresarial: no decide; solo se le informa (una vez por cada cambio de estado).
        const key = `${row.id}:${row.estado}`;
        if (shownCorporateRef.current === key) return;
        shownCorporateRef.current = key;
        if (row.estado === 'PENDIENTE') {
          setDialog({
            type: 'info',
            title: 'Cambio de destino solicitado',
            message: `Tu conductor propone terminar en: ${row.destino_direccion}. Tu empresa debe aprobarlo; te avisaremos.`,
          });
        } else if (row.estado === 'ACEPTADO') {
          setDialog({
            type: 'success',
            title: 'Destino actualizado',
            message: `Tu empresa aprobó el cambio. Nuevo destino: ${row.destino_direccion}.`,
          });
        } else if (row.estado === 'RECHAZADO') {
          setDialog({
            type: 'warning',
            title: 'Cambio no aprobado',
            message: 'Tu empresa no aprobó el cambio de destino. Tu viaje sigue hacia el destino original.',
          });
        }
        return;
      }
      if (row.estado === 'PENDIENTE') {
        // Ya se está respondiendo esta solicitud: no volver a mostrar el cuadro.
        if (answeringRef.current === row.id) return;
        setIncoming(row);
      } else {
        setIncoming((cur) => (cur && cur.id === row.id ? null : cur));
      }
    },
    [isDriver],
  );

  useEffect(() => {
    if (!bookingId || !started) return;
    let cancelled = false;
    shownCorporateRef.current = null;
    answeringRef.current = null;
    (async () => {
      // Recupera una solicitud pendiente si la app se abrió después del push.
      const { data } = await supabase
        .from('reserva_cambio_destino' as any)
        .select(COLS)
        .eq('id_reserva', bookingId)
        .eq('estado', 'PENDIENTE')
        .limit(1);
      const row = (data as any)?.[0] as CambioDestino | undefined;
      if (cancelled || !row) return;
      if (isDriver) {
        myRequestRef.current = row.id;
        setWaiting(true);
        setWaitingCompany(!!row.id_empresa);
      } else if (!row.id_empresa) {
        setIncoming(row);
      }
    })();
    // Pasajero de viaje empresarial: recupera el último aviso aunque abra la app después del push.
    if (!isDriver) {
      (async () => {
        let rows: CambioDestino[] | null = null;
        const withTime = await supabase
          .from('reserva_cambio_destino' as any)
          .select(`${COLS},creado_en,respondido_en`)
          .eq('id_reserva', bookingId)
          .not('id_empresa', 'is', null)
          .order('creado_en', { ascending: false })
          .limit(1);
        if (!withTime.error) {
          rows = (withTime.data as any) ?? [];
        } else {
          // Sin columna de fecha: solo se recupera una solicitud pendiente.
          const plain = await supabase
            .from('reserva_cambio_destino' as any)
            .select(COLS)
            .eq('id_reserva', bookingId)
            .not('id_empresa', 'is', null)
            .eq('estado', 'PENDIENTE')
            .limit(1);
          rows = (plain.data as any) ?? [];
        }
        const last: any = rows?.[0];
        if (cancelled || !last) return;
        const recent =
          last.estado === 'PENDIENTE' ||
          (() => {
            // Respondida hace poco: se mide desde respondido_en (creado_en solo si falta, p. ej. cambio directo).
            const t = last.respondido_en ?? last.creado_en;
            return !!t && Date.now() - new Date(t).getTime() <= RECENT_RESPONSE_MS;
          })();
        if (recent) handleRow(last as CambioDestino);
      })();
    }
    const channel = supabase
      .channel(`destino-change-${bookingId}-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reserva_cambio_destino', filter: `id_reserva=eq.${bookingId}` },
        (payload: any) => handleRow(payload.new as CambioDestino),
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [bookingId, started, isDriver, handleRow]);

  if (!bookingId || !started) return null;

  const sendRequest = async () => {
    if (!place) return;
    setSending(true);
    try {
      const r = await solicitarCambioDestino(bookingId, place);
      myRequestRef.current = r.id;
      setWaiting(true);
      setWaitingCompany(!!r.id_empresa);
      setPickerOpen(false);
      setPlace(null);
    } catch (e: any) {
      setDialog({ type: 'error', title: 'No se pudo enviar', message: e?.message || 'Inténtalo de nuevo.' });
    } finally {
      setSending(false);
    }
  };

  const answer = async (row: CambioDestino, acepta: boolean) => {
    if (answeringRef.current === row.id) return;
    answeringRef.current = row.id;
    try {
      await responderCambioDestino(row.id, acepta);
    } catch (e: any) {
      // La solicitud sigue pendiente: se libera el guard y se vuelve a mostrar para reintentar.
      answeringRef.current = null;
      setIncoming(row);
      setDialog({ type: 'error', title: 'No se pudo responder', message: e?.message || 'Inténtalo de nuevo.' });
    }
  };

  // Decisión del pasajero (viaje particular): mismo cuadro T+, sin cierre al tocar fuera.
  const decision: Dialog | null = incoming
    ? {
        type: 'confirm',
        title: 'Cambio de destino',
        message: `Tu conductor propone terminar el servicio en:\n${incoming.destino_direccion}\n\nEl valor final se calculará según el recorrido real. Si aceptas, avisaremos a tu contacto de confianza.`,
        dismissable: false,
        buttons: [
          { text: 'Rechazar', style: 'cancel', onPress: () => answer(incoming, false) },
          { text: 'Aceptar', onPress: () => answer(incoming, true) },
        ],
      }
    : null;
  const current = dialog ?? decision;

  const alertNode = (
    <CustomAlert
      visible={!!current}
      type={current?.type ?? 'info'}
      title={current?.title ?? ''}
      message={current?.message ?? ''}
      buttons={current?.buttons}
      dismissable={current?.dismissable}
      onDismiss={() => {
        if (dialog) closeDialog();
        else setIncoming(null); // la decisión ya se envió (o falló y se restituye en answer)
      }}
    />
  );

  if (isDriver) {
    return (
      <View style={{ marginBottom: 10 }}>
        <TouchableOpacity
          disabled={waiting}
          onPress={() => setPickerOpen(true)}
          style={{
            backgroundColor: waiting ? '#4B5563' : CYAN,
            paddingVertical: 12,
            borderRadius: 14,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: ON_CYAN, fontWeight: '800' }}>
            {waiting
              ? waitingCompany
                ? 'ESPERANDO APROBACIÓN DE LA EMPRESA…'
                : 'ESPERANDO RESPUESTA DEL CLIENTE…'
              : 'TERMINAR EN OTRA UBICACIÓN'}
          </Text>
        </TouchableOpacity>

        <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
          <View style={{ flex: 1, backgroundColor: BG, padding: 20, paddingTop: 50 }}>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 6 }}>
              Nueva ubicación de finalización
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.65)', marginBottom: 14 }}>
              Escribe la dirección y selecciónala. El cliente (o la empresa, si el viaje es empresarial) deberá aprobar
              el cambio.
            </Text>
            <GooglePlacesAutocomplete
              placeholder="Buscar dirección..."
              minLength={3}
              debounce={400}
              fetchDetails
              enablePoweredByContainer={false}
              keyboardShouldPersistTaps="handled"
              onPress={(data, details) => {
                const loc = details?.geometry?.location;
                if (!loc) return;
                setPlace({ address: data.description, lat: loc.lat, lng: loc.lng });
              }}
              query={{ key: API_KEY, language: 'es', components: 'country:co' }}
              textInputProps={{ placeholderTextColor: 'rgba(255,255,255,0.4)' }}
              styles={{
                textInput: { height: 48, backgroundColor: 'rgba(255,255,255,0.08)', color: '#fff', borderRadius: 14, paddingHorizontal: 14 },
                listView: { backgroundColor: CARD },
                row: { backgroundColor: CARD },
                description: { color: '#fff' },
                separator: { backgroundColor: 'rgba(255,255,255,0.1)' },
              }}
            />
            {place && <Text style={{ color: CYAN, marginTop: 14 }}>Seleccionada: {place.address}</Text>}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 'auto' }}>
              <TouchableOpacity
                onPress={() => { setPickerOpen(false); setPlace(null); }}
                style={{ flex: 1, padding: 14, borderRadius: 14, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={!place || sending}
                onPress={sendRequest}
                style={{ flex: 1, padding: 14, borderRadius: 14, alignItems: 'center', backgroundColor: place ? CYAN : '#4B5563' }}
              >
                {sending ? <ActivityIndicator color={ON_CYAN} /> : (
                  <Text style={{ color: ON_CYAN, fontWeight: '800' }}>Enviar solicitud</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
        {alertNode}
      </View>
    );
  }

  // Pasajero
  return alertNode;
};

export default DestinationChangeManager;
