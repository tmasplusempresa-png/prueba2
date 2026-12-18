import React, { useCallback } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderTopPadding } from '@/hooks/useHeaderTopPadding';
import { useMapLightPreset } from '@/hooks/useMapLightPreset';
import {
  MAP_LIGHT_PRESET_OPTIONS,
  type MapLightPreset,
} from '@/common/utils/mapLightPreset';

type Props = NativeStackScreenProps<any>;

const BG_IMAGE = require('../../assets/images/bg.png');

const THEME = {
  darkBg: '#051A26',
  cyan: '#00E5FF',
  text: '#FFFFFF',
  muted: '#8aa1b1',
  glass: 'rgba(10, 46, 61, 0.56)',
  glassBorder: 'rgba(0, 229, 255, 0.22)',
  selectedBorder: 'rgba(0, 229, 255, 0.85)',
};

const MapStyleSettingsScreen: React.FC<Props> = ({ navigation }) => {
  const headerTopPadding = useHeaderTopPadding(8, 58);
  const { preset, setPreset } = useMapLightPreset();

  const onSelect = useCallback(
    (id: MapLightPreset) => {
      void setPreset(id);
    },
    [setPreset],
  );

  return (
    <View style={styles.root}>
      <Image source={BG_IMAGE} style={styles.bgImage} resizeMode="cover" />
      <View pointerEvents="none" style={styles.bgOverlay} />

      <View style={[styles.header, { paddingTop: headerTopPadding }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.85}
        >
          <Ionicons name="arrow-back" size={18} color={THEME.cyan} />
        </TouchableOpacity>
        <View style={styles.headerTitles}>
          <Text style={styles.eyebrow}>CONDUCTOR</Text>
          <Text style={styles.title}>Estilo del mapa</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.lead}>
          Elige cómo se ve el mapa en Go y en Navegación. Por defecto es Día.
        </Text>

        <View style={styles.list}>
          {MAP_LIGHT_PRESET_OPTIONS.map((opt) => {
            const selected = preset === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                style={[styles.card, selected && styles.cardSelected]}
                onPress={() => onSelect(opt.id)}
                activeOpacity={0.88}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
              >
                <LinearGradient
                  colors={opt.swatch}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.swatch}
                >
                  <View style={styles.swatchIconWrap}>
                    <Ionicons name={opt.icon} size={22} color="#fff" />
                  </View>
                </LinearGradient>

                <View style={styles.cardBody}>
                  <Text style={styles.cardTitle}>{opt.title}</Text>
                  <Text style={styles.cardSub}>{opt.subtitle}</Text>
                  {opt.id === 'day' ? (
                    <Text style={styles.defaultHint}>Recomendado · valor inicial</Text>
                  ) : null}
                </View>

                <View style={[styles.check, selected && styles.checkOn]}>
                  {selected ? (
                    <Ionicons name="checkmark" size={16} color={THEME.darkBg} />
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={18} color={THEME.cyan} />
          <Text style={styles.noteText}>
            Este estilo se aplica en Go y en Navegación. Si cambias la opción,
            el mapa se actualiza la próxima vez que abras esas pantallas.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.darkBg },
  bgImage: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  bgOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(5, 26, 38, 0.72)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.glass,
    borderWidth: 1,
    borderColor: THEME.glassBorder,
  },
  headerTitles: { flex: 1 },
  eyebrow: {
    color: THEME.cyan,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  title: {
    color: THEME.text,
    fontSize: 22,
    fontWeight: '700',
    marginTop: 2,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 40,
  },
  lead: {
    color: THEME.muted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  list: { gap: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 16,
    backgroundColor: THEME.glass,
    borderWidth: 1.5,
    borderColor: THEME.glassBorder,
  },
  cardSelected: {
    borderColor: THEME.selectedBorder,
    backgroundColor: 'rgba(0, 229, 255, 0.08)',
  },
  swatch: {
    width: 64,
    height: 64,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  swatchIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: { flex: 1, minWidth: 0 },
  cardTitle: {
    color: THEME.text,
    fontSize: 16,
    fontWeight: '700',
  },
  cardSub: {
    color: THEME.muted,
    fontSize: 13,
    marginTop: 3,
    lineHeight: 18,
  },
  defaultHint: {
    color: THEME.cyan,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: 'rgba(138, 161, 177, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: {
    backgroundColor: THEME.cyan,
    borderColor: THEME.cyan,
  },
  note: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 22,
    padding: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(10, 46, 61, 0.4)',
    borderWidth: 1,
    borderColor: THEME.glassBorder,
  },
  noteText: {
    flex: 1,
    color: THEME.muted,
    fontSize: 13,
    lineHeight: 18,
  },
});

export default MapStyleSettingsScreen;
