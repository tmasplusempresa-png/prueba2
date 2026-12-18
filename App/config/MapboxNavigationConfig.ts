/**
 * Soft-load de @rnmapbox/navigation.
 * Sin native module (Expo Go / build viejo) la app sigue con el mapa Maps-only.
 */
import type { ComponentType } from 'react';
import { getMapboxAccessToken } from './AppConfig';

export type NavRouteProgress = {
  maneuverInstruction?: string;
  secondaryInstruction?: string;
  stepDistanceRemaining?: number;
  distanceRemaining?: number;
  durationRemaining?: number;
  maneuverType?: string;
  maneuverModifier?: string;
};

export type NavRouteHandle = {
  release: () => void;
  distance?: number;
  expectedTravelTime?: number;
};

type NavigationApi = {
  setAccessToken: (token: string) => void;
  requestRoutes: (opts: {
    waypoints: [number, number][];
  }) => Promise<{ main: NavRouteHandle; alternatives: NavRouteHandle[] }>;
  startActiveGuidance: (
    route: NavRouteHandle,
    opts?: { simulate?: boolean },
  ) => Promise<void> | void;
  startFreeDrive?: (opts?: { foregroundService?: boolean }) => Promise<void> | void;
  stopNavigation: () => void;
  setVoiceMuted: (muted: boolean) => void;
  setCameraState: (state: 'following' | 'overview' | 'idle') => void;
  previewRoute: (route: NavRouteHandle | null) => void;
  addRouteProgressListener: (cb: (e: NavRouteProgress) => void) => { remove: () => void };
  addArriveListener: (cb: (e: { waypointIndex: number; isFinalDestination: boolean }) => void) => {
    remove: () => void;
  };
  addOffRouteListener: (cb: (off: boolean) => void) => { remove: () => void };
  addLocationListener?: (cb: (e: { roadName?: string }) => void) => { remove: () => void };
};

let Navigation: NavigationApi | null = null;
let navigationNativeAvailable = false;
let navigationMapViewImpl: string | undefined;
let NavigationViewportComp: ComponentType<{
  padding?: { top?: number; bottom?: number; left?: number; right?: number };
  routeLineStyle?: {
    color?: string;
    casingColor?: string;
    alternativeColor?: string;
    traveledColor?: string;
  };
  puck?: {
    visible?: boolean;
    bearingImage?: string;
    scale?: number | unknown[];
    model?: { uri: string | number; scale?: number | number[] };
  };
}> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('@rnmapbox/navigation');
  Navigation = (mod.Navigation ?? mod.default ?? null) as NavigationApi | null;
  navigationMapViewImpl = mod.NAVIGATION_MAP_VIEW_IMPL as string | undefined;
  NavigationViewportComp = (mod.NavigationViewport ?? null) as typeof NavigationViewportComp;

  const token = getMapboxAccessToken();
  if (token && Navigation && typeof Navigation.setAccessToken === 'function') {
    Navigation.setAccessToken(token);
  }
  navigationNativeAvailable =
    !!Navigation &&
    typeof Navigation.requestRoutes === 'function' &&
    typeof Navigation.startActiveGuidance === 'function';
} catch {
  Navigation = null;
  navigationNativeAvailable = false;
  navigationMapViewImpl = undefined;
  NavigationViewportComp = null;
}

export const IS_MAPBOX_NAVIGATION_AVAILABLE = navigationNativeAvailable;

export const NAVIGATION_MAP_VIEW_IMPL: string | undefined = navigationMapViewImpl;

export const NavigationViewport = NavigationViewportComp;

export default Navigation;

export const safeStopNavigation = () => {
  try {
    Navigation?.stopNavigation?.();
  } catch {
    /* ignore */
  }
};

export const safeSetVoiceMuted = (muted: boolean) => {
  try {
    Navigation?.setVoiceMuted?.(muted);
  } catch {
    /* ignore */
  }
};

/** Deja la cámara al MapView de la app (puck/zoom propios). */
export const safeSetCameraIdle = () => {
  try {
    Navigation?.setCameraState?.('idle');
  } catch {
    /* ignore */
  }
};

export const safeSetCameraFollowing = () => {
  try {
    Navigation?.setCameraState?.('following');
  } catch {
    /* ignore */
  }
};

/** Muestra el puck SDK sin guía (modo mapa libre). */
export const safeStartFreeDrive = async () => {
  try {
    await Navigation?.startFreeDrive?.();
  } catch {
    /* ignore */
  }
};
