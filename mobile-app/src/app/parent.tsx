import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  Image,
  Alert,
  Platform,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../utils/supabase';
import { clearUserCache, getStudentAcademicInfo } from '../utils/userCache';
import {
  parseAndDeduplicateActivities,
  getDayProgress,
  getTodayAndTomorrowDates,
  compareByStartTime,
  getBaseDescription,
  ParsedActivity,
} from '../utils/kaihPlanUtils';
import {
  DAY_NAMES_ID,
  ClassScheduleRow,
  ClassDailyPrepRow,
  fetchClassScheduleAndPrep,
  getIsoWeekday,
  summarizeDailyPreparation,
} from '../utils/scheduleReminders';

export default function ParentPortalScreen() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [parentName, setParentName] = useState('Orang Tua / Wali');
  const [children, setChildren] = useState<any[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [activities, setActivities] = useState<ParsedActivity[]>([]);
  const [schedules, setSchedules] = useState<ClassScheduleRow[]>([]);
  const [preparations, setPreparations] = useState<ClassDailyPrepRow[]>([]);
  const [activeTab, setActiveTab] = useState<'activities' | 'recap' | 'schedule' | 'profile'>('activities');
  const [selectedDay, setSelectedDay] = useState<number>(() => {
    const d = getIsoWeekday();
    return d === 7 ? 1 : d;
  });

  const loadParentData = useCallback(async () => {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const user = authData?.user;
      if (!user) {
        router.replace('/');
        return;
      }

      const { data: uRow } = await supabase
        .from('users')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();

      if (uRow?.role && uRow.role !== 'ortu') {
        router.replace('/(tabs)');
        return;
      }

      const { data: pProf } = await supabase
        .from('user_profiles')
        .select('id, full_name, phone')
        .eq('user_id', user.id)
        .maybeSingle();

      if (pProf?.full_name) setParentName(pProf.full_name);

      let linkedStudents: any[] = [];
      if (pProf?.id) {
        const { data: parentRow } = await supabase
          .from('parents')
          .select('id, relation, occupation, notes')
          .eq('profile_id', pProf.id)
          .maybeSingle();

        if (parentRow?.id) {
          const { data: links } = await supabase
            .from('parent_student')
            .select(
              'students(id, nisn, nis, education_level, hobbies, aspiration, talents, extracurriculars, notes, user_profiles(full_name, photo_url, phone, address))'
            )
            .eq('parent_id', parentRow.id);

          linkedStudents = (links || [])
            .map((l: any) => (Array.isArray(l.students) ? l.students[0] : l.students))
            .filter(Boolean);
        }

        if (linkedStudents.length === 0) {
          let pNotes: any = {};
          try {
            if (parentRow?.notes) {
              pNotes = typeof parentRow.notes === 'string' ? JSON.parse(parentRow.notes) : parentRow.notes;
            }
          } catch {}
          const emailMatch = String(user.email || '').match(/^ortu\.(\d+)@/i);
          const fallbackNisn = pNotes.child_nisn || (emailMatch ? emailMatch[1] : '');
          if (fallbackNisn) {
            const { data: stFallback } = await supabase
              .from('students')
              .select(
                'id, nisn, nis, education_level, hobbies, aspiration, talents, extracurriculars, notes, user_profiles(full_name, photo_url, phone, address)'
              )
              .eq('nisn', fallbackNisn)
              .maybeSingle();
            if (stFallback) linkedStudents = [stFallback];
          }
        }
      }

      setChildren(linkedStudents);
      if (linkedStudents.length > 0) {
        setSelectedChildId((prev) =>
          linkedStudents.some((c) => c.id === prev) ? prev : linkedStudents[0].id
        );
      }
    } catch (err) {
      console.error('Parent portal load error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadParentData();
  }, [loadParentData]);

  const selectedChild = children.find((c) => c.id === selectedChildId) || children[0] || null;
  const childProfile = selectedChild?.user_profiles;
  const childAcademic = getStudentAcademicInfo(selectedChild, childProfile);

  useEffect(() => {
    if (!selectedChild?.id) return;
    let active = true;

    const loadChildActivitiesAndSchedule = async () => {
      try {
        const { data: actData } = await supabase
          .from('activities')
          .select('*, evaluations(rating, comment)')
          .eq('student_id', selectedChild.id)
          .order('created_at', { ascending: false })
          .limit(80);

        if (active && actData) {
          const parsed = parseAndDeduplicateActivities(actData);
          const sorted = [...parsed].sort((a, b) => {
            const dateA = a.activity_date || (a.created_at ? String(a.created_at).split('T')[0] : '1970-01-01');
            const dateB = b.activity_date || (b.created_at ? String(b.created_at).split('T')[0] : '1970-01-01');
            if (dateA !== dateB) return dateB.localeCompare(dateA);
            return compareByStartTime(a, b);
          });
          setActivities(sorted);
        }

        if (childAcademic.kelas) {
          const res = await fetchClassScheduleAndPrep(childAcademic.kelas);
          if (active) {
            setSchedules(res.schedules);
            setPreparations(res.preparations);
          }
        } else if (active) {
          setSchedules([]);
          setPreparations([]);
        }
      } catch (err) {
        console.warn('Error loading child details:', err);
      }
    };

    loadChildActivitiesAndSchedule();
    return () => {
      active = false;
    };
  }, [selectedChild?.id, childAcademic.kelas]);

  const handleLogout = () => {
    Alert.alert('Keluar Akun Orang Tua', 'Apakah Anda yakin ingin keluar dari Portal Orang Tua?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Keluar',
        style: 'destructive',
        onPress: async () => {
          clearUserCache();
          await supabase.auth.signOut();
          router.replace('/');
        },
      },
    ]);
  };

  const { todayStr } = getTodayAndTomorrowDates();
  const todayProgress = getDayProgress(activities, todayStr);
  const pctToday =
    todayProgress.total > 0 ? Math.min(100, Math.round((todayProgress.done / todayProgress.total) * 100)) : 0;

  const dayLessons = schedules.filter((s) => s.day_of_week === selectedDay);
  const dayPrep = preparations.find((p) => p.day_of_week === selectedDay);
  const prepSummary = summarizeDailyPreparation(dayLessons, dayPrep);

  if (loading) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator size="large" color="#d97706" />
        <Text style={{ marginTop: 10, color: '#64748b', fontSize: 13 }}>
          Memuat Portal Pantau Orang Tua...
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#b45309" />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={{ flex: 1 }}>
            <View style={styles.readOnlyBadge}>
              <Ionicons name="eye-outline" size={12} color="#b45309" />
              <Text style={styles.readOnlyText}>Mode Pantau Orang Tua (Hanya Lihat)</Text>
            </View>
            <Text style={styles.parentGreeting} numberOfLines={1}>
              {parentName}
            </Text>
          </View>
          <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
            <Ionicons name="log-out-outline" size={18} color="#ffffff" />
          </TouchableOpacity>
        </View>

        {selectedChild && (
          <View style={styles.childBanner}>
            {childProfile?.photo_url ? (
              <Image source={{ uri: childProfile.photo_url }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarText}>{(childProfile?.full_name || 'S')[0]}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.childName}>{childProfile?.full_name || 'Putra/Putri'}</Text>
              <Text style={styles.childClass}>{childAcademic.badgeLabel}</Text>
              <Text style={styles.childNisn}>NISN: {selectedChild.nisn || '-'}</Text>
            </View>
          </View>
        )}

        {children.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
            {children.map((c) => (
              <TouchableOpacity
                key={c.id}
                onPress={() => setSelectedChildId(c.id)}
                style={[styles.childSwitchChip, selectedChild?.id === c.id && styles.childSwitchChipActive]}
              >
                <Text
                  style={[
                    styles.childSwitchText,
                    selectedChild?.id === c.id && styles.childSwitchTextActive,
                  ]}
                >
                  {c.user_profiles?.full_name || c.nisn}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Tab Bar */}
      <View style={styles.tabBar}>
        {[
          { key: 'activities', label: 'Aktivitas', icon: 'checkbox-outline' },
          { key: 'recap', label: 'Rekap', icon: 'bar-chart-outline' },
          { key: 'schedule', label: 'Jadwal', icon: 'book-outline' },
          { key: 'profile', label: 'Biodata', icon: 'person-outline' },
        ].map((t) => {
          const active = activeTab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={[styles.tabItem, active && styles.tabItemActive]}
              onPress={() => setActiveTab(t.key as any)}
            >
              <Ionicons name={t.icon as any} size={16} color={active ? '#b45309' : '#64748b'} />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {!selectedChild ? (
        <View style={styles.centerBox}>
          <Ionicons name="people-outline" size={48} color="#94a3b8" />
          <Text style={styles.emptyTitle}>Belum Ada Data Anak Tertaut</Text>
          <Text style={styles.emptySub}>
            Hubungi Wali Kelas atau Admin Sekolah untuk menautkan akun Anda dengan NISN anak.
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadParentData();
              }}
              colors={['#d97706']}
            />
          }
        >
          {activeTab === 'activities' && (
            <>
              <View style={styles.progressCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={styles.cardTitle}>Realisasi 7 KAIH Hari Ini</Text>
                  <Text style={{ fontWeight: '800', color: '#059669', fontSize: 12 }}>
                    {todayProgress.done}/{todayProgress.total} ({pctToday}%)
                  </Text>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${pctToday}%` }]} />
                </View>
              </View>

              {activities.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptySub}>Belum ada aktivitas 7 KAIH anak yang tercatat.</Text>
                </View>
              ) : (
                activities.map((act) => {
                  const isReal = act.kaihStatus === 'REALISASI';
                  const evalObj = Array.isArray(act.evaluations) ? act.evaluations[0] : act.evaluations;
                  return (
                    <View key={act.id} style={styles.actCard}>
                      <View style={styles.actHeader}>
                        <Text style={styles.actCat}>{act.title}</Text>
                        <View style={[styles.statusPill, isReal ? styles.pillReal : styles.pillPlan]}>
                          <Text style={[styles.statusText, isReal ? styles.textReal : styles.textPlan]}>
                            {isReal ? '✅ Terealisasi' : '⏳ Rencana'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.actDesc}>{getBaseDescription(act.description)}</Text>
                      <View style={styles.actMetaRow}>
                        <Text style={styles.actMeta}>
                          📅 {act.activity_date || String(act.created_at || '').slice(0, 10)} • ⏰{' '}
                          {act.realizedTime || act.plannedTime || '-'}
                        </Text>
                        {evalObj?.rating && (
                          <Text style={styles.evalBadge}>⭐ Nilai Guru: {evalObj.rating}</Text>
                        )}
                      </View>
                      {!!evalObj?.comment && (
                        <Text style={styles.evalComment}>💬 Catatan Guru: "{evalObj.comment}"</Text>
                      )}
                    </View>
                  );
                })
              )}
            </>
          )}

          {activeTab === 'recap' && (
            <View style={styles.actCard}>
              <Text style={styles.cardTitle}>Ringkasan Pembiasaan Karakter</Text>
              <View style={styles.statGrid}>
                <View style={styles.statBox}>
                  <Text style={styles.statNum}>{activities.filter((a) => a.kaihStatus === 'REALISASI').length}</Text>
                  <Text style={styles.statLbl}>Total Terealisasi</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={[styles.statNum, { color: '#d97706' }]}>
                    {activities.filter((a) => a.kaihStatus === 'RENCANA').length}
                  </Text>
                  <Text style={styles.statLbl}>Rencana Menunggu</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={[styles.statNum, { color: '#2563eb' }]}>
                    {activities.filter((a) => Array.isArray(a.evaluations) ? a.evaluations.length > 0 : Boolean(a.evaluations)).length}
                  </Text>
                  <Text style={styles.statLbl}>Dinilai Guru</Text>
                </View>
              </View>
            </View>
          )}

          {activeTab === 'schedule' && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {[1, 2, 3, 4, 5, 6].map((d) => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setSelectedDay(d)}
                    style={[styles.dayChip, selectedDay === d && styles.dayChipActive]}
                  >
                    <Text style={[styles.dayChipText, selectedDay === d && styles.dayChipTextActive]}>
                      {DAY_NAMES_ID[d - 1]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.actCard}>
                <Text style={styles.cardTitle}>
                  Persiapan Sekolah ({DAY_NAMES_ID[selectedDay - 1]})
                </Text>
                <Text style={styles.prepLine}>👕 Seragam: {prepSummary.uniform || '-'}</Text>
                <Text style={styles.prepLine}>📚 Buku Wajib: {prepSummary.books || '-'}</Text>
                {!!prepSummary.extra && <Text style={styles.prepLine}>📌 Perlengkapan: {prepSummary.extra}</Text>}
              </View>

              <View style={styles.actCard}>
                <Text style={styles.cardTitle}>Tabel Pelajaran {childAcademic.kelas}</Text>
                {dayLessons.length === 0 ? (
                  <Text style={styles.emptySub}>Belum ada jadwal pelajaran di hari ini.</Text>
                ) : (
                  dayLessons.map((l) => (
                    <View key={l.id} style={styles.lessonRow}>
                      <Text style={styles.lessonTime}>
                        {l.start_time} - {l.end_time}
                      </Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.lessonName}>{l.subject_name}</Text>
                        <Text style={styles.lessonMeta}>
                          {l.teacher_name || 'Guru'} {l.books_required ? `• 📚 ${l.books_required}` : ''}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </>
          )}

          {activeTab === 'profile' && (
            <View style={styles.actCard}>
              <Text style={styles.cardTitle}>Biodata Siswa (Hanya Lihat)</Text>
              <Text style={styles.bioLine}>Nama Lengkap: {childProfile?.full_name || '-'}</Text>
              <Text style={styles.bioLine}>NISN: {selectedChild.nisn || '-'}</Text>
              <Text style={styles.bioLine}>Kelas & Jenjang: {childAcademic.badgeLabel}</Text>
              <Text style={styles.bioLine}>Jurusan: {childAcademic.jurusan || '-'}</Text>
              <Text style={styles.bioLine}>Cita-cita: {selectedChild.aspiration || '-'}</Text>
              <Text style={styles.bioLine}>Hobi: {selectedChild.hobbies || '-'}</Text>
              <Text style={styles.bioLine}>Alamat: {childProfile?.address || '-'}</Text>

              <TouchableOpacity onPress={handleLogout} style={styles.logoutFullBtn}>
                <Ionicons name="log-out-outline" size={16} color="#ffffff" />
                <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 13 }}>
                  Keluar dari Akun Orang Tua
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28 },
  header: {
    backgroundColor: '#d97706',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 10 : 50,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  readOnlyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fef3c7',
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 4,
  },
  readOnlyText: { color: '#b45309', fontSize: 10.5, fontWeight: '800' },
  parentGreeting: { color: '#ffffff', fontSize: 18, fontWeight: '900' },
  logoutBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  childBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 16,
    padding: 12,
  },
  avatar: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: '#ffffff' },
  avatarFallback: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: { color: '#d97706', fontWeight: '900', fontSize: 18 },
  childName: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  childClass: { color: '#fef3c7', fontSize: 12, fontWeight: '700', marginTop: 2 },
  childNisn: { color: '#fde68a', fontSize: 11, marginTop: 1 },
  childSwitchChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginRight: 8,
  },
  childSwitchChipActive: { backgroundColor: '#ffffff' },
  childSwitchText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  childSwitchTextActive: { color: '#b45309' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    marginHorizontal: 14,
    marginTop: 12,
    borderRadius: 16,
    padding: 4,
    elevation: 2,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  tabItemActive: { backgroundColor: '#fef3c7' },
  tabLabel: { fontSize: 11.5, fontWeight: '700', color: '#64748b' },
  tabLabelActive: { color: '#b45309' },
  body: { padding: 14, paddingBottom: 40, gap: 12 },
  progressCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 4 },
  progressTrack: { height: 9, backgroundColor: '#e2e8f0', borderRadius: 6, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#10b981', borderRadius: 6 },
  actCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  actHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actCat: { fontSize: 13.5, fontWeight: '800', color: '#0f172a', flex: 1 },
  statusPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  pillReal: { backgroundColor: '#dcfce7' },
  pillPlan: { backgroundColor: '#fef3c7' },
  statusText: { fontSize: 10.5, fontWeight: '800' },
  textReal: { color: '#15803d' },
  textPlan: { color: '#b45309' },
  actDesc: { fontSize: 12.5, color: '#334155', lineHeight: 18 },
  actMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  actMeta: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  evalBadge: { fontSize: 11, color: '#d97706', fontWeight: '800' },
  evalComment: {
    fontSize: 11.5,
    color: '#1e40af',
    backgroundColor: '#eff6ff',
    padding: 8,
    borderRadius: 10,
  },
  emptyCard: { backgroundColor: '#ffffff', borderRadius: 16, padding: 24, alignItems: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 10 },
  emptySub: { fontSize: 12.5, color: '#64748b', textAlign: 'center', marginTop: 4 },
  statGrid: { flexDirection: 'row', gap: 8, marginTop: 6 },
  statBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  statNum: { fontSize: 20, fontWeight: '900', color: '#059669' },
  statLbl: { fontSize: 10.5, color: '#64748b', fontWeight: '700', textAlign: 'center', marginTop: 2 },
  dayChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  dayChipActive: { backgroundColor: '#d97706', borderColor: '#d97706' },
  dayChipText: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  dayChipTextActive: { color: '#ffffff' },
  prepLine: { fontSize: 12.5, color: '#334155', lineHeight: 18 },
  lessonRow: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  lessonTime: { width: 88, fontSize: 11.5, fontWeight: '800', color: '#2563eb' },
  lessonName: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  lessonMeta: { fontSize: 11, color: '#64748b', marginTop: 2 },
  bioLine: { fontSize: 12.5, color: '#334155', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  logoutFullBtn: {
    marginTop: 14,
    backgroundColor: '#dc2626',
    paddingVertical: 12,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
});
