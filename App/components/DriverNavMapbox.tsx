/**
 * Mapa Navigation SDK del conductor.
 * Puck 2D PNG (bearingImage) + Mapbox Standard (lightPreset del perfil).
 */
import React, {
  createElement,
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { StyleSheet, View } from 'react-native';
import Mapbox, { MapboxStyles, IS_MAPBOX_NATIVE_AVAILABLE } from '@/config/MapboxConfig';
import {
  IS_MAPBOX_NAVIGATION_AVAILABLE,
  NAVIGATION_MAP_VIEW_IMPL,
  NavigationViewport,
} from '@/config/MapboxNavigationConfig';
import { useMapLightPreset } from '@/hooks/useMapLightPreset';
import { DEFAULT_MAP_LIGHT_PRESET } from '@/common/utils/mapLightPreset';

/**
 * Flecha 2D (arrow.png → centrada, -45° punta arriba, 128px).
 * Scale moderado: el PNG original 512px + scale alto salía inmenso.
 */
const DRIVER_PUCK_IMAGE = require('@/assets/images/icon-map-vector/location-arrow-nav.png');
const SDK_PUCK_IMAGE_NAME = 'tmas-nav-puck';
const SDK_PUCK_SCALE = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14,
  1.05,
  16,
  1.35,
  18,
  1.75,
  19.5,
  2.1,
] as any;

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

const SDK_ROUTE_LINE_STYLE = {
  color: ROUTE_LINE_GREEN,
  casingColor: ROUTE_LINE_BLUE,
  alternativeColor: 'rgba(0,229,255,0.45)',
  traveledColor: 'rgba(0,230,118,0.25)',
};

/** Mapbox Standard (docs): edificios 3D + lightPreset day/dawn/dusk/night. */
const STYLE_URL =
  typeof MapboxStyles.STANDARD === 'string'
    ? MapboxStyles.STANDARD
    : 'mapbox://styles/mapbox/standard';
/** Standard usa slots (bottom/middle/top), no `road-label` de dark-v11. */
const LAYER_SLOT_MIDDLE = 'middle';
/** Preview de ruta: slot top para que el verde no quede oscuro bajo edificios/calles. */
const LAYER_SLOT_TOP = 'top';
/** Límites de zoom (gesto + botones). */
const MAP_MIN_ZOOM = 14;
const MAP_MAX_ZOOM = 19.5;
const USE_NAV_MAP_IMPL =
  IS_MAPBOX_NAVIGATION_AVAILABLE && typeof NAVIGATION_MAP_VIEW_IMPL === 'string';
const StyleImport = (Mapbox as any).StyleImport;

const toCoord = (p: LatLng): [number, number] => [p.longitude, p.latitude];

const DriverNavMapbox = forwardRef<DriverNavMapboxHandle, Props>(function DriverNavMapbox(
  {
    initialCenter,
    driverCoordinate: _driverCoordinate,
    driverHeading: _driverHeading,
    tilted: _tilted,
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
  const sdkGuidance = sdkNavigationActive && USE_NAV_MAP_IMPL;
  const { preset: lightPreset } = useMapLightPreset();
  const activeLightPreset = lightPreset || DEFAULT_MAP_LIGHT_PRESET;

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

  /** Radio en px de pantalla (viewport); no crece al alejar como con pitch=map. */
  const tipPx = Math.max(4, Math.min(10, tipRadius));
  const ViewportComp = NavigationViewport;

  return (
    <Mapbox.MapView
      style={StyleSheet.absoluteFillObject}
      styleURL={STYLE_URL}
      {...(USE_NAV_MAP_IMPL ? { mapViewImpl: NAVIGATION_MAP_VIEW_IMPL as string } : {})}
      logoEnabled={false}
      attributionEnabled={false}
      compassEnabled={false}
      scaleBarEnabled={false}
      pitchEnabled
      rotateEnabled
      onTouchStart={handleTouchStart}
      onCameraChanged={handleCameraChanged}
    >
      {StyleImport
        ? createElement(StyleImport, {
            id: 'basemap',
            existing: true,
            config: {
              lightPreset: activeLightPreset,
              show3dObjects: 'true',
              show3dBuildings: 'true',
              showPointOfInterestLabels: 'true',
              showRoadLabels: 'true',
              showPlaceLabels: 'true',
            },
          })
        : null}

      <Mapbox.Camera
        ref={cameraRef}
        minZoomLevel={MAP_MIN_ZOOM}
        maxZoomLevel={MAP_MAX_ZOOM}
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
          [SDK_PUCK_IMAGE_NAME]: DRIVER_PUCK_IMAGE,
        }}
      />

      {/* Navegar: flecha custom. Fuera: puck default del SDK (punto “dónde estoy”). */}
      {USE_NAV_MAP_IMPL && ViewportComp
        ? createElement(ViewportComp, {
            padding:
              viewportPadding || {
                top: 120,
                bottom: 280,
                left: 24,
                right: 24,
              },
            routeLineStyle: SDK_ROUTE_LINE_STYLE,
            puck: sdkGuidance
              ? {
                  bearingImage: SDK_PUCK_IMAGE_NAME,
                  scale: SDK_PUCK_SCALE,
                }
              : undefined,
          })
        : null}

      {/* Standard ya trae edificios 3D; no hace falta FillExtrusionLayer propio. */}

      {/* Fuera de guía: mismos colores que Navegar (verde + casing cyan), slot top. */}
      {!sdkGuidance && routeGeoJson ? (
        <Mapbox.ShapeSource id="driver-nav-route" shape={routeGeoJson}>
          <Mapbox.LineLayer
            id="driver-nav-route-under"
            slot={LAYER_SLOT_TOP}
            style={{
              lineColor: ROUTE_LINE_BLUE,
              lineWidth: 12,
              lineJoin: 'round',
              lineCap: 'round',
              lineOpacity: 1,
              lineEmissiveStrength: 1,
            }}
          />
          <Mapbox.LineLayer
            id="driver-nav-route-over"
            slot={LAYER_SLOT_TOP}
            style={{
              lineColor: ROUTE_LINE_GREEN,
              lineWidth: 8,
              lineJoin: 'round',
              lineCap: 'round',
              lineOpacity: 1,
              lineEmissiveStrength: 1,
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {tipStartGeo ? (
        <Mapbox.ShapeSource id="driver-nav-tip-start" shape={tipStartGeo}>
          <Mapbox.CircleLayer
            id="driver-nav-tip-start-fill"
            slot={LAYER_SLOT_MIDDLE}
            style={{
              circleRadius: tipPx,
              circleColor: TIP_START_FILL,
              circleStrokeWidth: 2,
              circleStrokeColor: TIP_STROKE,
              circlePitchAlignment: 'viewport',
              circlePitchScale: 'viewport',
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

      {tipEndGeo ? (
        <Mapbox.ShapeSource id="driver-nav-tip-end" shape={tipEndGeo}>
          <Mapbox.CircleLayer
            id="driver-nav-tip-end-fill"
            slot={LAYER_SLOT_MIDDLE}
            style={{
              circleRadius: tipPx,
              circleColor: TIP_END_FILL,
              circleStrokeWidth: 2,
              circleStrokeColor: TIP_END_STROKE,
              circlePitchAlignment: 'viewport',
              circlePitchScale: 'viewport',
            }}
          />
        </Mapbox.ShapeSource>
      ) : null}

    </Mapbox.MapView>
  );
});

const styles = StyleSheet.create({
  fallback: { backgroundColor: '#0B1220' },
});

export default DriverNavMapbox;
