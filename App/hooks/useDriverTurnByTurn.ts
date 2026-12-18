/**
 * Sesión Navigation SDK: free-drive (puck) + active guidance (ruta + banner).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Mapbox from '@/config/MapboxConfig';
import Navigation, {
  IS_MAPBOX_NAVIGATION_AVAILABLE,
  safeStopNavigation,
  safeSetVoiceMuted,
  safeSetCameraIdle,
  safeSetCameraFollowing,
  safeStartFreeDrive,
  type NavRouteHandle,
  type NavRouteProgress,
} from '@/config/MapboxNavigationConfig';

export type TurnByTurnProgress = {
  instruction: string;
  stepDistanceM: number | null;
  distanceRemainingM: number | null;
  durationRemainingS: number | null;
  roadName: string | null;
};

type LatLng = { latitude: number; longitude: number };

type StartOpts = {
  origin: LatLng;
  destination: LatLng;
  simulate?: boolean;
  voiceMuted?: boolean;
};

export function useDriverTurnByTurn() {
  const [active, setActive] = useState(false);
  const [progress, setProgress] = useState<TurnByTurnProgress | null>(null);
  const [offRoute, setOffRoute] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const routeRef = useRef<NavRouteHandle | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const clearRoute = useCallback(() => {
    try {
      routeRef.current?.release?.();
    } catch {
      /* ignore */
    }
    routeRef.current = null;
  }, []);

  const ensureFreeDrive = useCallback(async () => {
    if (!IS_MAPBOX_NAVIGATION_AVAILABLE) return;
    await safeStartFreeDrive();
  }, []);

  const stop = useCallback(() => {
    startingRef.current = false;
    safeStopNavigation();
    clearRoute();
    if (!mountedRef.current) return;
    setActive(false);
    setProgress(null);
    setOffRoute(false);
    setError(null);
    void ensureFreeDrive();
  }, [clearRoute, ensureFreeDrive]);

  // Puck SDK también sin "Navegar" (free drive).
  useEffect(() => {
    if (!IS_MAPBOX_NAVIGATION_AVAILABLE) return;
    void ensureFreeDrive();
    return () => {
      safeStopNavigation();
      clearRoute();
    };
  }, [ensureFreeDrive, clearRoute]);

  useEffect(() => {
    if (!IS_MAPBOX_NAVIGATION_AVAILABLE || !Navigation) return;

    const subs = [
      Navigation.addRouteProgressListener?.((e: NavRouteProgress) => {
        if (!mountedRef.current) return;
        setProgress({
          instruction: String(e?.maneuverInstruction || '').trim(),
          stepDistanceM:
            typeof e?.stepDistanceRemaining === 'number' ? e.stepDistanceRemaining : null,
          distanceRemainingM:
            typeof e?.distanceRemaining === 'number' ? e.distanceRemaining : null,
          durationRemainingS:
            typeof e?.durationRemaining === 'number' ? e.durationRemaining : null,
          roadName: e?.secondaryInstruction
            ? String(e.secondaryInstruction).trim() || null
            : null,
        });
      }),
      Navigation.addOffRouteListener?.((off: boolean) => {
        if (mountedRef.current) setOffRoute(!!off);
      }),
    ].filter(Boolean) as { remove: () => void }[];

    return () => {
      subs.forEach((s) => {
        try {
          s.remove();
        } catch {
          /* ignore */
        }
      });
    };
  }, []);

  const start = useCallback(
    async ({ origin, destination, simulate = false, voiceMuted = true }: StartOpts) => {
      if (!IS_MAPBOX_NAVIGATION_AVAILABLE || !Navigation) {
        return false;
      }
      if (startingRef.current) return false;
      startingRef.current = true;
      setError(null);

      try {
        if (
          Platform.OS === 'android' &&
          typeof (Mapbox as any).requestAndroidLocationPermissions === 'function'
        ) {
          const ok = await (Mapbox as any).requestAndroidLocationPermissions();
          if (!ok) {
            if (mountedRef.current) {
              setError('Se necesita permiso de ubicación para navegar.');
            }
            startingRef.current = false;
            return false;
          }
        }

        safeStopNavigation();
        clearRoute();

        const { main, alternatives } = await Navigation.requestRoutes({
          waypoints: [
            [origin.longitude, origin.latitude],
            [destination.longitude, destination.latitude],
          ],
        });
        (alternatives || []).forEach((alt) => {
          try {
            alt.release();
          } catch {
            /* ignore */
          }
        });

        routeRef.current = main;
        safeSetVoiceMuted(true);
        if (!voiceMuted) safeSetVoiceMuted(false);
        await Navigation.startActiveGuidance(main, { simulate });
        safeSetVoiceMuted(voiceMuted);
        safeSetCameraFollowing();
        if (!mountedRef.current) {
          safeStopNavigation();
          clearRoute();
          return false;
        }
        setActive(true);
        startingRef.current = false;
        return true;
      } catch (e: any) {
        startingRef.current = false;
        clearRoute();
        if (mountedRef.current) {
          setActive(false);
          setError(e?.message || 'No se pudo iniciar la navegación Mapbox.');
        }
        void ensureFreeDrive();
        return false;
      }
    },
    [clearRoute, ensureFreeDrive],
  );

  /** Deslizar mapa: cámara idle, pero la guía sigue activa. */
  const pauseFollowing = useCallback(() => {
    if (!activeRef.current) return;
    safeSetCameraIdle();
  }, []);

  const recenter = useCallback(() => {
    safeSetCameraFollowing();
  }, []);

  return {
    available: IS_MAPBOX_NAVIGATION_AVAILABLE,
    active,
    progress,
    offRoute,
    error,
    start,
    stop,
    pauseFollowing,
    recenter,
  };
}
