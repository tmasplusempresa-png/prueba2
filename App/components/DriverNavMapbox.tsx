/**
 * Mapa Mapbox 3D para navegación del conductor (recogida + en curso).
 * Conserva la flecha/puck corporativa, la polilínea cyan/verde y las puntas de ruta.
 * Sin flechas de giro ni chevrons sobre la ruta (solo trazo + puck + puntas).
 * Con sdkNavigationActive usa @rnmapbox/navigation (ruta/puck/cámara nativos).
 */
import React, {
  createElement,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import Mapbox, { MapboxStyles, IS_MAPBOX_NATIVE_AVAILABLE } from '@/config/MapboxConfig';
import {
  IS_MAPBOX_NAVIGATION_AVAILABLE,
  NAVIGATION_MAP_VIEW_IMPL,
  NavigationViewport,
} from '@/config/MapboxNavigationConfig';
import { DRIVER_LOCATION_PUCK_IMAGE } from '@/components/DriverMapLocationMarker';
import { useAnimatedDriverMarker } from '@/hooks/useAnimatedDriverMarker';

export type LatLng = { latitude: number; longitude: number };

export type DriverNavMapboxHandle = {
  setCamera: (opts: {
    center: LatLng;
    heading?: number;
    pitch?: number;
    zoom?: number;
    duration?: number;
  }) => void;
  fitCoordinates: (
    coords: LatLng[],
    opts?: {
      edgePadding?: { top: number; right: number; bottom: number; left: number };
      animated?: boolean;
    },
  ) => void;
};

type Props = {
  initialCenter: LatLng;
  driverCoordinate: LatLng | null;
  driverHeading: number;
  tilted: boolean;
  routeCoords: LatLng[];
  showRouteStartTip: boolean;
  showRouteEndTip: boolean;
  tipRadius: number;
  /** Sesión activa del Navigation SDK: mapa nativo + viewport; oculta ruta/puck propios. */
  sdkNavigationActive?: boolean;
  viewportPadding?: { top: number; right: number; bottom: number; left: number };
  onUserGesture?: () => void;
  onCameraChanged?: (zoom: number, pitch: number) => void;
};

const ROUTE_LINE_BLUE = '#00E5FF';
const ROUTE_LINE_GREEN = '#00E676';
const TIP_START_FILL = '#FFFFFF';
const TIP_END_FILL = 'rgba(244, 143, 177, 0.55)';
const TIP_END_STROKE = 'rgba(233, 30, 99, 0.75)';
const TIP_STROKE = '#00E5FF';

const NAV_GLOW_RING_IMAGE = require('@/assets/images/icon-map-vector/nav-glow-ring.png');
const DRIVER_PUCK_TILTED_IMAGE = require('@/assets/images/icon-map-vector/location-circle-nav.png');
const NAV_GLOW_RING_TILTED_IMAGE = require('@/assets/images/icon-map-vector/nav-glow-ring-nav.png');
const GLOW_PERIOD_MS = 1600;
const GLOW_TICK_MS = 80;
const STYLE_URL = MapboxStyles.DARK;
/** Nombres de vía del estilo Dark: la ruta va debajo para no taparlos. */
const ROAD_LABEL_LAYER_ID = 'road-label';

const toCoord = (p: LatLng): [number, number] => [p.longitude, p.latitude];

const puckIconSize = (tilted: boolean) =>
  [
    'interpolate',
    ['linear'],
    ['zoom'],
    12,
    tilted ? 0.22 : 0.18,
    14,
    tilted ? 0.32 : 0.26,
    16,
    tilted ? 0.42 : 0.34,
    18,
    tilted ? 0.52 : 0.42,
    20,
    tilted ? 0.62 : 0.5,
  ] as any;

const glowIconSize = (tilted: boolean) =>
  [
    'interpolate',
    ['linear'],
    ['zoom'],
    12,
    tilted ? 0.28 : 0.22,
    14,
    tilted ? 0.4 : 0.32,
    16,
    tilted ? 0.52 : 0.42,
    18,
    tilted ? 0.62 : 0.5,
    20,
    tilted ? 0.72 : 0.58,
  ] as any;

const DriverNavMapbox = forwardRef<DriverNavMapboxHandle, Props>(function DriverNavMapbox(
  {
    initialCenter,
    driverCoordinate,
    driverHeading,
    tilted,
    routeCoords,
    showRouteStartTip,
    showRouteEndTip,
    tipRadius,
    sdkNavigationActive = false,
    viewportPadding,
    onUserGesture,
    onCameraChanged,
  },
  ref,
) {
  const cameraRef = useRef<any>(null);
  const useSdkMap =
    sdkNavigationActive &&
    IS_MAPBOX_NAVIGATION_AVAILABLE &&
    !!NAVIGATION_MAP_VIEW_IMPL;
  const animatedDriver = useAnimatedDriverMarker(useSdkMap ? null : driverCoordinate);
  const [glow, setGlow] = useState(1);

  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => {
      const t = ((Date.now() - start) % GLOW_PERIOD_MS) / GLOW_PERIOD_MS;
      setGlow(0.35 + 0.65 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2)));
    }, GLOW_TICK_MS);
    return () => clearInterval(id);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      setCamera: ({ center, heading, pitch, zoom, duration = 500 }) => {
        cameraRef.current?.setCamera?.({
          centerCoordinate: toCoord(center),
          ...(typeof heading === 'number' ? { heading } : {}),
          ...(typeof pitch === 'number' ? { pitch } : {}),
          ...(typeof zoom === 'number' ? { zoomLevel: zoom } : {}),
          animationDuration: duration,
          animationMode: 'easeTo',
        });
      },
      fitCoordinates: (coords, opts) => {
        if (!coords.length || !cameraRef.current) return;
        const pad = opts?.edgePadding || { top: 120, right: 60, bottom: 280, left: 60 };
        const duration = opts?.animated === false ? 0 : 600;
        if (coords.length === 1) {
          cameraRef.current.setCamera?.({
            centerCoordinate: toCoord(coords[0]),
            zoomLevel: 16,
            pitch: 0,
            heading: 0,
            animationDuration: duration,
            animationMode: 'easeTo',
          });
          return;
        }
        let minLng = coords[0].longitude;
        let maxLng = coords[0].longitude;
        let minLat = coords[0].latitude;
        let maxLat = coords[0].latitude;
        for (const c of coords) {
          minLng = Math.min(minLng, c.longitude);
          maxLng = Math.max(maxLng, c.longitude);
          minLat = Math.min(minLat, c.latitude);
          maxLat = Math.max(maxLat, c.latitude);
        }
        const ne: [number, number] = [maxLng, maxLat];
        const sw: [number, number] = [minLng, minLat];
        cameraRef.current.fitBounds?.(ne, sw, [pad.top, pad.right, pad.bottom, pad.left], duration);
      },
    }),
    [],
  );

  const routeGeoJson = useMemo(() => {
    if (routeCoords.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: routeCoords.map(toCoord),
      },
    };
  }, [routeCoords]);

  const tipStartGeo = useMemo(() => {
    if (!showRouteStartTip || routeCoords.length < 1) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'Point' as const, coordinates: toCoord(routeCoords[0]) },
    };
  }, [showRouteStartTip, routeCoords]);

  const tipEndGeo = useMemo(() => {
    if (!showRouteEndTip || routeCoords.length < 1) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'Point' as const,
        coordinates: toCoord(routeCoords[routeCoords.length - 1]),
      },
    };
  }, [showRouteEndTip, routeCoords]);

  const puckCoord = animatedDriver
    ? ([animatedDriver.longitude, animatedDriver.latitude] as [number, number])
    : null;

  const handleCameraChanged = useCallback(
    (state: any) => {
      const zoom = Number(state?.properties?.zoom);
      const pitch = Number(state?.properties?.pitch);
      if (Number.isFinite(zoom) || Number.isFinite(pitch)) {
        onCameraChanged?.(
          Number.isFinite(zoom) ? zoom : 17,
          Number.isFinite(pitch) ? pitch : 0,
        );
      }
    },
    [onCameraChanged],
  );

  const handleTouchStart = useCallback(() => {
    onUserGesture?.();
  }, [onUserGesture]);

  if (!IS_MAPBOX_NATIVE_AVAILABLE) {
    return <View style={[StyleSheet.absoluteFillObject, styles.fallback]} />;
  }

  const tipPx = Math.max(4, Math.min(18, tipRadius * 1.2));

  const mapViewProps: Record<string, unknown> = {
    style: StyleSheet.absoluteFillObject,
    styleURL: STYLE_URL,
    logoEnabled: false,
    attributionEnabled: false,
    compassEnabled: false,
    scaleBarEnabled: false,
    pitchEnabled: true,
    rotateEnabled: true,
    onTouchStart: handleTouchStart,
    onCameraChanged: handleCameraChanged,
  };
  if (useSdkMap && NAVIGATION_MAP_VIEW_IMPL) {
    mapViewProps.mapViewImpl = NAVIGATION_MAP_VIEW_IMPL;
  }

  const ViewportComp = NavigationViewport;

  return (
    <Mapbox.MapView {...mapViewProps}>
      <Mapbox.Camera
        ref={cameraRef}
        defaultSettings={{
          centerCoordinate: toCoord(initialCenter),
          zoomLevel: 16,
          pitch: 0,
          heading: 0,
        }}
        animationMode="easeTo"
        animationDuration={600}
      />

      {useSdkMap && ViewportComp
        ? createElement(ViewportComp, {
            padding:
              viewportPadding || {
                top: 120,
                bottom: 280,
                left: 24,
                right: 24,
              },
          })
        : null}

      <Mapbox.FillExtrusionLayer
        id="driver-nav-buildings-3d"
        sourceID="composite"
        sourceLayerID="building"
        filter={['==', ['get', 'extrude'], 'true']}
        minZoomLevel={14}
        style={{
          fillExtrusionColor: '#1a3040',
          fillExtrusionOpacity: 0.72,
          fillExtrusionHeight: ['get', 'height'],
          fillExtrusionBase: ['get', 'min_height'],
          fillExtrusionVerticalGradient: true,
        }}
      />

      {!useSdkMap ? (
        <Mapbox.Images
          images={{
            puck2d: DRIVER_LOCATION_PUCK_IMAGE,
            puck3d: DRIVER_PUCK_TILTED_IMAGE,
            ring2d: NAV_GLOW_RING_IMAGE,
            ring3d: NAV_GLOW_RING_TILTED_IMAGE,
          }}
        />
      ) : null}

      {!useSdkMap && routeGeoJson ? (
        <Mapbox.ShapeSource id="driver-nav-route" shape={routeGeoJson}>
          <Mapbox.LineLayer
            id="driver-nav-route-under"
            belowLayerID={ROAD_LABEL_LAYER_ID}
            style={{
              lineColor: ROUTE_LINE_BLUE,
              lineWidth: 11,
              lineJoin: 'round',
              lineCap: 'round',
              lineOpacity: 0.9,
            }}
          />
          <Mapbox.LineLayer
            id="driver-nav-route-over"
            belowLayerID={ROAD_LABEL_LAYER_ID}
            style={{
              lineColor: ROUTE_LINE_GREEN,
              lineWidth: 7,
              lineJoin: 'round',
              lineCap: 'round',
              lineOpacity: 0.95,
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {tipStartGeo ? (
        <Mapbox.ShapeSource id="driver-nav-tip-start" shape={tipStartGeo}>
          <Mapbox.CircleLayer
            id="driver-nav-tip-start-fill"
            belowLayerID={ROAD_LABEL_LAYER_ID}
            style={{
              circleRadius: tipPx,
              circleColor: TIP_START_FILL,
              circleStrokeWidth: 2,
              circleStrokeColor: TIP_STROKE,
              circlePitchAlignment: 'map',
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {tipEndGeo ? (
        <Mapbox.ShapeSource id="driver-nav-tip-end" shape={tipEndGeo}>
          <Mapbox.CircleLayer
            id="driver-nav-tip-end-fill"
            belowLayerID={ROAD_LABEL_LAYER_ID}
            style={{
              circleRadius: tipPx,
              circleColor: TIP_END_FILL,
              circleStrokeWidth: 2,
              circleStrokeColor: TIP_END_STROKE,
              circlePitchAlignment: 'map',
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {!useSdkMap && puckCoord ? (
        <Mapbox.ShapeSource
          id="driver-nav-puck-src"
          shape={{
            type: 'Feature',
            properties: {
              heading: driverHeading,
              glow,
            },
            geometry: { type: 'Point', coordinates: puckCoord },
          }}
        >
          <Mapbox.SymbolLayer
            id="driver-nav-puck-glow"
            aboveLayerID={ROAD_LABEL_LAYER_ID}
            style={{
              iconImage: tilted ? 'ring3d' : 'ring2d',
              iconSize: glowIconSize(tilted),
              iconOpacity: ['get', 'glow'],
              iconAllowOverlap: true,
              iconIgnorePlacement: true,
              iconRotate: ['get', 'heading'],
              iconRotationAlignment: 'map',
              iconPitchAlignment: 'map',
            }}
          />
          <Mapbox.SymbolLayer
            id="driver-nav-puck-arrow"
            aboveLayerID="driver-nav-puck-glow"
            style={{
              iconImage: tilted ? 'puck3d' : 'puck2d',
              iconSize: puckIconSize(tilted),
              iconAllowOverlap: true,
              iconIgnorePlacement: true,
              iconRotate: ['get', 'heading'],
              iconRotationAlignment: 'map',
              iconPitchAlignment: 'map',
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}
    </Mapbox.MapView>
  );
});

const styles = StyleSheet.create({
  fallback: { backgroundColor: '#051A26' },
});

export default DriverNavMapbox;
