import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
  Image,
  Animated,
  StyleSheet,
  Dimensions,
  ImageSourcePropType,
  Platform,
  Linking,
  InteractionManager,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useNavigation, useIsFocused } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Animatable from 'react-native-animatable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { RootState } from '@/common/store';
import { SUPABASE_URL, SUPABASE_ANON_KEY, getSupabaseAuthHeaders, supabase } from '@/config/SupabaseConfig';
import BookingRealtimeService from '@/common/services/BookingRealtimeService';
import { useCustomerNavBottomPad } from '@/components/CustomerBottomNav';
import { useMyCompanies } from '@/hooks/useMyCompanies';
import {
  cancelCorporateRequest,
  CorporateTripRequest,
  encodeCostCenterHeader,
  CORPORATE_COMPANY_HEADER,
  CORPORATE_COST_CENTER_HEADER,
  fetchMyCorporateRequests,
  markCorporateRequestLaunched,
} from '@/common/services/companiesService';

const { width: SW, height: SH } = Dimensions.get('window');
const H_PAD = 20;
const BG_IMAGE = require('../../assets/images/bg.png');
const CARD_TEXTURE = require('../../assets/images/card_texture.png');
/** Fondo compartido: Buscar destino, servicios, accesos T+plus y chips Casa/Trabajo. */
const GLASS_BG = 'rgba(14,42,56,0.76)';
const GLASS_BORDER = 'rgba(255,255,255,0.14)';
// Mismas imágenes de categoría que muestra "Asigna tu ruta" / Detalles de reserva.
const SERVICE_IMAGES = {
  ConfortPlus: require('@/assets/images/TREAS-E.png'),
  XPlus: require('@/assets/images/TREAS-X.png'),
  VanPlus: require('@/assets/images/TREAS-Van.png'),
  TaxiPlus: require('@/assets/images/TREAS-T.png'),
};

type QuickPlaceKey = 'Casa' | 'Trabajo';
type QuickPlace = { latitude: number; longitude: number; title: string };

const QUICK_PLACES: { key: QuickPlaceKey; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'Casa', icon: 'home' },
  { key: 'Trabajo', icon: 'briefcase' },
];

const PARTICLES = Array.from({ length: 8 }, (_, i) => ({
  id: i,
  x: Math.random() * SW,
  y: Math.random() * SH * 0.85,
  size: 2 + Math.random() * 3,
  duration: (5 + Math.random() * 7) * 1000,
  delay: Math.random() * 4000,
  drift: -(30 + Math.random() * 70),
}));

const Particle = React.memo(({ p, active }: { p: typeof PARTICLES[0]; active: boolean }) => {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      anim.stopAnimation();
      anim.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(p.delay),
        Animated.timing(anim, { toValue: 1, duration: p.duration, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, anim, p.delay, p.duration]);

  const opacity = anim.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 0.7, 0.35, 0] });
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, p.drift] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: p.x, top: p.y,
        width: p.size, height: p.size, borderRadius: p.size / 2,
        backgroundColor: '#00E5FF',
        opacity, transform: [{ translateY }],
      }}
    />
  );
});

const Scalable = ({
  onPress, style, scaleTo = 0.95, liftBy = 0, children,
}: { onPress: () => void; style?: any; scaleTo?: number; liftBy?: number; children: React.ReactNode }) => {
  const sc = useRef(new Animated.Value(1)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const hi = () => {
    Animated.spring(sc, { toValue: scaleTo, useNativeDriver: true, speed: 50, bounciness: 0 }).start();
    if (liftBy) Animated.spring(ty, { toValue: liftBy, useNativeDriver: true, speed: 50, bounciness: 0 }).start();
  };
  const ho = () => {
    Animated.spring(sc, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
    if (liftBy) Animated.spring(ty, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
  };
  return (
    <TouchableOpacity onPress={onPress} onPressIn={hi} onPressOut={ho} activeOpacity={1}>
      <Animated.View style={[style, { transform: [{ scale: sc }, { translateY: ty }] }]}>{children}</Animated.View>
    </TouchableOpacity>
  );
};

const ActionBtn = ({
  image,
  logoUri,
  icon = 'business-outline',
  label,
  sub,
  onPress,
  wide = false,
  badge,
  highlight = false,
}: {
  image?: ImageSourcePropType;
  logoUri?: string | null;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  sub: string;
  onPress: () => void;
  wide?: boolean;
  badge?: number;
  highlight?: boolean;
}) => {
  const anim = useRef(new Animated.Value(0)).current;
  const onIn = () => Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 50, bounciness: 0 }).start();
  const onOut = () => Animated.spring(anim, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 10 }).start();
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] });
  const lift = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -2] });
  const showBadge = typeof badge === 'number' && badge > 0;
  const cta = (
    <View style={s.serviceCta}>
      <Ionicons name="chevron-forward" size={16} color="#051A26" />
    </View>
  );
  const texts = (
    <>
      <Text style={s.serviceTitle} numberOfLines={1}>{label}</Text>
      <Text style={s.serviceSub} numberOfLines={1}>{sub}</Text>
    </>
  );
  const logoInner = (
    <View style={[s.serviceLogoWrap, highlight && showBadge && s.serviceLogoAlert]}>
      {logoUri ? (
        <Image source={{ uri: logoUri }} style={s.serviceLogo} resizeMode="cover" />
      ) : (
        <Ionicons name={icon} size={24} color="#00E5FF" />
      )}
    </View>
  );
  return (
    <TouchableOpacity
      style={[s.serviceCardWrap, wide && s.serviceCardWrapWide]}
      onPress={onPress}
      onPressIn={onIn}
      onPressOut={onOut}
      activeOpacity={1}
    >
      <Animated.View
        style={[
          s.serviceCard,
          highlight && showBadge && s.serviceCardAlert,
          { transform: [{ scale }, { translateY: lift }] },
        ]}
      >
        {wide ? (
          <>
            {/* Contenedor sin overflow: el badge queda encima de la forma, no recortado */}
            <View style={[s.serviceLogoOuter, s.serviceMediaWide]}>
              {logoInner}
              {showBadge ? (
                <View style={s.actionBadge} pointerEvents="none">
                  <Text style={s.actionBadgeTxt}>{badge > 99 ? '99+' : badge}</Text>
                </View>
              ) : null}
            </View>
            <View style={s.serviceTextWrap}>{texts}</View>
          </>
        ) : (
          <View style={s.serviceTextWrap}>
            {image ? (
              <Image source={image} style={s.serviceImg} resizeMode="contain" />
            ) : (
              <View style={s.serviceLogoWrap}>
                <Ionicons name={icon} size={24} color="#00E5FF" />
              </View>
            )}
            <View style={s.serviceTexts}>{texts}</View>
          </View>
        )}
        {cta}
      </Animated.View>
    </TouchableOpacity>
  );
};

const BenefitItem = ({ icon, label, sub }: { icon: any; label: string; sub: string }) => {
  const ty = useRef(new Animated.Value(0)).current;
  const onIn = () => Animated.spring(ty, { toValue: -3, useNativeDriver: true, speed: 50, bounciness: 0 }).start();
  const onOut = () => Animated.spring(ty, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 8 }).start();
  return (
    <TouchableOpacity activeOpacity={1} onPressIn={onIn} onPressOut={onOut}>
      <Animated.View style={[s.benefitItem, { transform: [{ translateY: ty }] }]}>
        <View style={s.benefitIconWrap}>
          <Ionicons name={icon} size={24} color="#00E5FF" />
        </View>
        <Text style={s.benefitLabel}>{label}</Text>
        <Text style={s.benefitSub}>{sub}</Text>
      </Animated.View>
    </TouchableOpacity>
  );
};

const CustomerHomeScreen = () => {
  const user = useSelector((state: RootState) => state.auth.user) as any;
  const profile = useSelector((state: RootState) => state.auth.profile) as any;
  const nav = useNavigation<any>();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();

  const [dbFirstName, setDbFirstName] = useState<string | null>(null);
  const [dbLastName, setDbLastName] = useState<string | null>(null);
  const [hasUnread, setHasUnread] = useState(false);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const [quickPlaces, setQuickPlaces] = useState<Partial<Record<QuickPlaceKey, QuickPlace>>>({});
  const lastStatusRef = useRef<string | null>(null);
  const lastBookingIdRef = useRef<string | null>(null);

  const scrollY = useRef(new Animated.Value(0)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOp = useRef(new Animated.Value(0.5)).current;
  const bellAnim = useRef(new Animated.Value(0)).current;
  const navigateLockRef = useRef(false);
  const navBottomPad = useCustomerNavBottomPad();
  const { companies } = useMyCompanies();
  const isApproverAnywhere = companies.some((c) => c.isApprover);
  const [approvedRequests, setApprovedRequests] = useState<CorporateTripRequest[]>([]);
  const [myPendingRequests, setMyPendingRequests] = useState<CorporateTripRequest[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);
  const [pendingAccordionOpen, setPendingAccordionOpen] = useState(true);

  const greeting = useCallback(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 18 ? 'Buenas tardes' : 'Buenas noches';
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const uid = user?.auth_id || user?.id;
        if (!uid) return;
        const headers = await getSupabaseAuthHeaders();
        const url = `${SUPABASE_URL}/rest/v1/users?select=first_name,last_name&auth_id=eq.${encodeURIComponent(uid)}&limit=1`;
        const res = await fetch(url, { headers });
        if (!res.ok) return;
        const rows = await res.json();
        if (alive && rows?.[0]) {
          if (rows[0].first_name) setDbFirstName(rows[0].first_name);
          if (rows[0].last_name) setDbLastName(rows[0].last_name);
        }
      } catch {}
    })();
    return () => { alive = false; };
  }, [user?.id]);

  // ── Lugares guardados como Casa / Trabajo (se recargan al volver de "Lugares") ──
  useEffect(() => {
    if (!isFocused) return;
    let alive = true;
    (async () => {
      try {
        const authId = user?.id || user?.auth_id;
        if (!authId) return;
        const headers = await getSupabaseAuthHeaders();
        const userRes = await fetch(
          `${SUPABASE_URL}/rest/v1/users?or=(auth_id.eq.${encodeURIComponent(authId)},id.eq.${encodeURIComponent(authId)})&select=id&limit=1`,
          { headers },
        );
        if (!userRes.ok) return;
        const uid = (await userRes.json())?.[0]?.id;
        if (!uid) return;
        const favRes = await fetch(
          `${SUPABASE_URL}/rest/v1/favorite_places?user_id=eq.${encodeURIComponent(uid)}&type_address=in.(Casa,Trabajo)&select=description,latitude,longitude,type_address&order=created_at.desc`,
          { headers },
        );
        if (!favRes.ok) return;
        const rows: any[] = await favRes.json();
        const next: Partial<Record<QuickPlaceKey, QuickPlace>> = {};
        rows.forEach((r) => {
          const key = r.type_address as QuickPlaceKey;
          if (next[key] || r.latitude == null || r.longitude == null) return;
          next[key] = { latitude: Number(r.latitude), longitude: Number(r.longitude), title: r.description || key };
        });
        if (alive) setQuickPlaces(next);
      } catch {}
    })();
    return () => { alive = false; };
  }, [isFocused, user?.id, user?.auth_id]);

  // ── Voice greeting on first focus after login ──
  useEffect(() => {
    if (!isFocused || !dbFirstName) return;
    let cancelled = false;
    (async () => {
      try {
        const flagKey = `greeted_${user?.id || user?.auth_id || 'anon'}`;
        const alreadyGreeted = await AsyncStorage.getItem(flagKey);
        if (alreadyGreeted === '1' || cancelled) return;
        const hour = new Date().getHours();
        const salute = hour < 12 ? 'Buenos días' : hour < 18 ? 'Buenas tardes' : 'Buenas noches';
        const msg = `${salute}, ${dbFirstName}. Bienvenido a T más plus.`;
        try { Speech.stop(); } catch {}
        Speech.speak(msg, { language: 'es-CO', pitch: 1.0, rate: 0.98 });
        await AsyncStorage.setItem(flagKey, '1');
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [isFocused, dbFirstName, user?.id, user?.auth_id]);

  // ── Bell interactions (defined early so they can be referenced in effects below) ──
  const shakeBell = useCallback(() => {
    Animated.sequence([
      Animated.timing(bellAnim, { toValue: -15, duration: 80, useNativeDriver: true }),
      Animated.timing(bellAnim, { toValue: 12, duration: 80, useNativeDriver: true }),
      Animated.timing(bellAnim, { toValue: -10, duration: 80, useNativeDriver: true }),
      Animated.timing(bellAnim, { toValue: 8, duration: 80, useNativeDriver: true }),
      Animated.timing(bellAnim, { toValue: -4, duration: 80, useNativeDriver: true }),
      Animated.timing(bellAnim, { toValue: 0, duration: 80, useNativeDriver: true }),
    ]).start();
  }, [bellAnim]);

  const triggerNotificationAlert = useCallback((spokenMessage?: string) => {
    setHasUnread(true);
    shakeBell();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const msg = spokenMessage || 'Tienes una notificación nueva';
    try { Speech.stop(); } catch {}
    Speech.speak(msg, { language: 'es-CO', pitch: 1.0, rate: 1.0 });
  }, [shakeBell]);

  const onBellPress = useCallback(() => {
    setHasUnread(false);
    shakeBell();
    nav.navigate('Notifications');
  }, [shakeBell, nav]);

  // Misma animación de clic, cada 3.5s solo si hay punto verde / notificaciones
  useEffect(() => {
    const hasNotif = hasUnread || !!activeBookingId;
    if (!hasNotif) return;
    const id = setInterval(() => {
      shakeBell();
    }, 3500);
    return () => clearInterval(id);
  }, [hasUnread, activeBookingId, shakeBell]);

  // ── Fetch active booking to know if there are ongoing notifications ──
  const refreshActiveBooking = useCallback(async () => {
    try {
      const headers = await getSupabaseAuthHeaders();
      const candidates = [user?.id, user?.auth_id].filter(Boolean);
      let uid: string | null = null;
      for (const c of candidates) {
        const r = await fetch(`${SUPABASE_URL}/rest/v1/users?or=(id.eq.${c},auth_id.eq.${c})&select=id&limit=1`, { headers });
        if (r.ok) {
          const rows = await r.json();
          if (rows?.[0]?.id) { uid = rows[0].id; break; }
        }
      }
      if (!uid) return;
      const statuses = ['PENDING', 'ACCEPTED', 'ARRIVED', 'STARTED', 'IN_PROGRESS', 'TRIP_STARTED', 'NEW']
        .map(s => `"${s}"`).join(',');
      const url = `${SUPABASE_URL}/rest/v1/bookings?customer=eq.${uid}&status=in.(${statuses})&order=created_at.desc&limit=1&select=id,status`;
      const resp = await fetch(url, { headers });
      if (!resp.ok) return;
      const rows = await resp.json();
      const b = rows?.[0];
      if (b?.id) {
        if (lastBookingIdRef.current && lastBookingIdRef.current !== b.id) {
          triggerNotificationAlert('Nueva actualización en tu viaje');
        }
        lastBookingIdRef.current = b.id;
        lastStatusRef.current = b.status || null;
        setActiveBookingId(b.id);
      } else {
        lastBookingIdRef.current = null;
        setActiveBookingId(null);
      }
    } catch {}
  }, [user?.id, user?.auth_id, triggerNotificationAlert]);

  useEffect(() => {
    if (!isFocused) return;
    refreshActiveBooking();
  }, [isFocused, refreshActiveBooking]);

  // ── Subscribe to realtime updates for the active booking ──
  useEffect(() => {
    if (!activeBookingId) return;
    const STATUS_LABELS: Record<string, string> = {
      PENDING: 'Buscando conductor',
      ACCEPTED: 'Conductor en camino',
      ARRIVED: 'Tu conductor ha llegado',
      STARTED: 'Tu viaje ha comenzado',
      IN_PROGRESS: 'Viaje en progreso',
      TRIP_STARTED: 'Viaje en progreso',
      COMPLETE: 'Viaje finalizado',
      CANCELLED: 'Viaje cancelado',
    };
    const channel = BookingRealtimeService.subscribeToBookingUpdates(activeBookingId, (updated: any) => {
      const newStatus = updated?.status;
      if (newStatus && lastStatusRef.current && newStatus !== lastStatusRef.current) {
        const label = STATUS_LABELS[newStatus] || 'Estado del viaje actualizado';
        triggerNotificationAlert(label);
      }
      if (newStatus) lastStatusRef.current = newStatus;
    });
    return () => {
      try { BookingRealtimeService.unsubscribe(`booking-${activeBookingId}`); } catch {}
    };
  }, [activeBookingId, triggerNotificationAlert]);

  useEffect(() => {
    if (!isFocused) {
      pulseScale.stopAnimation();
      pulseOp.stopAnimation();
      pulseScale.setValue(1);
      pulseOp.setValue(0.5);
      return;
    }

    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(pulseScale, { toValue: 2.8, duration: 2500, useNativeDriver: true }),
          Animated.timing(pulseScale, { toValue: 1, duration: 0, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(pulseOp, { toValue: 0, duration: 2500, useNativeDriver: true }),
          Animated.timing(pulseOp, { toValue: 0.5, duration: 0, useNativeDriver: true }),
        ]),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isFocused, pulseOp, pulseScale]);

  useEffect(() => {
    if (!isFocused) return;

    let cancelled = false;
    const consumePendingTripNavigation = async () => {
      try {
        const pendingBookingId = await AsyncStorage.getItem('pending_customer_active_trip');
        if (!pendingBookingId || cancelled) return;

        await AsyncStorage.removeItem('pending_customer_active_trip');
        nav.navigate('CustomerActiveTrip', { bookingId: pendingBookingId });
      } catch {
        // ignore storage/navigation race errors
      }
    };

    consumePendingTripNavigation();
    return () => {
      cancelled = true;
    };
  }, [isFocused, nav]);

  // Solicitudes propias (pendientes / aprobadas) + contador para aprobadores.
  // Se refresca al enfocar, por realtime y con polling corto para que "Empezar"
  // aparezca apenas el aprobador autorice, sin salir de Inicio.
  const reloadCorporateRequests = useCallback(async () => {
    if (companies.length === 0) {
      setApprovedRequests([]);
      setMyPendingRequests([]);
      setPendingCount(0);
      return;
    }
    try {
      const [approved, minePending] = await Promise.all([
        fetchMyCorporateRequests('aprobada'),
        fetchMyCorporateRequests('pendiente_aprobacion'),
      ]);
      setApprovedRequests(approved);
      setMyPendingRequests(minePending);
      if (isApproverAnywhere) {
        const { fetchCorporateRequestsToApprove } = await import('@/common/services/companiesService');
        const pending = await fetchCorporateRequestsToApprove();
        setPendingCount(pending.length);
      } else {
        setPendingCount(0);
      }
    } catch {
      // Mantener último estado visible si falla un poll.
    }
  }, [companies.length, isApproverAnywhere]);

  useEffect(() => {
    if (!isFocused || companies.length === 0) {
      setApprovedRequests([]);
      setMyPendingRequests([]);
      setPendingCount(0);
      return;
    }

    let cancelled = false;
    const run = () => {
      if (!cancelled) void reloadCorporateRequests();
    };
    run();

    const poll = setInterval(run, 3500);

    const channel = supabase
      .channel(`empresa-solicitud-home-${Date.now()}`)
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'empresa_solicitud_viaje' },
        () => run(),
      )
      .subscribe();

    return () => {
      cancelled = true;
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [isFocused, companies.length, reloadCorporateRequests]);

  const launchApprovedRequest = useCallback(async (req: CorporateTripRequest) => {
    setReqBusyId(req.id);
    try {
      const headers = await getSupabaseAuthHeaders(true);
      const payload = req.payload || {};
      const customerId = String(user?.id || profile?.id || '').trim() || undefined;
      const customerName =
        [user?.first_name || profile?.first_name, user?.last_name || profile?.last_name]
          .filter(Boolean)
          .join(' ')
          .trim() || (payload.customer_name ? String(payload.customer_name) : null);
      const body = {
        booking_type: req.bookingType === 'scheduled' ? 'scheduled' : 'immediate',
        status: 'PENDING',
        reference: `EMP${Date.now().toString(36).toUpperCase()}`,
        booking_date: req.requestedAt || new Date().toISOString(),
        ...(customerId ? { customer: customerId, customer_id: customerId } : {}),
        customer_name: customerName,
        customer_email: user?.email || profile?.email || null,
        customer_contact: user?.mobile || profile?.mobile || null,
        pickup_address: req.pickupAddress,
        pickup_lat: req.pickupLat,
        pickup_lng: req.pickupLng,
        drop_address: req.dropAddress,
        drop_lat: req.dropLat,
        drop_lng: req.dropLng,
        distance: req.distanceKm ?? 0,
        duration: req.durationSec ?? 0,
        car_type: String(payload.car_type || 'ConfortPlus'),
        ...(req.categoryId ? { car_type_id: req.categoryId } : {}),
        estimate: req.estimate ?? 0,
        price: req.estimate ?? 0,
        trip_cost: req.costEstimate ?? 0,
        driver_share: req.costEstimate ?? 0,
        payment_mode: 'empresarial',
        prepaid: false,
        observations: req.observations,
        waypoints: [{ trip_type: String(payload.trip_type || 'Ida') }],
      };
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/bookings`, {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: 'return=representation',
          [CORPORATE_COMPANY_HEADER]: req.companyId,
          ...(req.costCenter
            ? { [CORPORATE_COST_CENTER_HEADER]: encodeCostCenterHeader(req.costCenter) }
            : {}),
        },
        body: JSON.stringify(body),
      });
      if (!resp.ok) throw new Error(await resp.text());
      const createdList = await resp.json();
      const created = Array.isArray(createdList) ? createdList[0] : createdList;
      const bookingId = created?.id;
      if (!bookingId) throw new Error('La reserva se creó sin id');

      // Marcar lanzada no debe bloquear la navegación a Mi viaje activo.
      try {
        await markCorporateRequestLaunched(req.id, bookingId);
      } catch (markErr) {
        console.warn('[CustomerHome] markCorporateRequestLaunched', markErr);
      }
      setApprovedRequests((prev) => prev.filter((r) => r.id !== req.id));
      InteractionManager.runAfterInteractions(() => {
        nav.navigate('CustomerActiveTrip', { bookingId, booking: created });
      });
    } catch (e) {
      console.warn('[CustomerHome] launchApprovedRequest', e);
    } finally {
      setReqBusyId(null);
    }
  }, [nav, user, profile]);

  const cancelApprovedRequest = useCallback(async (req: CorporateTripRequest) => {
    setReqBusyId(req.id);
    try {
      await cancelCorporateRequest(req.id);
      setApprovedRequests((prev) => prev.filter((r) => r.id !== req.id));
      setMyPendingRequests((prev) => prev.filter((r) => r.id !== req.id));
    } catch (e) {
      console.warn('[CustomerHome] cancelApprovedRequest', e);
    } finally {
      setReqBusyId(null);
    }
  }, []);

  const openCreateReservation = useCallback((corporate: boolean, carType?: string, destination?: QuickPlace) => {
    if (navigateLockRef.current) return;
    navigateLockRef.current = true;

    InteractionManager.runAfterInteractions(() => {
      nav.navigate('CreateReservation', {
        corporate,
        ...(carType ? { carType } : null),
        ...(destination ? { destination } : null),
      });
      setTimeout(() => {
        navigateLockRef.current = false;
      }, 650);
    });
  }, [nav]);
  const navigateToCreateReservation = useCallback(() => openCreateReservation(false), [openCreateReservation]);
  const navigateToCorporateReservation = useCallback(() => openCreateReservation(true), [openCreateReservation]);
  const onQuickPlacePress = useCallback((key: QuickPlaceKey) => {
    const place = quickPlaces[key];
    if (place) openCreateReservation(false, undefined, place);
    else nav.navigate('Lugares', { missingType: key, nonce: Date.now() });
  }, [quickPlaces, openCreateReservation, nav]);

  const firstName = dbFirstName || profile?.first_name || profile?.firstName || user?.first_name || user?.firstName || user?.user_metadata?.first_name || user?.user_metadata?.firstName || '';
  const lastName = dbLastName || profile?.last_name || profile?.lastName || user?.last_name || user?.lastName || user?.user_metadata?.last_name || user?.user_metadata?.lastName || '';
  const initials = `${firstName.trim()[0] || ''}${lastName.trim()[0] || ''}`.toUpperCase() || 'U';
  const headerTopPad = Math.max(insets.top, Platform.OS === 'ios' ? 14 : 10) + 6;
  const scrollBottomPad = 60 + navBottomPad;
  const headerBgOp = scrollY.interpolate({ inputRange: [0, 40], outputRange: [0, 1], extrapolate: 'clamp' });
  const bellRot = bellAnim.interpolate({ inputRange: [-15, 0, 15], outputRange: ['-15deg', '0deg', '15deg'] });

  const SERVICES = [
    { id: 'ConfortPlus', label: 'ConfortPlus', sub: 'Premium y exclusivo', image: SERVICE_IMAGES.ConfortPlus },
    { id: 'XPlus', label: 'XPlus', sub: 'Cómodo y directo', image: SERVICE_IMAGES.XPlus },
    { id: 'VanPlus', label: 'VanPlus', sub: 'Grupos y equipaje', image: SERVICE_IMAGES.VanPlus },
    { id: 'TaxiPlus', label: 'TaxiPlus', sub: 'Rápido y seguro', image: SERVICE_IMAGES.TaxiPlus },
  ];
  const BENEFITS = [
    { id: 'seg', icon: 'shield-checkmark-outline' as const, label: 'Seguridad', sub: 'Viajes protegidos' },
    { id: 'tar', icon: 'cash-outline' as const, label: 'Tarifas justas', sub: 'Precios transparentes' },
    { id: 'rap', icon: 'flash-outline' as const, label: 'Rapidez', sub: 'Llegada inmediata' },
    { id: 'con', icon: 'heart-outline' as const, label: 'Confort', sub: 'Comodidad garantizada' },
  ];

  return (
    <View style={s.root}>
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <Image source={BG_IMAGE} style={s.bgImage} resizeMode="cover" />
        <View style={s.bgGlow2} />
        {isFocused && PARTICLES.map(p => <Particle key={p.id} p={p} active={isFocused} />)}
      </View>
      <View style={[s.headerWrap, { paddingTop: headerTopPad }]}>
        <Animated.View style={[StyleSheet.absoluteFillObject, s.headerScrollBg, { opacity: headerBgOp }]} />
        <Animatable.View animation="fadeInDown" duration={500} style={s.header}>
          <TouchableOpacity
            style={s.profileLink}
            activeOpacity={0.75}
            onPress={() => nav.navigate('Profile')}
          >
            <View style={s.avatarWrap}>
              <View style={s.avatarRing}>
                {user?.profile_image
                  ? <Image source={{ uri: user.profile_image }} style={s.avatarImg} />
                  : <View style={s.avatarInner}><Text style={s.avatarInitials}>{initials}</Text></View>}
              </View>
              <View style={s.avatarStatus} />
            </View>
            <View style={s.greetWrap}>
              <Text style={s.greetLabel}>{`¡${greeting()}!`}</Text>
              <Text style={s.greetName} numberOfLines={1}>
                {firstName || 'Usuario'}
                {lastName ? <Text style={s.greetLastName}>{` ${lastName}`}</Text> : null}
              </Text>
            </View>
          </TouchableOpacity>
          <Pressable
            style={({ pressed }) => [s.notifBtn, pressed && s.notifBtnPressed]}
            onPress={onBellPress}
            hitSlop={10}
          >
            <Animated.View style={{ transform: [{ rotate: bellRot }] }}>
              <Ionicons name="notifications-outline" size={22} color="#00E5FF" />
            </Animated.View>
            {(hasUnread || !!activeBookingId) && <View style={s.notifDot} />}
          </Pressable>
        </Animatable.View>
      </View>
      <Animated.ScrollView
        style={s.scroll}
        contentContainerStyle={[s.scrollContent, { paddingBottom: scrollBottomPad }]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      >
        <Animatable.View animation="fadeInUp" duration={500} delay={50} useNativeDriver style={s.destSection}>
          <Text style={s.headline}>
            ¿A dónde <Text style={s.headlineAccent}>vamos</Text> hoy?
          </Text>
          <Scalable onPress={navigateToCreateReservation} scaleTo={0.98} liftBy={-2} style={s.destCard}>
            <View style={s.destInner}>
              <MaterialCommunityIcons name="map-marker-radius" size={26} color="#00E5FF" style={s.destLeadingIcon} />
              <View style={s.destTextWrap}>
                <Text style={s.destTitle}>Buscar destino</Text>
                <Text style={s.destSub} numberOfLines={1}>Dirección, lugar o punto de referencia</Text>
              </View>
              <View style={s.destArrow}>
                <Ionicons name="arrow-forward" size={20} color="#051A26" />
              </View>
            </View>
          </Scalable>
          <View style={s.quickRow}>
            {QUICK_PLACES.map((q) => (
              <TouchableOpacity
                key={q.key}
                style={s.quickChip}
                activeOpacity={0.75}
                onPress={() => onQuickPlacePress(q.key)}
              >
                <Ionicons name={q.icon} size={17} color="#00E5FF" />
                <Text style={s.quickChipTxt}>{q.key}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Animatable.View>
        <Animatable.View animation="fadeInUp" duration={500} delay={150} useNativeDriver>
          <View style={s.actionsGrid}>
            {SERVICES.map(sv => (
              <ActionBtn
                key={sv.id}
                image={sv.image}
                label={sv.label}
                sub={sv.sub}
                onPress={() => openCreateReservation(false, sv.id)}
              />
            ))}
            {companies.length > 0 && (
              <ActionBtn
                wide
                logoUri={companies.length === 1 ? companies[0].logoUrl : null}
                label="Empresa"
                sub={companies.length === 1 ? companies[0].name : `${companies.length} empresas vinculadas`}
                onPress={navigateToCorporateReservation}
              />
            )}
            {isApproverAnywhere && (
              <ActionBtn
                wide
                highlight
                badge={pendingCount}
                icon="people-outline"
                label="Aprobar servicios"
                sub={
                  pendingCount > 0
                    ? `${pendingCount} solicitud${pendingCount === 1 ? '' : 'es'} esperando tu visto bueno`
                    : 'Sin pendientes por ahora'
                }
                onPress={() => nav.navigate('CompanyApprovals')}
              />
            )}
          </View>
          {(myPendingRequests.length > 0 || approvedRequests.length > 0) && (
            <View style={{ marginTop: 4, marginBottom: 18, gap: 10 }}>
              {myPendingRequests.length > 0 && (
                <View style={s.pendingAccordion}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    style={s.pendingAccordionHeader}
                    onPress={() => setPendingAccordionOpen((v) => !v)}
                  >
                    <View style={s.pendingAccordionIconWrap}>
                      <View style={s.serviceLogoWrap}>
                        <Ionicons name="person-outline" size={22} color="#00E5FF" />
                      </View>
                      <View style={s.pendingAccordionBadge} pointerEvents="none">
                        <Text style={s.pendingAccordionBadgeTxt}>
                          {myPendingRequests.length > 99 ? '99+' : myPendingRequests.length}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.pendingAccordionTitle}>Pendientes de aprobación</Text>
                      <Text style={s.pendingAccordionSub} numberOfLines={1}>
                        {myPendingRequests.length} solicitud
                        {myPendingRequests.length === 1 ? '' : 'es'} esperando visto bueno
                      </Text>
                    </View>
                    <Ionicons
                      name={pendingAccordionOpen ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color="rgba(232,247,255,0.7)"
                    />
                  </TouchableOpacity>

                  {pendingAccordionOpen && (
                    <View style={s.pendingAccordionBody}>
                      {myPendingRequests.map((req, idx) => {
                        const companyName =
                          req.companyName ||
                          companies.find((c) => c.id === req.companyId)?.name ||
                          'Empresa';
                        const isScheduled = req.bookingType === 'scheduled';
                        const when =
                          isScheduled && req.requestedAt
                            ? new Date(req.requestedAt).toLocaleString('es-CO', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Inmediato';
                        return (
                          <View
                            key={req.id}
                            style={[
                              s.pendingItem,
                              idx < myPendingRequests.length - 1 && s.pendingItemDivider,
                            ]}
                          >
                            <View style={s.pendingItemTop}>
                              <Text style={s.pendingItemCompany} numberOfLines={1}>
                                {companyName}
                              </Text>
                              <View style={s.pendingTypePill}>
                                <Text style={s.pendingTypeTxt}>
                                  {isScheduled ? 'Programado' : 'Inmediato'}
                                </Text>
                              </View>
                            </View>
                            <Text style={s.pendingItemRoute} numberOfLines={1}>
                              {req.pickupAddress} → {req.dropAddress}
                            </Text>
                            <Text style={s.pendingItemMeta} numberOfLines={1}>
                              {when}
                              {req.distanceKm != null ? ` · ${req.distanceKm.toFixed(1)} km` : ''}
                              {req.approverName ? ` · ${req.approverName}` : ''}
                            </Text>
                            <TouchableOpacity
                              style={s.pendingCancelBtn}
                              disabled={reqBusyId === req.id}
                              onPress={() => cancelApprovedRequest(req)}
                              hitSlop={6}
                            >
                              <Text style={s.pendingCancelTxt}>
                                {reqBusyId === req.id ? '...' : 'Cancelar'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              )}
              {approvedRequests.map((req) => {
                const companyName =
                  req.companyName || companies.find((c) => c.id === req.companyId)?.name || 'tu empresa';
                return (
                  <View
                    key={req.id}
                    style={{
                      backgroundColor: GLASS_BG,
                      borderColor: 'rgba(0,229,255,0.35)',
                      borderWidth: 1,
                      borderRadius: 16,
                      padding: 14,
                      gap: 8,
                    }}
                  >
                    <Text style={{ color: '#00E5FF', fontSize: 12, fontWeight: '700' }}>
                      Servicio aprobado · {companyName}
                    </Text>
                    <Text style={{ color: '#F4FBFF', fontSize: 14, fontWeight: '600' }} numberOfLines={2}>
                      {req.pickupAddress} → {req.dropAddress}
                    </Text>
                    <Text style={{ color: 'rgba(232,247,255,0.6)', fontSize: 12 }}>
                      ¿Deseas empezar a buscar conductor o cancelar?
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                      <TouchableOpacity
                        style={{
                          flex: 1,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.2)',
                          paddingVertical: 11,
                          alignItems: 'center',
                          backgroundColor: 'rgba(255,255,255,0.04)',
                        }}
                        disabled={reqBusyId === req.id}
                        onPress={() => cancelApprovedRequest(req)}
                      >
                        <Text style={{ color: 'rgba(232,247,255,0.85)', fontWeight: '700' }}>
                          {reqBusyId === req.id ? '...' : 'Cancelar'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{
                          flex: 1,
                          borderRadius: 12,
                          backgroundColor: '#00E5FF',
                          paddingVertical: 11,
                          alignItems: 'center',
                        }}
                        disabled={reqBusyId === req.id}
                        onPress={() => launchApprovedRequest(req)}
                      >
                        <Text style={{ color: '#051A26', fontWeight: '800' }}>
                          {reqBusyId === req.id ? '...' : 'Empezar'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </Animatable.View>
        <Animatable.View animation="fadeInUp" duration={500} delay={250} useNativeDriver>
          <View style={[s.sectionHeader, s.sectionHeaderSpread]}>
            <Text style={s.sectionTitle}>T+plus</Text>
            <View style={s.badge}>
              <Text style={s.badgeText}>Tu acceso inteligente</Text>
            </View>
          </View>
          <View style={s.actionsGrid}>
            <ActionBtn
              icon="time-outline"
              label="¡Tus Reservas!"
              sub="Reservas activas"
              onPress={() => nav.navigate('Historial')}
            />
            <ActionBtn
              icon="document-text-outline"
              label="Historial"
              sub="Viajes y actividad"
              onPress={() => nav.navigate('Historial')}
            />
            <ActionBtn
              wide
              icon="card-outline"
              label="¡Usa tu carnet!"
              sub="Identifícate fácil y seguro"
              onPress={() => nav.navigate('Carnet')}
            />
          </View>
        </Animatable.View>
        <Animatable.View animation="fadeInUp" duration={500} delay={350} useNativeDriver>
          <Scalable onPress={() => Linking.openURL('https://tmasplus.com/beneficios')} scaleTo={0.98} liftBy={-2} style={s.promoCard}>
            <View style={s.promoBgView} />
            <Image source={CARD_TEXTURE} style={s.promoTexture} resizeMode="cover" />
            <View style={s.promoBgOverlay} />
            <View style={s.promoContent}>
              <View style={s.promoTag}><Text style={s.promoTagTxt}>NUEVO</Text></View>
              <Text style={s.promoTitle}>{'Justo para ti...\n¡Justo para todos!'}</Text>
              <Text style={s.promoText}>Viaja con tarifas justas y transparentes en toda Colombia.</Text>
              <View style={s.promoBtn}><Text style={s.promoBtnTxt}>Conocer más</Text><Ionicons name="chevron-forward" size={16} color="#051A26" /></View>
            </View>
          </Scalable>
        </Animatable.View>
        <View style={[s.sectionHeader, { marginTop: 28 }]}>
          <Text style={s.sectionTitle}>Beneficios</Text>
          <Text style={s.sectionSub}>Exclusivos para ti</Text>
        </View>
        <View style={s.benefitsGrid}>
          {BENEFITS.map((b, i) => (
            <Animatable.View key={b.id} animation="fadeInUp" duration={500} delay={480 + i * 80} useNativeDriver>
              <BenefitItem icon={b.icon} label={b.label} sub={b.sub} />
            </Animatable.View>
          ))}
        </View>
      </Animated.ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#051A26' },
  bgImage: { ...StyleSheet.absoluteFillObject, opacity: 0.48 },
  bgGlow2: { position: 'absolute', bottom: 160, left: -90, width: 300, height: 300, borderRadius: 150, backgroundColor: 'rgba(0,38,58,0.18)' },
  headerWrap: { zIndex: 10 },
  headerScrollBg: { backgroundColor: 'rgba(5,26,38,0.96)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(0,229,255,0.1)' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: H_PAD, paddingTop: 6, paddingBottom: 12 },
  avatarWrap: { marginRight: 14 },
  avatarRing: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1.5,
    borderColor: 'rgba(0,229,255,0.65)',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0A2E3D',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarInner: { width: '100%', height: '100%', backgroundColor: '#0A3442', justifyContent: 'center', alignItems: 'center' },
  avatarInitials: { fontSize: 17, fontWeight: '700', color: '#00E5FF', letterSpacing: 0.5 },
  avatarStatus: {
    position: 'absolute',
    right: 0,
    bottom: 1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#00E5FF',
    borderWidth: 2,
    borderColor: '#051A26',
  },
  profileLink: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  greetWrap: { flex: 1 },
  greetLabel: { fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.55)', marginBottom: 1 },
  greetName: { fontSize: 19, fontWeight: '800', color: '#ffffff', letterSpacing: -0.3 },
  greetLastName: { fontWeight: '500', color: 'rgba(255,255,255,0.6)' },
  notifBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  notifDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#00E5FF',
    borderWidth: 1.5,
    borderColor: '#0A2230',
    shadowColor: '#00E5FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
    elevation: 2,
  },
  notifBtnPressed: { opacity: 0.85 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: H_PAD, paddingTop: 18 },
  destSection: { marginBottom: 18 },
  headline: { fontSize: 27, fontWeight: '800', color: '#ffffff', letterSpacing: -0.6, marginBottom: 14 },
  headlineAccent: { color: '#00E5FF' },
  destCard: { paddingVertical: 12, paddingLeft: 16, paddingRight: 12, borderRadius: 18, backgroundColor: GLASS_BG, borderWidth: 1, borderColor: GLASS_BORDER },
  destTextWrap: { flex: 1, marginRight: 12 },
  destTitle: { fontSize: 16, fontWeight: '700', color: '#ffffff', letterSpacing: -0.2 },
  destSub: { marginTop: 2, fontSize: 12.5, color: 'rgba(255,255,255,0.55)' },
  quickRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  quickChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 15, borderRadius: 20, backgroundColor: GLASS_BG, borderWidth: 1, borderColor: GLASS_BORDER },
  quickChipTxt: { fontSize: 14, fontWeight: '500', color: 'rgba(255,255,255,0.85)' },
  destTexture: { ...StyleSheet.absoluteFillObject, opacity: 0.32 },
  destInner: { flexDirection: 'row', alignItems: 'center' },
  destLeadingIcon: { marginRight: 12, color: '#00E5FF' },
  iconPulseWrap: { width: 40, height: 40, marginRight: 14, justifyContent: 'center', alignItems: 'center' },
  destIconCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#00E5FF', justifyContent: 'center', alignItems: 'center', shadowColor: '#00E5FF', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 10, elevation: 8 },
  destArrow: { width: 46, height: 46, borderRadius: 13, backgroundColor: '#00E5FF', justifyContent: 'center', alignItems: 'center', shadowColor: '#00E5FF', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.55, shadowRadius: 10, elevation: 6 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, marginTop: 4, flexWrap: 'wrap' },
  sectionHeaderSpread: { justifyContent: 'space-between', flexWrap: 'nowrap' },
  sectionTitle: { fontSize: 20, fontWeight: '700', color: '#ffffff', letterSpacing: -0.3, marginRight: 8 },
  sectionSub: { fontSize: 13, color: 'rgba(255,255,255,0.5)' },
  badge: {
    backgroundColor: 'rgba(0,229,255,0.15)',
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 20,
    marginLeft: 4,
    borderWidth: 1,
    borderColor: 'rgba(0,229,255,0.22)',
    maxWidth: '70%',
  },
  badgeText: { fontSize: 11, fontWeight: '600', color: '#00E5FF', letterSpacing: 0.5, flexShrink: 1 },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 28,
  },
  serviceCardWrap: {
    width: (SW - H_PAD * 2 - 12) / 2,
    marginBottom: 12,
    overflow: 'visible',
  },
  serviceCardWrapWide: {
    width: '100%',
  },
  serviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    backgroundColor: GLASS_BG,
    overflow: 'visible',
  },
  serviceCardAlert: {
    borderColor: 'rgba(0,229,255,0.45)',
    backgroundColor: 'rgba(0,229,255,0.10)',
    paddingTop: 14,
  },
  serviceLogoAlert: {
    borderColor: 'rgba(0,229,255,0.4)',
    backgroundColor: 'rgba(0,229,255,0.14)',
  },
  serviceLogoOuter: {
    width: 48,
    height: 48,
    position: 'relative',
    overflow: 'visible',
  },
  actionBadge: {
    position: 'absolute',
    top: -7,
    right: -7,
    zIndex: 4,
    elevation: 6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#00E5FF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#0A2230',
  },
  actionBadgeTxt: {
    color: '#051A26',
    fontSize: 10,
    fontWeight: '800',
  },
  pendingAccordion: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(0,229,255,0.28)',
    backgroundColor: GLASS_BG,
    overflow: 'visible',
  },
  pendingAccordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 16,
    paddingBottom: 14,
    paddingHorizontal: 14,
  },
  pendingAccordionIconWrap: {
    width: 48,
    height: 48,
    position: 'relative',
    overflow: 'visible',
  },
  pendingAccordionBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    zIndex: 4,
    elevation: 6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#00E5FF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#0A2230',
  },
  pendingAccordionBadgeTxt: {
    color: '#051A26',
    fontSize: 10,
    fontWeight: '800',
  },
  pendingAccordionTitle: {
    color: '#F4FBFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  pendingAccordionSub: {
    marginTop: 2,
    color: 'rgba(232,247,255,0.58)',
    fontSize: 12,
  },
  pendingAccordionBody: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  pendingItem: {
    paddingVertical: 12,
    gap: 4,
  },
  pendingItemDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  pendingItemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pendingItemCompany: {
    flex: 1,
    color: '#E8F7FF',
    fontSize: 13,
    fontWeight: '700',
  },
  pendingTypePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(0,229,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0,229,255,0.25)',
  },
  pendingTypeTxt: {
    color: '#00E5FF',
    fontSize: 10,
    fontWeight: '700',
  },
  pendingItemRoute: {
    color: 'rgba(244,251,255,0.82)',
    fontSize: 12.5,
    lineHeight: 17,
  },
  pendingItemMeta: {
    color: 'rgba(232,247,255,0.5)',
    fontSize: 11.5,
  },
  pendingCancelBtn: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  pendingCancelTxt: {
    color: 'rgba(232,247,255,0.78)',
    fontSize: 12,
    fontWeight: '700',
  },
  serviceImg: {
    width: '100%',
    maxWidth: 124,
    height: 66,
    alignSelf: 'flex-start',
  },
  serviceTexts: {
    marginTop: 6,
  },
  serviceMediaWide: {
    marginRight: 12,
  },
  serviceLogoWrap: {
    width: 48,
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,229,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0,229,255,0.18)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  serviceLogo: {
    width: '100%',
    height: '100%',
  },
  serviceTextWrap: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  serviceTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  serviceSub: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.6)',
    lineHeight: 14,
  },
  serviceCta: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#00E5FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionItem: { flex: 1, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderRadius: 14 },
  actionIconWrap: { width: 56, height: 56, borderRadius: 14, backgroundColor: 'rgba(10,46,61,0.55)', borderWidth: 1, borderColor: 'rgba(0,229,255,0.12)', justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  actionLabel: { fontSize: 11, fontWeight: '500', color: 'rgba(255,255,255,0.7)', textAlign: 'center', lineHeight: 14 },
  promoCard: { borderRadius: 24, overflow: 'hidden', minHeight: 200, justifyContent: 'flex-end' },
  promoBgView: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0D3B4F' },
  promoTexture: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.55 },
  promoBgOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,26,38,0.4)' },
  promoContent: { padding: 20, zIndex: 1 },
  promoTag: { alignSelf: 'flex-start', backgroundColor: '#00E5FF', paddingVertical: 4, paddingHorizontal: 12, borderRadius: 20, marginBottom: 8 },
  promoTagTxt: { fontSize: 10, fontWeight: '700', color: '#051A26', letterSpacing: 1.5 },
  promoTitle: { fontSize: 24, fontWeight: '800', color: '#ffffff', lineHeight: 28, marginBottom: 6, letterSpacing: -0.5 },
  promoText: { fontSize: 13, color: 'rgba(255,255,255,0.7)', marginBottom: 14 },
  promoBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: '#00E5FF', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 14 },
  promoBtnTxt: { fontSize: 14, fontWeight: '600', color: '#051A26', marginRight: 4 },
  benefitsGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 4 },
  benefitItem: { width: (SW - H_PAD * 2 - 14) / 2, padding: 20, borderRadius: 16, backgroundColor: 'rgba(10,46,61,0.55)', borderWidth: 1, borderColor: 'rgba(0,229,255,0.12)', alignItems: 'center', marginBottom: 14 },
  benefitIconWrap: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,229,255,0.15)', justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  benefitLabel: { fontSize: 14, fontWeight: '600', color: '#ffffff', marginBottom: 2 },
  benefitSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)', textAlign: 'center' },
});

export default CustomerHomeScreen;