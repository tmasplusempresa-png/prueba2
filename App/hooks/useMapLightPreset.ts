import { useCallback, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import {
  DEFAULT_MAP_LIGHT_PRESET,
  loadMapLightPreset,
  mapLightPresetToGoogleTheme,
  saveMapLightPreset,
  type MapLightPreset,
} from '@/common/utils/mapLightPreset';

/**
 * Preferencia de iluminación del mapa (Mapbox Standard lightPreset).
 * Se comparte entre Go (aprox. claro/oscuro en Google) y Navegación (Mapbox).
 */
export function useMapLightPreset() {
  const [preset, setPresetState] = useState<MapLightPreset>(DEFAULT_MAP_LIGHT_PRESET);
  const [ready, setReady] = useState(false);

  const reload = useCallback(async () => {
    const next = await loadMapLightPreset();
    setPresetState(next);
    setReady(true);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') void reload();
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [reload]);

  const setPreset = useCallback(async (next: MapLightPreset) => {
    setPresetState(next);
    try {
      await saveMapLightPreset(next);
    } catch (e) {
      console.warn('[useMapLightPreset] save failed', e);
    }
  }, []);

  return {
    preset,
    ready,
    setPreset,
    reload,
    googleTheme: mapLightPresetToGoogleTheme(preset),
  };
}
