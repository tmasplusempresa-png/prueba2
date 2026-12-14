/**
 * Cambio de destino durante el viaje (migración 026).
 *  - Conductor (viaje STARTED): botón "Terminar en otra ubicación" → busca la dirección → envía la solicitud.
 *  - Cliente: recibe la solicitud (realtime + push) y la acepta o rechaza. Al aceptar, el destino de la
 *    reserva cambia y se notifica al conductor y a los contactos de confianza aceptados.
 * La tarifa NO se toca aquí: el cobro final se calcula al terminar el viaje con la lógica existente.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Text, TouchableOpacity, View } from 'react-native';
import { GooglePlacesAutocomplete } from 'react-native-google-places-autocomplete';
import supabase from '@/config/SupabaseConfig';
import { API_KEY } from '@/config/AppConfig';
import {
  CambioDestino,
  responderCambioDestino,
  solicitarCambioDestino,
} from '@/common/services/tripSafetyService';

type Props = { booking: any; user: any };

const COLS = 'id,id_reserva,id_conductor,id_cliente,destino_direccion,destino_lat,destino_lng,estado';

const DestinationChangeManager = ({ booking, user }: Props) => {
  const isDriver = user?.usertype === 'driver';
  const bookingId: string | undefined = booking?.id;
  const started = booking?.status === 'STARTED';

  // ── Conductor ──
  const [pickerOpen, setPickerOpen] = useState(false);
  const [place, setPlace] = useState<{ address: string; lat: number; lng: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const myRequestRef = useRef<string | null>(null);

  // ── Cliente ──
  const [incoming, setIncoming] = useState<CambioDestino | null>(null);
  const [answering, setAnswering] = useState(false);

  const handleRow = useCallback(
    (row: CambioDestino | undefined | null) => {
      if (!row) return;
      if (isDriver) {
        if (row.id !== myRequestRef.current || row.estado === 'PENDIENTE') return;
        setWaiting(false);
        myRequestRef.current = null;
        if (row.estado === 'ACEPTADO') {
          Alert.alert(
            'Destino actualizado',
            `El cliente aceptó. Puedes finalizar el servicio en: ${row.destino_direccion}.`,
          );
        } else if (row.estado === 'RECHAZADO') {
          Alert.alert('Cambio rechazado', 'El cliente no aceptó el cambio de destino.');
        }
      } else if (row.estado === 'PENDIENTE') {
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
      } else {
        setIncoming(row);
      }
    })();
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
      setPickerOpen(false);
      setPlace(null);
    } catch (e: any) {
      Alert.alert('No se pudo enviar', e?.message || 'Inténtalo de nuevo.');
    } finally {
      setSending(false);
    }
  };

  const answer = async (acepta: boolean) => {
    if (!incoming) return;
    setAnswering(true);
    try {
      await responderCambioDestino(incoming.id, acepta);
      setIncoming(null);
    } catch (e: any) {
      Alert.alert('No se pudo responder', e?.message || 'Inténtalo de nuevo.');
    } finally {
      setAnswering(false);
    }
  };

  if (isDriver) {
    return (
      <View style={{ marginBottom: 10 }}>
        <TouchableOpacity
          disabled={waiting}
          onPress={() => setPickerOpen(true)}
          style={{
            backgroundColor: waiting ? '#6B7280' : '#00E5FF',
            paddingVertical: 12,
            borderRadius: 10,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: '#03141A', fontWeight: '700' }}>
            {waiting ? 'ESPERANDO RESPUESTA DEL CLIENTE…' : 'TERMINAR EN OTRA UBICACIÓN'}
          </Text>
        </TouchableOpacity>

        <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
          <View style={{ flex: 1, backgroundColor: '#030712', padding: 20, paddingTop: 50 }}>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 6 }}>
              Nueva ubicación de finalización
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.7)', marginBottom: 14 }}>
              Escribe la dirección y selecciónala. El cliente deberá aceptar el cambio.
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
                textInput: { height: 48, backgroundColor: 'rgba(255,255,255,0.08)', color: '#fff', borderRadius: 12, paddingHorizontal: 14 },
                listView: { backgroundColor: '#111827' },
                row: { backgroundColor: '#111827' },
                description: { color: '#fff' },
                separator: { backgroundColor: 'rgba(255,255,255,0.1)' },
              }}
            />
            {place && (
              <Text style={{ color: '#00E5FF', marginTop: 14 }}>Seleccionada: {place.address}</Text>
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 'auto' }}>
              <TouchableOpacity
                onPress={() => { setPickerOpen(false); setPlace(null); }}
                style={{ flex: 1, padding: 14, borderRadius: 10, alignItems: 'center', backgroundColor: '#374151' }}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={!place || sending}
                onPress={sendRequest}
                style={{ flex: 1, padding: 14, borderRadius: 10, alignItems: 'center', backgroundColor: place ? '#00E5FF' : '#6B7280' }}
              >
                {sending ? <ActivityIndicator color="#03141A" /> : (
                  <Text style={{ color: '#03141A', fontWeight: '700' }}>Enviar al cliente</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // Cliente
  return (
    <Modal visible={!!incoming} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 }}>
        <View style={{ backgroundColor: '#0B1220', borderRadius: 16, padding: 20 }}>
          <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 8 }}>
            Cambio de destino
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', marginBottom: 6 }}>
            Tu conductor propone terminar el servicio en:
          </Text>
          <Text style={{ color: '#00E5FF', fontWeight: '700', marginBottom: 12 }}>
            {incoming?.destino_direccion}
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, marginBottom: 16 }}>
            El valor final se calculará según el recorrido real. Si aceptas, avisaremos a tu contacto de confianza.
          </Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              disabled={answering}
              onPress={() => answer(false)}
              style={{ flex: 1, padding: 14, borderRadius: 10, alignItems: 'center', backgroundColor: '#374151' }}
            >
              <Text style={{ color: '#fff', fontWeight: '700' }}>Rechazar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={answering}
              onPress={() => answer(true)}
              style={{ flex: 1, padding: 14, borderRadius: 10, alignItems: 'center', backgroundColor: '#00E5FF' }}
            >
              {answering ? <ActivityIndicator color="#03141A" /> : (
                <Text style={{ color: '#03141A', fontWeight: '700' }}>Aceptar</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

export default DestinationChangeManager;
