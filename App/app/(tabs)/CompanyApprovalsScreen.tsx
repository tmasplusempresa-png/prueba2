/**
 * Solicitudes empresariales pendientes de aprobación (usuarios aprobadores).
 * Muestra mapa con trazo, solicitante, tipo (inmediato/programado), km y tiempo.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Image,
} from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CorporateTripRequest,
  decideCorporateRequest,
  fetchCorporateRequestsToApprove,
} from '@/common/services/companiesService';
import CustomAlert from '@/components/CustomAlert';
import { getMapboxAccessToken } from '@/config/AppConfig';

const BG = require('../../assets/images/bg.png');
const MAPBOX_TOKEN = getMapboxAccessToken();

function formatWhen(item: CorporateTripRequest): string {
  if (item.bookingType === 'scheduled' && item.requestedAt) {
    const d = new Date(item.requestedAt);
    if (!Number.isNaN(+d)) {
      return d.toLocaleString('es-CO', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  return 'Inmediato';
}

function formatDuration(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '—';
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

function formatKm(km: number | null): string {
  if (km == null || !Number.isFinite(km)) return '—';
  return `${km.toFixed(km >= 10 ? 0 : 1)} km`;
}

type RouteCache = Record<string, { latitude: number; longitude: number }[]>;

async function fetchRouteCoords(item: CorporateTripRequest): Promise<{ latitude: number; longitude: number }[]> {
  const fallback = [
    { latitude: item.pickupLat, longitude: item.pickupLng },
    { latitude: item.dropLat, longitude: item.dropLng },
  ];
  if (!MAPBOX_TOKEN) return fallback;
  try {
    const coords = `${item.pickupLng},${item.pickupLat};${item.dropLng},${item.dropLat}`;
    const url =
      `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}` +
      `?geometries=geojson&overview=full&access_token=${MAPBOX_TOKEN}`;
    const resp = await fetch(url);
    if (!resp.ok) return fallback;
    const data = await resp.json();
    const geometry = data?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(geometry) || geometry.length < 2) return fallback;
    return geometry.map((c: number[]) => ({ latitude: c[1], longitude: c[0] }));
  } catch {
    return fallback;
  }
}

function RequestCard({
  item,
  busy,
  routeCoords,
  onApprove,
  onReject,
}: {
  item: CorporateTripRequest;
  busy: boolean;
  routeCoords: { latitude: number; longitude: number }[];
  onApprove: () => void;
  onReject: () => void;
}) {
  const mapRef = useRef<MapView>(null);
  const origin = { latitude: item.pickupLat, longitude: item.pickupLng };
  const dest = { latitude: item.dropLat, longitude: item.dropLng };
  const line = routeCoords.length >= 2 ? routeCoords : [origin, dest];
  const isScheduled = item.bookingType === 'scheduled';
  const carType = item.payload?.car_type ? String(item.payload.car_type) : null;

  useEffect(() => {
    const t = setTimeout(() => {
      mapRef.current?.fitToCoordinates(line, {
        edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
        animated: false,
      });
    }, 120);
    return () => clearTimeout(t);
  }, [item.id, line.length]);

  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.company}>{item.companyName || 'Empresa'}</Text>
          <Text style={styles.requester} numberOfLines={1}>
            Solicita · {item.collaboratorName || 'Colaborador'}
          </Text>
        </View>
        <View style={[styles.typePill, isScheduled ? styles.typeScheduled : styles.typeImmediate]}>
          <Ionicons
            name={isScheduled ? 'calendar-outline' : 'flash-outline'}
            size={12}
            color={isScheduled ? '#FFE082' : '#00E5FF'}
          />
          <Text style={[styles.typePillTxt, isScheduled ? styles.typeScheduledTxt : styles.typeImmediateTxt]}>
            {isScheduled ? 'Programado' : 'Inmediato'}
          </Text>
        </View>
      </View>

      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFillObject}
          provider={PROVIDER_GOOGLE}
          pointerEvents="none"
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsCompass={false}
          showsUserLocation={false}
          initialRegion={{
            latitude: (origin.latitude + dest.latitude) / 2,
            longitude: (origin.longitude + dest.longitude) / 2,
            latitudeDelta: Math.max(0.04, Math.abs(origin.latitude - dest.latitude) * 2.2),
            longitudeDelta: Math.max(0.04, Math.abs(origin.longitude - dest.longitude) * 2.2),
          }}
        >
          <Marker coordinate={origin} pinColor="#00E5FF" />
          <Marker coordinate={dest} pinColor="#FF6B9D" />
          <Polyline coordinates={line} strokeColor="#00E5FF" strokeWidth={4} />
        </MapView>
      </View>

      <View style={styles.routeBlock}>
        <View style={styles.routeRow}>
          <View style={[styles.dot, { backgroundColor: '#00E5FF' }]} />
          <Text style={styles.routeAddr} numberOfLines={2}>{item.pickupAddress}</Text>
        </View>
        <View style={styles.routeConnector} />
        <View style={styles.routeRow}>
          <View style={[styles.dot, { backgroundColor: '#FF6B9D' }]} />
          <Text style={styles.routeAddr} numberOfLines={2}>{item.dropAddress}</Text>
        </View>
      </View>

      <View style={styles.metaGrid}>
        <View style={styles.metaCell}>
          <Ionicons name="time-outline" size={14} color="rgba(232,247,255,0.7)" />
          <Text style={styles.metaLabel}>Cuándo</Text>
          <Text style={styles.metaValue} numberOfLines={2}>{formatWhen(item)}</Text>
        </View>
        <View style={styles.metaCell}>
          <Ionicons name="navigate-outline" size={14} color="rgba(232,247,255,0.7)" />
          <Text style={styles.metaLabel}>Distancia</Text>
          <Text style={styles.metaValue}>{formatKm(item.distanceKm)}</Text>
        </View>
        <View style={styles.metaCell}>
          <Ionicons name="hourglass-outline" size={14} color="rgba(232,247,255,0.7)" />
          <Text style={styles.metaLabel}>Duración</Text>
          <Text style={styles.metaValue}>{formatDuration(item.durationSec)}</Text>
        </View>
        {carType ? (
          <View style={styles.metaCell}>
            <Ionicons name="car-outline" size={14} color="rgba(232,247,255,0.7)" />
            <Text style={styles.metaLabel}>Categoría</Text>
            <Text style={styles.metaValue}>{carType}</Text>
          </View>
        ) : null}
      </View>

      {item.costCenter ? (
        <Text style={styles.costCenter}>Centro de costos · {item.costCenter}</Text>
      ) : null}

      <View style={styles.actions}>
        <TouchableOpacity style={[styles.btn, styles.reject]} disabled={busy} onPress={onReject}>
          <Text style={styles.rejectTxt}>{busy ? '...' : 'Rechazar'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.approve]} disabled={busy} onPress={onApprove}>
          <Text style={styles.approveTxt}>{busy ? '...' : 'Aprobar'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function CompanyApprovalsScreen() {
  const insets = useSafeAreaInsets();
  const nav = useNavigation<any>();
  const [rows, setRows] = useState<CorporateTripRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [routes, setRoutes] = useState<RouteCache>({});
  const [alert, setAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type?: 'success' | 'error' | 'info';
  }>({ visible: false, title: '', message: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchCorporateRequestsToApprove();
      setRows(list);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const missing = rows.filter((r) => !routes[r.id]);
      if (!missing.length) return;
      const entries = await Promise.all(
        missing.map(async (r) => [r.id, await fetchRouteCoords(r)] as const),
      );
      if (cancelled) return;
      setRoutes((prev) => {
        const next = { ...prev };
        for (const [id, coords] of entries) next[id] = coords;
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [rows, routes]);

  async function decide(item: CorporateTripRequest, approve: boolean) {
    setBusyId(item.id);
    try {
      await decideCorporateRequest(item.id, approve);
      setRows((prev) => prev.filter((r) => r.id !== item.id));
      setAlert({
        visible: true,
        type: 'success',
        title: approve ? 'Solicitud aprobada' : 'Solicitud rechazada',
        message: approve
          ? `${item.collaboratorName || 'El colaborador'} podrá empezar a buscar conductor desde Inicio.`
          : 'La solicitud quedó rechazada.',
      });
    } catch (e: any) {
      setAlert({
        visible: true,
        type: 'error',
        title: 'No se pudo decidir',
        message: String(e?.message || 'Intenta de nuevo'),
      });
    } finally {
      setBusyId(null);
    }
  }

  const pendingLabel = useMemo(
    () => (rows.length === 1 ? '1 pendiente' : `${rows.length} pendientes`),
    [rows.length],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <Image source={BG} style={StyleSheet.absoluteFillObject} resizeMode="cover" />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => nav.goBack()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color="#E8F7FF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Aprobar servicios</Text>
          <Text style={styles.sub}>
            {loading ? 'Cargando…' : rows.length ? pendingLabel : 'Sin solicitudes pendientes'}
          </Text>
        </View>
        {rows.length > 0 ? (
          <View style={styles.headerBadge}>
            <Text style={styles.headerBadgeTxt}>{rows.length}</Text>
          </View>
        ) : null}
      </View>

      {loading ? (
        <ActivityIndicator color="#00E5FF" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 14 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#00E5FF" />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="checkmark-done-circle-outline" size={42} color="#00E5FF" />
              <Text style={styles.emptyTitle}>Nada pendiente</Text>
              <Text style={styles.emptySub}>
                Cuando un colaborador a tu cargo pida un viaje, verás aquí el mapa, la ruta y los detalles para aprobarlo.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <RequestCard
              item={item}
              busy={busyId === item.id}
              routeCoords={routes[item.id] || []}
              onApprove={() => decide(item, true)}
              onReject={() => decide(item, false)}
            />
          )}
        />
      )}

      <CustomAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type || 'info'}
        onDismiss={() => setAlert((a) => ({ ...a, visible: false }))}
        buttons={[{ text: 'OK', onPress: () => setAlert((a) => ({ ...a, visible: false })) }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#051A26' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 8 },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#F4FBFF', fontSize: 20, fontWeight: '700' },
  sub: { color: 'rgba(232,247,255,0.65)', fontSize: 12, marginTop: 2 },
  headerBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FF3B5C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  headerBadgeTxt: { color: '#fff', fontWeight: '800', fontSize: 13 },
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 24, gap: 8 },
  emptyTitle: { color: '#E8F7FF', fontSize: 17, fontWeight: '700' },
  emptySub: { color: 'rgba(232,247,255,0.6)', textAlign: 'center', fontSize: 13, lineHeight: 18 },
  card: {
    backgroundColor: 'rgba(14,42,56,0.92)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    padding: 12,
    gap: 10,
    overflow: 'hidden',
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  company: {
    color: '#00E5FF',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  requester: { color: '#F4FBFF', fontSize: 15, fontWeight: '700', marginTop: 2 },
  typePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  typeImmediate: { backgroundColor: 'rgba(0,229,255,0.12)', borderColor: 'rgba(0,229,255,0.35)' },
  typeScheduled: { backgroundColor: 'rgba(255,224,130,0.12)', borderColor: 'rgba(255,224,130,0.35)' },
  typePillTxt: { fontSize: 11, fontWeight: '700' },
  typeImmediateTxt: { color: '#00E5FF' },
  typeScheduledTxt: { color: '#FFE082' },
  mapWrap: {
    height: 168,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: '#0A2230',
  },
  routeBlock: { gap: 4, paddingHorizontal: 2 },
  routeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  routeConnector: {
    width: 2,
    height: 10,
    marginLeft: 3,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  routeAddr: { flex: 1, color: 'rgba(244,251,255,0.9)', fontSize: 13, lineHeight: 18 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metaCell: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderRadius: 12,
    padding: 10,
    gap: 2,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  metaLabel: { color: 'rgba(232,247,255,0.5)', fontSize: 10, fontWeight: '600', marginTop: 2 },
  metaValue: { color: '#F4FBFF', fontSize: 13, fontWeight: '700' },
  costCenter: { color: 'rgba(232,247,255,0.55)', fontSize: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  reject: { borderWidth: 1, borderColor: 'rgba(244,143,177,0.55)' },
  approve: { backgroundColor: '#00E5FF' },
  rejectTxt: { color: '#F8BBD0', fontWeight: '700' },
  approveTxt: { color: '#051A26', fontWeight: '800' },
});
