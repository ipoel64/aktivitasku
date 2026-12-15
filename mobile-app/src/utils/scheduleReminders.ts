import { Platform } from 'react-native';
import { supabase } from './supabase';
import { ensureReminderPermission } from './kaihReminders';

export const SCHEDULE_CHANNEL_ID = 'school-schedule-reminders';

export const DAY_NAMES_ID = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export interface ClassScheduleRow {
  id: string;
  class_name: string;
  day_of_week: number;
  period_order: number;
  start_time: string;
  end_time: string;
  subject_name: string;
  teacher_name?: string | null;
  room_name?: string | null;
  books_required?: string | null;
  notes?: string | null;
}

export interface ClassDailyPrepRow {
  id: string;
  class_name: string;
  day_of_week: number;
  uniform_name?: string | null;
  books_summary?: string | null;
  extra_items?: string | null;
  evening_reminder_time?: string | null;
  morning_reminder_time?: string | null;
  reminder_enabled?: boolean;
}

function getNotifications(): any {
  try {
    return require('expo-notifications');
  } catch {
    return null;
  }
}

export function getIsoWeekday(date: Date = new Date()): number {
  const jsDay = date.getDay(); // 0=Sun, 1=Mon..6=Sat
  return jsDay === 0 ? 7 : jsDay;
}

function parseTimeOnDate(baseDate: Date, timeStr?: string | null, fallback = '19:30'): Date {
  const clean = String(timeStr || fallback).trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  const hh = match ? Math.min(23, Math.max(0, parseInt(match[1], 10))) : 19;
  const mm = match ? Math.min(59, Math.max(0, parseInt(match[2], 10))) : 30;
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), hh, mm, 0, 0);
  return d;
}

export async function fetchClassScheduleAndPrep(className: string): Promise<{
  schedules: ClassScheduleRow[];
  preparations: ClassDailyPrepRow[];
}> {
  const cleanClass = String(className || '').trim();
  if (!cleanClass || cleanClass === '-') {
    return { schedules: [], preparations: [] };
  }

  const [{ data: schedRows }, { data: prepRows }] = await Promise.all([
    supabase
      .from('class_schedules')
      .select('*')
      .eq('class_name', cleanClass)
      .order('day_of_week', { ascending: true })
      .order('period_order', { ascending: true })
      .order('start_time', { ascending: true }),
    supabase
      .from('class_daily_preparations')
      .select('*')
      .eq('class_name', cleanClass)
      .order('day_of_week', { ascending: true }),
  ]);

  return {
    schedules: (schedRows || []) as ClassScheduleRow[],
    preparations: (prepRows || []) as ClassDailyPrepRow[],
  };
}

export function summarizeDailyPreparation(
  lessons: ClassScheduleRow[],
  prep?: ClassDailyPrepRow | null
) {
  const bookParts: string[] = [];
  if (prep?.books_summary && prep.books_summary.trim()) {
    bookParts.push(prep.books_summary.trim());
  }
  for (const l of lessons) {
    const b = String(l.books_required || '').trim();
    if (b && !bookParts.some((existing) => existing.toLowerCase() === b.toLowerCase())) {
      bookParts.push(b);
    }
  }
  const subjectsText = lessons.map((l) => l.subject_name).filter(Boolean).join(', ');
  return {
    uniform: String(prep?.uniform_name || '').trim(),
    books: bookParts.join(', '),
    extra: String(prep?.extra_items || '').trim(),
    subjectsText,
  };
}

export async function cancelScheduleReminders(): Promise<void> {
  const N = getNotifications();
  if (!N || Platform.OS === 'web') return;
  try {
    const existing = await N.getAllScheduledNotificationsAsync();
    for (const item of existing || []) {
      if (item?.content?.data?.kind === 'schedule') {
        await N.cancelScheduledNotificationAsync(item.identifier).catch(() => {});
      }
    }
  } catch {}
}

export async function scheduleRemindersForClass(className: string): Promise<number> {
  if (Platform.OS === 'web') return 0;
  const cleanClass = String(className || '').trim();
  if (!cleanClass || cleanClass === '-') return 0;

  const N = getNotifications();
  if (!N) return 0;

  try {
    const granted = await ensureReminderPermission();
    await cancelScheduleReminders();
    if (!granted) return 0;

    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync(SCHEDULE_CHANNEL_ID, {
        name: 'Pengingat Jadwal & Persiapan Sekolah',
        importance: N.AndroidImportance?.MAX ?? 5,
        sound: 'default',
        vibrationPattern: [0, 300, 150, 300],
        enableVibrate: true,
        lockscreenVisibility: N.AndroidNotificationVisibility?.PUBLIC ?? 1,
      }).catch(() => {});
    }

    const { schedules, preparations } = await fetchClassScheduleAndPrep(cleanClass);
    if (schedules.length === 0 && preparations.length === 0) return 0;

    const now = Date.now();
    const today = new Date();
    let scheduledCount = 0;

    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const targetSchoolDate = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + dayOffset
      );
      const dayOfWeek = getIsoWeekday(targetSchoolDate);
      const dayLabel = DAY_NAMES_ID[dayOfWeek - 1] || `Hari ${dayOfWeek}`;
      const lessons = schedules.filter((s) => s.day_of_week === dayOfWeek);
      const prep = preparations.find((p) => p.day_of_week === dayOfWeek);

      if (lessons.length === 0 && !prep) continue;
      if (prep && prep.reminder_enabled === false) continue;

      const summary = summarizeDailyPreparation(lessons, prep);
      const parts: string[] = [];
      if (summary.uniform) parts.push(`👕 Seragam: ${summary.uniform}`);
      if (summary.books) parts.push(`📚 Buku: ${summary.books}`);
      if (summary.extra) parts.push(`📌 Perlengkapan: ${summary.extra}`);
      if (parts.length === 0 && summary.subjectsText) {
        parts.push(`📖 Mapel: ${summary.subjectsText}`);
      }
      if (parts.length === 0) continue;

      const bodyDetail = parts.join(' • ');

      // 1. Evening reminder (H-1)
      const eveBaseDate = new Date(
        targetSchoolDate.getFullYear(),
        targetSchoolDate.getMonth(),
        targetSchoolDate.getDate() - 1
      );
      const eveTrigger = parseTimeOnDate(eveBaseDate, prep?.evening_reminder_time, '19:30');
      if (eveTrigger.getTime() > now + 5000) {
        await N.scheduleNotificationAsync({
          content: {
            title: `🎒 Persiapan Sekolah Besok (${dayLabel})`,
            body: bodyDetail,
            sound: 'default',
            priority: N.AndroidNotificationPriority?.MAX ?? 'max',
            data: { kind: 'schedule', className: cleanClass, dayOfWeek },
          },
          trigger: {
            type: N.SchedulableTriggerInputTypes?.DATE ?? 'date',
            date: eveTrigger,
            channelId: SCHEDULE_CHANNEL_ID,
          },
        }).catch(() => {});
        scheduledCount++;
      }

      // 2. Morning reminder (Day-of)
      const mornTrigger = parseTimeOnDate(targetSchoolDate, prep?.morning_reminder_time, '05:45');
      if (mornTrigger.getTime() > now + 5000) {
        await N.scheduleNotificationAsync({
          content: {
            title: `⏰ Siapkan Tas & Seragam Hari Ini (${dayLabel})`,
            body: bodyDetail,
            sound: 'default',
            priority: N.AndroidNotificationPriority?.MAX ?? 'max',
            data: { kind: 'schedule', className: cleanClass, dayOfWeek },
          },
          trigger: {
            type: N.SchedulableTriggerInputTypes?.DATE ?? 'date',
            date: mornTrigger,
            channelId: SCHEDULE_CHANNEL_ID,
          },
        }).catch(() => {});
        scheduledCount++;
      }
    }

    return scheduledCount;
  } catch (err) {
    console.warn('scheduleRemindersForClass error:', err);
    return 0;
  }
}
