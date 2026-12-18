import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GoogleMapTheme } from '@/config/googleMapsDarkStyle';

export type MapLightPreset = 'dawn' | 'day' | 'dusk' | 'night';

export const MAP_LIGHT_PRESET_KEY = 'tmasplus_map_light_preset';
export const DEFAULT_MAP_LIGHT_PRESET: MapLightPreset = 'day';

export const MAP_LIGHT_PRESET_OPTIONS: {
  id: MapLightPreset;
  title: string;
  subtitle: string;
  icon: 'sunny-outline' | 'partly-sunny-outline' | 'cloudy-night-outline' | 'moon-outline';
  /** Colores de preview (cielo → suelo). */
  swatch: [string, string, string];
}[] = [
  {
    id: 'dawn',
    title: 'Amanecer',
    subtitle: 'Luz suave al empezar el día',
    icon: 'partly-sunny-outline',
    swatch: ['#F6C28B', '#E8A06A', '#7A9EB5'],
  },
  {
    id: 'day',
    title: 'Día',
    subtitle: 'Iluminación solar clara',
    icon: 'sunny-outline',
    swatch: ['#87CEEB', '#F2F5F7', '#A8C5A0'],
  },
  {
    id: 'dusk',
    title: 'Atardecer',
    subtitle: 'Tonos cálidos de tarde',
    icon: 'cloudy-night-outline',
    swatch: ['#E07A5F', '#3D405B', '#2A2D3E'],
  },
  {
    id: 'night',
    title: 'Noche',
    subtitle: 'Mapa oscuro para conducir de noche',
    icon: 'moon-outline',
    swatch: ['#0B1220', '#1A3040', '#0E1A24'],
  },
];

export const isMapLightPreset = (v: unknown): v is MapLightPreset =>
  v === 'dawn' || v === 'day' || v === 'dusk' || v === 'night';

/** Go usa Google Maps: day/dawn → claro, dusk/night → oscuro. */
export const mapLightPresetToGoogleTheme = (preset: MapLightPreset): GoogleMapTheme =>
  preset === 'night' || preset === 'dusk' ? 'dark' : 'light';

export async function loadMapLightPreset(): Promise<MapLightPreset> {
  try {
    const raw = await AsyncStorage.getItem(MAP_LIGHT_PRESET_KEY);
    if (isMapLightPreset(raw)) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_MAP_LIGHT_PRESET;
}

export async function saveMapLightPreset(preset: MapLightPreset): Promise<void> {
  await AsyncStorage.setItem(MAP_LIGHT_PRESET_KEY, preset);
}
