import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Linking,
  Platform,
  AppState,
  BackHandler,
} from 'react-native';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../utils/supabase';

const FALLBACK_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.budiutomo.aktivitasku';
const PLAY_STORE_MARKET_URI = 'market://details?id=com.budiutomo.aktivitasku';

interface VersionConfigRow {
  latest_version: string;
  min_required_version: string;
  force_update: boolean;
  play_store_url: string;
  release_notes?: string | null;
}

function parseSemver(v: string): [number, number, number] {
  const parts = String(v || '0.0.0')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n.replace(/\D/g, ''), 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export function getInstalledAppVersion(): string {
  return String(Constants.expoConfig?.version || '1.2.0').trim();
}

export function ForceUpdateGate() {
  const [config, setConfig] = useState<VersionConfigRow | null>(null);
  const [visible, setVisible] = useState(false);
  const [isMandatory, setIsMandatory] = useState(false);
  const [dismissedOptional, setDismissedOptional] = useState(false);
  const [checking, setChecking] = useState(false);
  const appStateRef = useRef(AppState.currentState);

  const installedVersion = getInstalledAppVersion();

  const checkVersion = useCallback(async () => {
    if (Platform.OS === 'web') return;
    setChecking(true);
    try {
      const { data, error } = await supabase
        .from('app_version_config')
        .select('latest_version, min_required_version, force_update, play_store_url, release_notes')
        .eq('id', 1)
        .maybeSingle();

      if (error || !data) return;

      const belowMin = compareSemver(installedVersion, data.min_required_version || '1.0.0') < 0;
      const belowLatest = compareSemver(installedVersion, data.latest_version || '1.0.0') < 0;
      const mustForce = Boolean(data.force_update && (belowMin || belowLatest));

      setConfig(data);

      if (mustForce || belowMin) {
        setIsMandatory(true);
        setVisible(true);
      } else if (belowLatest && !dismissedOptional) {
        setIsMandatory(false);
        setVisible(true);
      } else {
        setIsMandatory(false);
        setVisible(false);
      }
    } catch (err) {
      console.warn('Version check skipped:', err);
    } finally {
      setChecking(false);
    }
  }, [installedVersion, dismissedOptional]);

  useEffect(() => {
    checkVersion();

    const sub = AppState.addEventListener('change', (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        checkVersion();
      }
      appStateRef.current = nextState;
    });

    const channel = supabase
      .channel('app_version_config_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_version_config' },
        () => {
          checkVersion();
        }
      )
      .subscribe();

    return () => {
      sub.remove();
      supabase.removeChannel(channel);
    };
  }, [checkVersion]);

  useEffect(() => {
    if (!visible || !isMandatory) return;
    const onBackPress = () => true; // Prevent bypassing forced Play Store update via hardware Back
    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => subscription.remove();
  }, [visible, isMandatory]);

  const handleOpenPlayStore = async () => {
    const webUrl = config?.play_store_url || FALLBACK_PLAY_STORE_URL;
    try {
      if (Platform.OS === 'android') {
        const canMarket = await Linking.canOpenURL(PLAY_STORE_MARKET_URI);
        if (canMarket) {
          await Linking.openURL(PLAY_STORE_MARKET_URI);
          return;
        }
      }
      await Linking.openURL(webUrl);
    } catch {
      await Linking.openURL(webUrl).catch(() => {});
    }
  };

  if (!visible || !config) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isMandatory) {
          setDismissedOptional(true);
          setVisible(false);
        }
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={[styles.banner, { backgroundColor: '#2563EB' }]}>
            <View style={styles.iconCircle}>
              <Ionicons name="cloud-download" size={34} color="#2563EB" />
            </View>
            <Text style={styles.title}>
              {isMandatory ? 'Pembaruan Wajib Tersedia!' : 'Versi Terbaru Tersedia'}
            </Text>
            <Text style={styles.versionTag}>
              Versi Anda v{installedVersion} → Play Store v{config.latest_version}
            </Text>
          </View>

          <View style={styles.body}>
            <Text style={styles.desc}>
              {isMandatory
                ? 'Demi keamanan dan fitur terbaru, silakan perbarui aplikasi AKTIVITAS.KU melalui Google Play Store sebelum melanjutkan.'
                : 'Versi terbaru AKTIVITAS.KU sudah tersedia di Google Play Store dengan berbagai perbaikan dan fitur baru.'}
            </Text>

            {!!config.release_notes && (
              <View style={styles.notesBox}>
                <Text style={styles.notesTitle}>Yang Baru:</Text>
                <Text style={styles.notesText}>{config.release_notes}</Text>
              </View>
            )}

            <TouchableOpacity style={styles.primaryBtn} onPress={handleOpenPlayStore} activeOpacity={0.85}>
              <Ionicons name="logo-google-playstore" size={20} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Update di Google Play Store</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => {
                if (isMandatory) {
                  checkVersion();
                } else {
                  setDismissedOptional(true);
                  setVisible(false);
                }
              }}
              disabled={checking}
            >
              <Text style={styles.secondaryBtnText}>
                {isMandatory ? (checking ? 'Memeriksa...' : 'Sudah Update? Periksa Ulang') : 'Nanti Saja'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    overflow: 'hidden',
    elevation: 16,
  },
  banner: {
    paddingVertical: 24,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  iconCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  versionTag: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '700',
    color: '#DBEAFE',
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  body: {
    padding: 20,
  },
  desc: {
    fontSize: 14,
    lineHeight: 20,
    color: '#334155',
    textAlign: 'center',
    marginBottom: 14,
  },
  notesBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 16,
  },
  notesTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 4,
  },
  notesText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#475569',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    paddingVertical: 14,
    borderRadius: 14,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryBtn: {
    marginTop: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
});
