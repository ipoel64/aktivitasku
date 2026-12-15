import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../utils/supabase';
import { clearUserCache, getUserStudentProfile } from '../utils/userCache';
import {
  resolveParentLoginIdentifier,
  generateParentVirtualEmail,
} from '../utils/authResolver';

export default function ParentLoginScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Registration / Activation fields
  const [parentName, setParentName] = useState('');
  const [childNisn, setChildNisn] = useState('');
  const [relation, setRelation] = useState<'Ayah' | 'Ibu' | 'Wali'>('Wali');
  const [phone, setPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleParentSignIn() {
    if (!identifier.trim() || !password.trim()) {
      Alert.alert('Perhatian', 'Masukkan Email atau NISN Anak dan Kata Sandi.');
      return;
    }

    setLoading(true);
    try {
      clearUserCache();
      const resolvedEmail = await resolveParentLoginIdentifier(identifier);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: resolvedEmail,
        password: password.trim(),
      });

      if (error) {
        setLoading(false);
        Alert.alert(
          'Gagal Masuk',
          error.message.toLowerCase().includes('invalid login')
            ? 'Email/NISN Anak atau kata sandi salah. Jika belum memiliki akun, silakan gunakan tab Aktivasi Akun.'
            : error.message
        );
        return;
      }

      if (!data.user) {
        setLoading(false);
        Alert.alert('Gagal Masuk', 'Akun tidak ditemukan.');
        return;
      }

      const { data: uRow } = await supabase
        .from('users')
        .select('role, is_active')
        .eq('id', data.user.id)
        .maybeSingle();

      const role = String(uRow?.role || data.user.user_metadata?.role || '').toLowerCase();
      if (uRow?.is_active === false) {
        await supabase.auth.signOut();
        setLoading(false);
        Alert.alert('Akun Nonaktif', 'Akun orang tua Anda sedang dinonaktifkan oleh sekolah.');
        return;
      }

      if (role !== 'ortu') {
        await supabase.auth.signOut();
        clearUserCache();
        setLoading(false);
        Alert.alert(
          'Bukan Akun Orang Tua',
          'Akun ini terdaftar sebagai Siswa/Guru. Silakan masuk melalui menu Login Siswa atau Portal Web.'
        );
        return;
      }

      await getUserStudentProfile(true);
      setLoading(false);
      router.replace('/parent');
    } catch (err: any) {
      setLoading(false);
      Alert.alert('Kesalahan', err?.message || 'Gagal masuk ke portal orang tua.');
    }
  }

  async function handleParentRegister() {
    const cleanNisn = childNisn.replace(/\D/g, '');
    if (!parentName.trim()) {
      Alert.alert('Perhatian', 'Silakan isi Nama Lengkap Orang Tua / Wali.');
      return;
    }
    if (cleanNisn.length < 4) {
      Alert.alert('Perhatian', 'Silakan isi NISN anak yang valid.');
      return;
    }
    if (regPassword.trim().length < 6) {
      Alert.alert('Perhatian', 'Kata sandi minimal 6 karakter.');
      return;
    }

    setLoading(true);
    try {
      // 1. Verifikasi NISN anak terdaftar di students
      const { data: childRow } = await supabase
        .from('students')
        .select('id, nisn, notes, user_profiles(full_name)')
        .eq('nisn', cleanNisn)
        .maybeSingle();

      if (!childRow?.id) {
        setLoading(false);
        Alert.alert(
          'NISN Anak Tidak Ditemukan',
          'Pastikan anak Anda sudah melengkapi NISN di aplikasi siswa atau terdaftar di sekolah.'
        );
        return;
      }

      const virtualEmail = generateParentVirtualEmail(cleanNisn);
      const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
        email: virtualEmail,
        password: regPassword.trim(),
        options: {
          data: {
            full_name: parentName.trim(),
            role: 'ortu',
          },
        },
      });

      if (signUpErr) {
        setLoading(false);
        if (signUpErr.message.toLowerCase().includes('already')) {
          Alert.alert(
            'Akun Sudah Terdaftar',
            `Akun orang tua untuk NISN ${cleanNisn} sudah pernah dibuat (${virtualEmail}). Silakan masuk di tab Masuk Orang Tua.`
          );
          setIdentifier(cleanNisn);
          setMode('login');
        } else {
          Alert.alert('Gagal Aktivasi', signUpErr.message);
        }
        return;
      }

      const newUserId = signUpData.user?.id;
      if (newUserId) {
        await supabase.from('users').upsert({
          id: newUserId,
          email: virtualEmail,
          role: 'ortu',
          is_active: true,
        });

        const { data: prof } = await supabase
          .from('user_profiles')
          .upsert(
            {
              user_id: newUserId,
              full_name: parentName.trim(),
              phone: phone.trim() || null,
            },
            { onConflict: 'user_id' }
          )
          .select('id')
          .single();

        if (prof?.id) {
          let childKelas = '';
          try {
            childKelas = JSON.parse(childRow.notes || '{}').kelas || '';
          } catch {}

          const { data: pRow } = await supabase
            .from('parents')
            .insert({
              profile_id: prof.id,
              relation,
              notes: JSON.stringify({
                child_nisn: cleanNisn,
                child_kelas: childKelas,
                updated_at: new Date().toISOString(),
              }),
            })
            .select('id')
            .single();

          if (pRow?.id) {
            await supabase.from('parent_student').insert({
              parent_id: pRow.id,
              student_id: childRow.id,
            });
          }
        }
      }

      // Sign in cleanly to establish active session
      await supabase.auth.signInWithPassword({
        email: virtualEmail,
        password: regPassword.trim(),
      });

      await getUserStudentProfile(true);
      setLoading(false);
      Alert.alert(
        'Aktivasi Berhasil ✓',
        `Selamat datang Bapak/Ibu ${parentName.trim()}. Akun berhasil ditautkan ke ${
          (childRow.user_profiles as any)?.full_name || 'Putra/Putri Anda'
        }.`,
        [{ text: 'Buka Pantauan', onPress: () => router.replace('/parent') }]
      );
    } catch (err: any) {
      setLoading(false);
      Alert.alert('Kesalahan', err?.message || 'Gagal mengaktivasi akun orang tua.');
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor="#b45309" />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color="#ffffff" />
          <Text style={styles.backText}>Kembali</Text>
        </TouchableOpacity>

        <View style={styles.heroBox}>
          <View style={styles.iconCircle}>
            <Ionicons name="people" size={34} color="#d97706" />
          </View>
          <Text style={styles.title}>Portal Orang Tua / Wali</Text>
          <Text style={styles.subtitle}>
            Pantau pembiasaan 7 KAIH, kehadiran, dan jadwal pelajaran putra/putri Anda secara real-time (Mode Hanya Lihat).
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabBtn, mode === 'login' && styles.tabBtnActive]}
              onPress={() => setMode('login')}
            >
              <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>
                Masuk Orang Tua
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabBtn, mode === 'register' && styles.tabBtnActive]}
              onPress={() => setMode('register')}
            >
              <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>
                Aktivasi Akun
              </Text>
            </TouchableOpacity>
          </View>

          {mode === 'login' ? (
            <View style={styles.form}>
              <Text style={styles.label}>Email atau NISN Anak</Text>
              <TextInput
                style={styles.input}
                placeholder="Contoh: 0081234567 atau email orang tua"
                placeholderTextColor="#94a3b8"
                autoCapitalize="none"
                value={identifier}
                onChangeText={setIdentifier}
              />

              <Text style={styles.label}>Kata Sandi</Text>
              <View style={styles.passRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0, borderWidth: 0 }]}
                  placeholder="Masukkan kata sandi"
                  placeholderTextColor="#94a3b8"
                  secureTextEntry={!showPass}
                  value={password}
                  onChangeText={setPassword}
                />
                <TouchableOpacity onPress={() => setShowPass(!showPass)} style={{ padding: 10 }}>
                  <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={20} color="#64748b" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleParentSignIn}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.submitText}>Masuk & Pantau Anak</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={styles.label}>Nama Lengkap Orang Tua / Wali *</Text>
              <TextInput
                style={styles.input}
                placeholder="Nama Ayah / Ibu / Wali"
                placeholderTextColor="#94a3b8"
                value={parentName}
                onChangeText={setParentName}
              />

              <Text style={styles.label}>Hubungan Keluarga</Text>
              <View style={styles.relRow}>
                {(['Ayah', 'Ibu', 'Wali'] as const).map((rel) => (
                  <TouchableOpacity
                    key={rel}
                    style={[styles.relChip, relation === rel && styles.relChipActive]}
                    onPress={() => setRelation(rel)}
                  >
                    <Text style={[styles.relText, relation === rel && styles.relTextActive]}>
                      {rel}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>NISN Putra / Putri *</Text>
              <TextInput
                style={styles.input}
                placeholder="Masukkan NISN siswa yang terdaftar"
                placeholderTextColor="#94a3b8"
                keyboardType="numeric"
                value={childNisn}
                onChangeText={setChildNisn}
              />

              <Text style={styles.label}>No. HP / WhatsApp (Opsional)</Text>
              <TextInput
                style={styles.input}
                placeholder="08xxxxxxxxxx"
                placeholderTextColor="#94a3b8"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />

              <Text style={styles.label}>Buat Kata Sandi Baru (min. 6 karakter) *</Text>
              <TextInput
                style={styles.input}
                placeholder="Minimal 6 karakter"
                placeholderTextColor="#94a3b8"
                secureTextEntry
                value={regPassword}
                onChangeText={setRegPassword}
              />

              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleParentRegister}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.submitText}>Aktifkan Akun Orang Tua</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#d97706' },
  scrollContent: {
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 14 : 54,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    marginBottom: 18,
  },
  backText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  heroBox: { alignItems: 'center', marginBottom: 22 },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    elevation: 6,
  },
  title: { color: '#ffffff', fontSize: 22, fontWeight: '900', textAlign: 'center' },
  subtitle: {
    color: '#fef3c7',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 18,
    elevation: 10,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 14,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#ffffff', elevation: 2 },
  tabText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  tabTextActive: { color: '#b45309' },
  form: { gap: 4 },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4, marginTop: 6 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0f172a',
    marginBottom: 6,
  },
  passRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    marginBottom: 10,
  },
  relRow: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  relChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  relChipActive: { backgroundColor: '#fef3c7', borderColor: '#d97706' },
  relText: { fontSize: 12.5, fontWeight: '700', color: '#64748b' },
  relTextActive: { color: '#b45309' },
  submitBtn: {
    marginTop: 12,
    backgroundColor: '#d97706',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    elevation: 3,
  },
  submitText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
});
