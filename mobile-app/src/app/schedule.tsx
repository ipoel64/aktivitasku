import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  Platform,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/colors';
import { supabase } from '../utils/supabase';
import { getUserStudentProfile, getStudentAcademicInfo } from '../utils/userCache';
import {
  DAY_NAMES_ID,
  ClassScheduleRow,
  ClassDailyPrepRow,
  fetchClassScheduleAndPrep,
  getIsoWeekday,
  scheduleRemindersForClass,
  summarizeDailyPreparation,
} from '../utils/scheduleReminders';

export default function SchoolScheduleScreen() {
  const { colors, isDark } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [className, setClassName] = useState('');
  const [badgeLabel, setBadgeLabel] = useState('');
  const [schedules, setSchedules] = useState<ClassScheduleRow[]>([]);
  const [preparations, setPreparations] = useState<ClassDailyPrepRow[]>([]);
  const [selectedDay, setSelectedDay] = useState<number>(() => {
    const today = getIsoWeekday();
    return today === 7 ? 1 : today;
  });

  const loadData = useCallback(async (syncAlarms = false) => {
    try {
      const userProfile = await getUserStudentProfile(true);
      const academic = getStudentAcademicInfo(userProfile?.student, userProfile?.profile);
      setClassName(academic.kelas);
      setBadgeLabel(academic.badgeLabel);

      if (academic.kelas) {
        const res = await fetchClassScheduleAndPrep(academic.kelas);
        setSchedules(res.schedules);
        setPreparations(res.preparations);
        if (syncAlarms) {
          scheduleRemindersForClass(academic.kelas).catch(() => {});
        }
      } else {
        setSchedules([]);
        setPreparations([]);
      }
    } catch (err) {
      console.error('Error loading schedule screen:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  useEffect(() => {
    if (!className) return;
    const ch = supabase
      .channel(`schedule-page-${className}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'class_schedules', filter: `class_name=eq.${className}` },
        () => loadData(true)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'class_daily_preparations', filter: `class_name=eq.${className}` },
        () => loadData(true)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [className, loadData]);

  const todayIso = getIsoWeekday();
  const tomorrowIso = todayIso === 7 ? 1 : todayIso + 1;

  const dayLessons = schedules.filter((s) => s.day_of_week === selectedDay);
  const dayPrep = preparations.find((p) => p.day_of_week === selectedDay);
  const prepSummary = summarizeDailyPreparation(dayLessons, dayPrep);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="#1d4ed8" />
      <View style={[styles.header, { backgroundColor: '#2563eb' }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#ffffff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Jadwal Mata Pelajaran</Text>
            <Text style={styles.headerSub}>{badgeLabel || 'Kelas Belum Diatur'}</Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              const nextDay = tomorrowIso === 7 ? 1 : tomorrowIso;
              setSelectedDay(nextDay);
            }}
            style={styles.tomorrowChip}
          >
            <Ionicons name="calendar-outline" size={14} color="#1e40af" />
            <Text style={styles.tomorrowChipText}>Besok</Text>
          </TouchableOpacity>
        </View>

        {/* Day Selector Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayTabsRow}>
          {[1, 2, 3, 4, 5, 6].map((d) => {
            const active = selectedDay === d;
            const isToday = d === todayIso;
            return (
              <TouchableOpacity
                key={d}
                onPress={() => setSelectedDay(d)}
                style={[styles.dayTab, active && styles.dayTabActive]}
              >
                <Text style={[styles.dayTabText, active && styles.dayTabTextActive]}>
                  {DAY_NAMES_ID[d - 1]}
                  {isToday ? ' (Hari Ini)' : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#2563eb" />
          <Text style={[styles.emptySub, { color: colors.textSecondary, marginTop: 10 }]}>
            Memuat jadwal pelajaran...
          </Text>
        </View>
      ) : !className ? (
        <View style={styles.centerBox}>
          <Ionicons name="school-outline" size={48} color="#94a3b8" />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Kelas Belum Dipilih</Text>
          <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
            Lengkapi Jenjang & Kelas di halaman Profil agar jadwal pelajaran kelasmu tampil di sini.
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/profile')}
            style={styles.profileBtn}
          >
            <Text style={styles.profileBtnText}>Lengkapi Data Kelas</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollBody}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadData(true);
              }}
              colors={['#2563eb']}
            />
          }
        >
          {/* Daily Preparation Card */}
          <View
            style={[
              styles.prepCard,
              {
                backgroundColor: isDark ? '#1e293b' : '#ffffff',
                borderColor: isDark ? '#334155' : '#dbeafe',
              },
            ]}
          >
            <View style={styles.prepHeader}>
              <View style={styles.prepBadge}>
                <Ionicons name="briefcase" size={16} color="#1d4ed8" />
                <Text style={styles.prepBadgeText}>
                  Persiapan {DAY_NAMES_ID[selectedDay - 1]}
                </Text>
              </View>
              {dayPrep?.reminder_enabled !== false && (
                <Text style={styles.alarmHint}>
                  🔔 {dayPrep?.evening_reminder_time || '19:30'} & {dayPrep?.morning_reminder_time || '05:45'}
                </Text>
              )}
            </View>

            <View style={styles.prepItemRow}>
              <Text style={styles.prepLabel}>👕 Seragam:</Text>
              <Text style={[styles.prepValue, { color: colors.text }]}>
                {prepSummary.uniform || 'Belum diatur guru'}
              </Text>
            </View>

            <View style={styles.prepItemRow}>
              <Text style={styles.prepLabel}>📚 Buku Wajib:</Text>
              <Text style={[styles.prepValue, { color: colors.text }]}>
                {prepSummary.books || 'Sesuai jadwal mata pelajaran'}
              </Text>
            </View>

            {!!prepSummary.extra && (
              <View style={styles.prepItemRow}>
                <Text style={styles.prepLabel}>📌 Info Lain:</Text>
                <Text style={[styles.prepValue, { color: colors.text }]}>{prepSummary.extra}</Text>
              </View>
            )}
          </View>

          {/* Timetable Table */}
          <View
            style={[
              styles.tableCard,
              {
                backgroundColor: isDark ? '#1e293b' : '#ffffff',
                borderColor: isDark ? '#334155' : '#e2e8f0',
              },
            ]}
          >
            <View style={styles.tableTitleRow}>
              <Ionicons name="grid-outline" size={18} color="#2563eb" />
              <Text style={[styles.tableTitle, { color: colors.text }]}>
                Tabel Jadwal Pelajaran ({DAY_NAMES_ID[selectedDay - 1]})
              </Text>
            </View>

            {dayLessons.length === 0 ? (
              <View style={{ paddingVertical: 28, alignItems: 'center' }}>
                <Ionicons name="calendar-clear-outline" size={38} color="#94a3b8" />
                <Text style={[styles.emptySub, { color: colors.textSecondary, marginTop: 8 }]}>
                  Belum ada jadwal mata pelajaran untuk hari {DAY_NAMES_ID[selectedDay - 1]}.
                </Text>
              </View>
            ) : (
              <View style={styles.tableWrapper}>
                <View style={[styles.tableHeaderRow, { backgroundColor: isDark ? '#0f172a' : '#eff6ff' }]}>
                  <Text style={[styles.thCell, { width: 86 }]}>Jam</Text>
                  <Text style={[styles.thCell, { flex: 1.4 }]}>Mata Pelajaran</Text>
                  <Text style={[styles.thCell, { flex: 1 }]}>Buku / Info</Text>
                </View>

                {dayLessons.map((lesson, idx) => (
                  <View
                    key={lesson.id}
                    style={[
                      styles.tableRow,
                      idx % 2 === 1 && {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                      },
                      { borderTopColor: isDark ? '#334155' : '#e2e8f0' },
                    ]}
                  >
                    <View style={{ width: 86, paddingRight: 6 }}>
                      <Text style={styles.timeBold}>
                        {lesson.start_time} - {lesson.end_time}
                      </Text>
                      <Text style={[styles.periodSub, { color: colors.textSecondary }]}>
                        Jam ke-{lesson.period_order || idx + 1}
                      </Text>
                    </View>

                    <View style={{ flex: 1.4, paddingRight: 8 }}>
                      <Text style={[styles.subjectText, { color: colors.text }]}>
                        {lesson.subject_name}
                      </Text>
                      {!!lesson.teacher_name && (
                        <Text style={[styles.metaSub, { color: colors.textSecondary }]}>
                          👨‍🏫 {lesson.teacher_name}
                        </Text>
                      )}
                      {!!lesson.room_name && (
                        <Text style={[styles.metaSub, { color: colors.textSecondary }]}>
                          🏫 {lesson.room_name}
                        </Text>
                      )}
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={[styles.bookText, { color: colors.text }]}>
                        {lesson.books_required || '-'}
                      </Text>
                      {!!lesson.notes && (
                        <Text style={[styles.metaSub, { color: '#2563eb' }]}>{lesson.notes}</Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 12 : 52,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: { color: '#ffffff', fontSize: 18, fontWeight: '800' },
  headerSub: { color: '#dbeafe', fontSize: 12, fontWeight: '600', marginTop: 2 },
  tomorrowChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  tomorrowChipText: { color: '#1e40af', fontSize: 12, fontWeight: '800' },
  dayTabsRow: { gap: 8, paddingRight: 12 },
  dayTab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  dayTabActive: { backgroundColor: '#ffffff' },
  dayTabText: { color: '#e2e8f0', fontSize: 12.5, fontWeight: '700' },
  dayTabTextActive: { color: '#1e40af' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12, textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19, marginTop: 6 },
  profileBtn: {
    marginTop: 16,
    backgroundColor: '#2563eb',
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
  },
  profileBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
  scrollBody: { padding: 16, paddingBottom: 40, gap: 14 },
  prepCard: {
    borderRadius: 18,
    borderWidth: 1.2,
    padding: 15,
    elevation: 2,
  },
  prepHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    flexWrap: 'wrap',
    gap: 6,
  },
  prepBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#dbeafe',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  prepBadgeText: { color: '#1e40af', fontWeight: '800', fontSize: 12 },
  alarmHint: { fontSize: 11, fontWeight: '700', color: '#059669' },
  prepItemRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6, gap: 6 },
  prepLabel: { fontSize: 12.5, fontWeight: '700', color: '#475569', width: 108 },
  prepValue: { fontSize: 12.5, fontWeight: '600', flex: 1, lineHeight: 18 },
  tableCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    elevation: 2,
  },
  tableTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  tableTitle: { fontSize: 15, fontWeight: '800' },
  tableWrapper: {
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  thCell: { fontSize: 11.5, fontWeight: '800', color: '#1e40af', textTransform: 'uppercase' },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    alignItems: 'flex-start',
  },
  timeBold: { fontSize: 11.5, fontWeight: '800', color: '#2563eb' },
  periodSub: { fontSize: 10.5, marginTop: 2 },
  subjectText: { fontSize: 13, fontWeight: '800' },
  metaSub: { fontSize: 11, marginTop: 2 },
  bookText: { fontSize: 12, fontWeight: '600', lineHeight: 16 },
});
