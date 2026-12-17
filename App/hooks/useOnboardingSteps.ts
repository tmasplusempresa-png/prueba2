import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import type { RootState } from '@/common/store/store';
import {
  SUPABASE_URL,
  getSafeSession,
  getSupabaseAuthHeaders,
  hasUserAuthHeader,
} from '@/config/SupabaseConfig';
import {
  ONBOARDING_USER_COLUMNS,
  buildOnboardingSteps,
  mergeProfiles,
  type OnboardingProfile,
  type OnboardingStep,
} from '@/common/utils/onboardingSteps';
import { setOnboardingSnapshot } from '@/common/services/onboardingGate';
import { fetchMyPaymentMethods } from '@/common/services/driverPaymentMethodsService';

// Solo el perfil (fila de users) es fiable: al arrancar, `user` trae un tipo por
// defecto ('customer') que luego cambia a 'driver'; usarlo abría el modal del
// cliente a un conductor y saltaba el enfriamiento.
function pickUserType(profile: any): string {
  return String(profile?.user_type || '').trim().toLowerCase();
}

export type OnboardingState = {
  userType: string;
  steps: OnboardingStep[];
  pending: number;
  total: number;
  loading: boolean;
  refresh: () => Promise<void>;
};

const RETRY_MS = 2500;

/**
 * Pasos de registro pendientes según el tipo de usuario. Lee `users` (y `cars`
 * para el vehículo, la misma vista que usa CarsEditScreen) con el token del
 * usuario. El modal no decide hasta que la consulta remota de documentos
 * responde OK: así no reaparece pidiendo datos que ya están cargados.
 */
export function useOnboardingSteps(): OnboardingState {
  const user = useSelector((s: RootState) => (s as any).auth?.user as any);
  const profile = useSelector((s: RootState) => (s as any).auth?.profile as any);

  const userType = pickUserType(profile);
  const lookupId = String(profile?.id || user?.id || user?.auth_id || '');

  const [remote, setRemote] = useState<OnboardingProfile | null>(null);
  const [vehicleCount, setVehicleCount] = useState<number | null>(null);
  const [daviplataOk, setDaviplataOk] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [remoteReady, setRemoteReady] = useState(false);
  const reqSeq = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }

    // Perfil aún no llegó: seguir esperando. No marcar cargado con tipo vacío.
    if ((userType !== 'driver' && userType !== 'customer') || !lookupId) {
      setRemoteReady(false);
      setLoading(true);
      return;
    }

    const seq = ++reqSeq.current;
    setLoading(true);
    let ok = false;
    try {
      const session = await getSafeSession();
      if (!session?.access_token) return;
      const headers = await getSupabaseAuthHeaders();
      if (!hasUserAuthHeader(headers)) return;

      const cols = ONBOARDING_USER_COLUMNS.join(',');
      const id = encodeURIComponent(lookupId);
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/users?or=(id.eq.${id},auth_id.eq.${id})&select=${cols}&limit=1`,
        { headers },
      );
      if (!r.ok) return;
      const rows = await r.json();
      const row = Array.isArray(rows) ? rows[0] : null;
      if (seq !== reqSeq.current) return;
      if (!row) return;
      setRemote(row);

      if (userType === 'driver' && row?.id) {
        const c = await fetch(
          `${SUPABASE_URL}/rest/v1/cars?driver_id=eq.${encodeURIComponent(String(row.id))}&select=id&limit=1`,
          { headers },
        );
        if (c.ok && seq === reqSeq.current) {
          const cars = await c.json();
          setVehicleCount(Array.isArray(cars) ? cars.length : null);
        }
        try {
          const pay = await fetchMyPaymentMethods();
          if (seq === reqSeq.current) {
            setDaviplataOk(!!pay?.daviplata_numero && String(pay.daviplata_numero).replace(/\D/g, '').length === 10);
          }
        } catch {
          if (seq === reqSeq.current) setDaviplataOk(null);
        }
      }

      if (seq !== reqSeq.current) return;
      ok = true;
      setRemoteReady(true);
    } catch (e) {
      console.warn('[useOnboardingSteps] refresh falló:', e);
    } finally {
      if (seq !== reqSeq.current) return;
      if (ok) {
        setLoading(false);
        return;
      }
      // Consulta no OK: no decidir el modal con datos incompletos. Reintentar.
      setRemoteReady(false);
      setLoading(true);
      retryTimer.current = setTimeout(() => {
        retryTimer.current = null;
        refresh();
      }, RETRY_MS);
    }
  }, [userType, lookupId]);

  useEffect(() => {
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, []);

  // Al enfocar la pantalla (incluye volver de ImageGallery / Docs / CarsEdit).
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // Al volver la app a primer plano.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const ready = remoteReady && !loading;
  const steps = useMemo(
    () => (ready ? buildOnboardingSteps(userType, mergeProfiles(remote, profile), vehicleCount, daviplataOk) : []),
    [ready, userType, remote, profile, vehicleCount, daviplataOk],
  );
  const pending = steps.filter((s) => !s.done).length;

  useEffect(() => {
    setOnboardingSnapshot({ userType, pending, loaded: ready });
  }, [userType, pending, ready]);

  return { userType, steps, pending, total: steps.length, loading: !ready, refresh };
}
