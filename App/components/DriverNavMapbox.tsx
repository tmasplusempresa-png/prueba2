/**
 * Mapa Mapbox 3D para navegación del conductor (recogida + en curso).
 * Conserva la flecha/puck corporativa, la polilínea cyan/verde y las puntas de ruta.
 */
import React, {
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
import { DRIVER_LOCATION_PUCK_IMAGE } from '@/components/DriverMapLocationMarker';
import { useAnimatedDriverMarker } from '@/hooks/useAnimatedDriverMarker';

export type LatLng = { latitude: number; longitude: number };
export type RouteTurn = { coord: LatLng; bearing: number };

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
  /** Posición mostrada del conductor (ya proyectada/snappeada por la pantalla). */
  driverCoordinate: LatLng | null;
  driverHeading: number;
  tilted: boolean;
  routeCoords: LatLng[];
  routeTurns: RouteTurn[];
  showRouteStartTip: boolean;
  showRouteEndTip: boolean;
  /** Radio tip en “metros visuales” (misma escala que tipRadiusForZoom). */
  tipRadius: number;
  showTurnArrows: boolean;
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
const ROUTE_TURN_ARROW_IMAGE = require('@/assets/images/icon-map-vector/route-turn-arrow.png');

const GLOW_PERIOD_MS = 1600;
const GLOW_TICK_MS = 80;
const STYLE_URL = MapboxStyles.TRAFFIC_NIGHT || MapboxStyles.DARK;

const toCoord = (p: LatLng): [number, number] => [p.longitude, p.latitude];

const DriverNavMapbox = forwardRef<DriverNavMapboxHandle, Props>(function DriverNavMapbox(
  {
    initialCenter,
    driverCoordinate,
    driverHeading,
    tilted,
    routeCoords,
    routeTurns,
    showRouteStartTip,
    showRouteEndTip,
    tipRadius,
    showTurnArrows,
    onUserGesture,
    onCameraChanged,
  },
  ref,
) {
  const cameraRef = useRef<any>(null);
  const animatedDriver = useAnimatedDriverMarker(driverCoordinate);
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

  const turnsGeo = useMemo(() => {
    if (!showTurnArrows || routeTurns.length === 0) return null;
    return {
      type: 'FeatureCollection' as const,
      features: routeTurns.map((t, i) => ({
        type: 'Feature' as const,
        id: `turn-${i}`,
        properties: { bearing: t.bearing },
        geometry: { type: 'Point' as const, coordinates: toCoord(t.coord) },
      })),
    };
  }, [showTurnArrows, routeTurns]);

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

  // tipRadius ~2–14 (metros en Google); en Mapbox CircleLayer es px → escalar un poco.
  const tipPx = Math.max(4, Math.min(22, tipRadius * 1.35));

  return (
    <Mapbox.MapView
      style={StyleSheet.absoluteFillObject}
      styleURL={STYLE_URL}
      logoEnabled={false}
      attributionEnabled={false}
      compassEnabled={false}
      scaleBarEnabled={false}
      pitchEnabled
      rotateEnabled
      onTouchStart={handleTouchStart}
      onCameraChanged={handleCameraChanged}
    >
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

      <Mapbox.Images
        images={{
          puck2d: DRIVER_LOCATION_PUCK_IMAGE,
          puck3d: DRIVER_PUCK_TILTED_IMAGE,
          ring2d: NAV_GLOW_RING_IMAGE,
          ring3d: NAV_GLOW_RING_TILTED_IMAGE,
          turnArrow: ROUTE_TURN_ARROW_IMAGE,
        }}
      />

      {routeGeoJson ? (
        <Mapbox.ShapeSource id="driver-nav-route" shape={routeGeoJson}>
          <Mapbox.LineLayer
            id="driver-nav-route-under"
            style={{
              lineColor: ROUTE_LINE_BLUE,
              lineWidth: 11,
              lineJoin: 'round',
              lineCap: 'round',
              lineOpacity: 0.95,
            }}
          />
          <Mapbox.LineLayer
            id="driver-nav-route-over"
            style={{
              lineColor: ROUTE_LINE_GREEN,
              lineWidth: 7,
              lineJoin: 'round',
              lineCap: 'round',
              lineOpacity: 1,
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {tipStartGeo ? (
        <Mapbox.ShapeSource id="driver-nav-tip-start" shape={tipStartGeo}>
          <Mapbox.CircleLayer
            id="driver-nav-tip-start-fill"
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

      {turnsGeo ? (
        <Mapbox.ShapeSource id="driver-nav-turns" shape={turnsGeo}>
          <Mapbox.SymbolLayer
            id="driver-nav-turns-layer"
            style={{
              iconImage: 'turnArrow',
              iconSize: 0.55,
              iconAllowOverlap: true,
              iconIgnorePlacement: true,
              iconRotate: ['get', 'bearing'],
              iconRotationAlignment: 'map',
              iconPitchAlignment: 'map',
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {puckCoord ? (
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
            style={{
              iconImage: tilted ? 'ring3d' : 'ring2d',
              iconSize: tilted ? 1.15 : 0.95,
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
            style={{
              iconImage: tilted ? 'puck3d' : 'puck2d',
              iconSize: tilted ? 1.05 : 0.85,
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
