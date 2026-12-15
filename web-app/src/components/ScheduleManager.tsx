import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CalendarClock,
  Plus,
  Trash2,
  Save,
  BellRing,
  BookOpen,
  Shirt,
  Clock,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../utils/supabase';

interface ClassScheduleItem {
  id?: string;
  class_name: string;
  day_of_week: number;
  period_order: number;
  start_time: string;
  end_time: string;
  subject_name: string;
  teacher_name: string;
  room_name: string;
  books_required: string;
  notes: string;
}

interface DailyPrepState {
  id?: string;
  class_name: string;
  day_of_week: number;
  uniform_name: string;
  books_summary: string;
  extra_items: string;
  evening_reminder_time: string;
  morning_reminder_time: string;
  reminder_enabled: boolean;
}

interface ScheduleManagerProps {
  classes: string[];
  defaultTeacherName?: string;
  userId?: string;
  readOnly?: boolean;
}

const DAYS = [
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
];

const DEFAULT_PREP = (className: string, dayOfWeek: number): DailyPrepState => ({
  class_name: className,
  day_of_week: dayOfWeek,
  uniform_name: '',
  books_summary: '',
  extra_items: '',
  evening_reminder_time: '19:30',
  morning_reminder_time: '05:45',
  reminder_enabled: true,
});

export const ScheduleManager: React.FC<ScheduleManagerProps> = ({
  classes,
  defaultTeacherName = '',
  userId,
  readOnly = false,
}) => {
  const uniqueClasses = useMemo(
    () => Array.from(new Set(classes.filter((c) => c && c !== 'SEMUA_KELAS'))),
    [classes]
  );

  const [selectedClass, setSelectedClass] = useState<string>('');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [schedules, setSchedules] = useState<ClassScheduleItem[]>([]);
  const [allPreps, setAllPreps] = useState<DailyPrepState[]>([]);
  const [prepForm, setPrepForm] = useState<DailyPrepState>(() => DEFAULT_PREP('', 1));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [newRow, setNewRow] = useState({
    period_order: 1,
    start_time: '07:15',
    end_time: '08:00',
    subject_name: '',
    teacher_name: defaultTeacherName,
    room_name: '',
    books_required: '',
    notes: '',
  });

  useEffect(() => {
    if (!selectedClass && uniqueClasses.length > 0) {
      setSelectedClass(uniqueClasses[0]);
    }
  }, [uniqueClasses, selectedClass]);

  const fetchClassSchedule = useCallback(async (cls: string) => {
    if (!cls) return;
    setLoading(true);
    try {
      const [{ data: schedRows, error: sErr }, { data: prepRows, error: pErr }] = await Promise.all([
        supabase
          .from('class_schedules')
          .select('*')
          .eq('class_name', cls)
          .order('day_of_week', { ascending: true })
          .order('period_order', { ascending: true })
          .order('start_time', { ascending: true }),
        supabase
          .from('class_daily_preparations')
          .select('*')
          .eq('class_name', cls),
      ]);

      if (sErr) throw sErr;
      if (pErr) throw pErr;

      setSchedules((schedRows || []) as ClassScheduleItem[]);
      setAllPreps((prepRows || []) as DailyPrepState[]);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal memuat jadwal kelas.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedClass) {
      fetchClassSchedule(selectedClass);
    }
  }, [selectedClass, fetchClassSchedule]);

  useEffect(() => {
    if (!selectedClass) return;
    const match = allPreps.find((p) => p.day_of_week === selectedDay);
    setPrepForm(
      match
        ? {
            ...DEFAULT_PREP(selectedClass, selectedDay),
            ...match,
            uniform_name: match.uniform_name || '',
            books_summary: match.books_summary || '',
            extra_items: match.extra_items || '',
            evening_reminder_time: match.evening_reminder_time || '19:30',
            morning_reminder_time: match.morning_reminder_time || '05:45',
            reminder_enabled: match.reminder_enabled !== false,
          }
        : DEFAULT_PREP(selectedClass, selectedDay)
    );
  }, [selectedClass, selectedDay, allPreps]);

  const dayLessons = useMemo(
    () =>
      schedules
        .filter((s) => s.day_of_week === selectedDay)
        .sort((a, b) => a.period_order - b.period_order || a.start_time.localeCompare(b.start_time)),
    [schedules, selectedDay]
  );

  useEffect(() => {
    setNewRow((prev) => ({
      ...prev,
      period_order: dayLessons.length + 1,
      teacher_name: prev.teacher_name || defaultTeacherName,
    }));
  }, [dayLessons.length, defaultTeacherName]);

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !selectedClass) return;
    if (!newRow.subject_name.trim()) {
      setStatusMsg({ type: 'error', text: 'Nama mata pelajaran wajib diisi.' });
      return;
    }

    setSaving(true);
    setStatusMsg(null);
    try {
      const { error } = await supabase.from('class_schedules').insert({
        class_name: selectedClass,
        day_of_week: selectedDay,
        period_order: Number(newRow.period_order) || dayLessons.length + 1,
        start_time: newRow.start_time.trim() || '07:15',
        end_time: newRow.end_time.trim() || '08:00',
        subject_name: newRow.subject_name.trim(),
        teacher_name: newRow.teacher_name.trim(),
        room_name: newRow.room_name.trim(),
        books_required: newRow.books_required.trim(),
        notes: newRow.notes.trim(),
        created_by: userId || null,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      setNewRow((prev) => ({
        ...prev,
        subject_name: '',
        room_name: '',
        books_required: '',
        notes: '',
      }));
      await fetchClassSchedule(selectedClass);
      setStatusMsg({
        type: 'success',
        text: `Mata pelajaran berhasil ditambahkan ke jadwal ${selectedClass} (${DAYS.find((d) => d.value === selectedDay)?.label}).`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal menambah mata pelajaran.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLesson = async (id?: string) => {
    if (readOnly || !id) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('class_schedules').delete().eq('id', id);
      if (error) throw error;
      await fetchClassSchedule(selectedClass);
      setStatusMsg({ type: 'success', text: 'Baris mata pelajaran dihapus.' });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal menghapus baris jadwal.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !selectedClass) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload = {
        class_name: selectedClass,
        day_of_week: selectedDay,
        uniform_name: prepForm.uniform_name.trim(),
        books_summary: prepForm.books_summary.trim(),
        extra_items: prepForm.extra_items.trim(),
        evening_reminder_time: prepForm.evening_reminder_time || '19:30',
        morning_reminder_time: prepForm.morning_reminder_time || '05:45',
        reminder_enabled: prepForm.reminder_enabled,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from('class_daily_preparations')
        .upsert(payload, { onConflict: 'class_name,day_of_week' });
      if (error) throw error;

      await fetchClassSchedule(selectedClass);
      setStatusMsg({
        type: 'success',
        text: `Info seragam, buku & pengingat alarm hari ${DAYS.find((d) => d.value === selectedDay)?.label} tersimpan dan langsung tersinkron ke HP siswa.`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal menyimpan info persiapan.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="clay-box p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <CalendarClock size={18} className="text-blue-600" />
            Jadwal Mata Pelajaran & Pengingat Persiapan Siswa
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Atur tabel pelajaran per kelas beserta seragam, buku wajib, perlengkapan tambahan, dan jam alarm notifikasi siswa.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 outline-none"
          >
            {uniqueClasses.length === 0 ? (
              <option value="">Belum ada daftar kelas</option>
            ) : (
              uniqueClasses.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => selectedClass && fetchClassSchedule(selectedClass)}
            className="clay-btn-white p-2 rounded-xl text-slate-600 cursor-pointer"
            title="Muat ulang jadwal"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {statusMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Day Pills */}
      <div className="flex flex-wrap gap-1.5">
        {DAYS.map((day) => {
          const count = schedules.filter((s) => s.day_of_week === day.value).length;
          return (
            <button
              key={day.value}
              type="button"
              onClick={() => setSelectedDay(day.value)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 ${
                selectedDay === day.value
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>{day.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                  selectedDay === day.value ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left/Top: Timetable Table + Add Form */}
        <div className="lg:col-span-2 clay-box p-4 sm:p-5 space-y-4">
          <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <BookOpen size={16} className="text-blue-600" />
            Tabel Mata Pelajaran — {selectedClass || '-'} ({DAYS.find((d) => d.value === selectedDay)?.label})
          </h4>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-50/80 text-blue-900 font-extrabold uppercase text-[10px]">
                  <th className="py-2.5 px-3">Ke</th>
                  <th className="py-2.5 px-3">Jam</th>
                  <th className="py-2.5 px-3">Mata Pelajaran</th>
                  <th className="py-2.5 px-3">Guru / Ruang</th>
                  <th className="py-2.5 px-3">Buku Pelajaran / Catatan</th>
                  {!readOnly && <th className="py-2.5 px-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {dayLessons.length === 0 ? (
                  <tr>
                    <td colSpan={readOnly ? 5 : 6} className="py-8 text-center text-slate-400 font-medium">
                      Belum ada mata pelajaran untuk hari ini. Tambahkan menggunakan formulir di bawah.
                    </td>
                  </tr>
                ) : (
                  dayLessons.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-bold text-slate-600">{item.period_order}</td>
                      <td className="py-2.5 px-3 font-bold text-blue-700 whitespace-nowrap">
                        {item.start_time} - {item.end_time}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{item.subject_name}</td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <div>{item.teacher_name || '-'}</div>
                        {item.room_name && <div className="text-[10px] text-slate-400">{item.room_name}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <div>{item.books_required || '-'}</div>
                        {item.notes && <div className="text-[10px] text-blue-600">{item.notes}</div>}
                      </td>
                      {!readOnly && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteLesson(item.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Hapus baris"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {!readOnly && selectedClass && (
            <form onSubmit={handleAddLesson} className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-3">
              <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                <Plus size={14} className="text-blue-600" />
                Tambah Baris Mata Pelajaran ({DAYS.find((d) => d.value === selectedDay)?.label})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Jam Ke-</label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={newRow.period_order}
                    onChange={(e) => setNewRow({ ...newRow, period_order: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Mulai</label>
                  <input
                    type="time"
                    value={newRow.start_time}
                    onChange={(e) => setNewRow({ ...newRow, start_time: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Selesai</label>
                  <input
                    type="time"
                    value={newRow.end_time}
                    onChange={(e) => setNewRow({ ...newRow, end_time: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Ruang / Lab</label>
                  <input
                    type="text"
                    placeholder="R. Kelas / Lab RPL"
                    value={newRow.room_name}
                    onChange={(e) => setNewRow({ ...newRow, room_name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Mata Pelajaran *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Matematika Wajib"
                    value={newRow.subject_name}
                    onChange={(e) => setNewRow({ ...newRow, subject_name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Guru Pengajar</label>
                  <input
                    type="text"
                    placeholder="Nama guru..."
                    value={newRow.teacher_name}
                    onChange={(e) => setNewRow({ ...newRow, teacher_name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Buku / Alat Wajib</label>
                  <input
                    type="text"
                    placeholder="Buku Paket Bab 3 & Kalkulator"
                    value={newRow.books_required}
                    onChange={(e) => setNewRow({ ...newRow, books_required: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                <input
                  type="text"
                  placeholder="Catatan tambahan tugas/persiapan (opsional)"
                  value={newRow.notes}
                  onChange={(e) => setNewRow({ ...newRow, notes: e.target.value })}
                  className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Plus size={14} />
                  <span>Tambah Mapel</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right: Daily Uniform & Alarm Preparation Config */}
        <form onSubmit={handleSavePrep} className="clay-box p-4 sm:p-5 space-y-3.5 h-fit">
          <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <Shirt size={16} className="text-emerald-600" />
            Persiapan & Alarm ({DAYS.find((d) => d.value === selectedDay)?.label})
          </h4>
          <p className="text-[11px] text-slate-500">
            Data ini dikirim ke HP siswa sebagai notifikasi persiapan malam H-1 & pagi sebelum berangkat.
          </p>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">👕 Seragam Sekolah</label>
            <input
              type="text"
              disabled={readOnly}
              placeholder="Contoh: Putih Abu-abu + Dasi & Topi"
              value={prepForm.uniform_name}
              onChange={(e) => setPrepForm({ ...prepForm, uniform_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">📚 Ringkasan Buku Tambahan</label>
            <textarea
              rows={2}
              disabled={readOnly}
              placeholder="Contoh: Buku Tulis PPKn, LKS Bahasa Inggris"
              value={prepForm.books_summary}
              onChange={(e) => setPrepForm({ ...prepForm, books_summary: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">📌 Perlengkapan / Info Lain</label>
            <textarea
              rows={2}
              disabled={readOnly}
              placeholder="Contoh: Bawa baju olahraga, botol minum, tugas kelompok"
              value={prepForm.extra_items}
              onChange={(e) => setPrepForm({ ...prepForm, extra_items: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none"
            />
          </div>

          <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                <BellRing size={14} className="text-amber-600" />
                Alarm Notifikasi Siswa
              </span>
              <input
                type="checkbox"
                disabled={readOnly}
                checked={prepForm.reminder_enabled}
                onChange={(e) => setPrepForm({ ...prepForm, reminder_enabled: e.target.checked })}
                className="w-4 h-4 accent-amber-600 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-amber-800 mb-1 flex items-center gap-1">
                  <Clock size={11} /> Malam H-1
                </label>
                <input
                  type="time"
                  disabled={readOnly}
                  value={prepForm.evening_reminder_time}
                  onChange={(e) => setPrepForm({ ...prepForm, evening_reminder_time: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-amber-200 bg-white text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-amber-800 mb-1 flex items-center gap-1">
                  <Clock size={11} /> Pagi Hari-H
                </label>
                <input
                  type="time"
                  disabled={readOnly}
                  value={prepForm.morning_reminder_time}
                  onChange={(e) => setPrepForm({ ...prepForm, morning_reminder_time: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-amber-200 bg-white text-xs"
                />
              </div>
            </div>
          </div>

          {!readOnly && (
            <button
              type="submit"
              disabled={saving || !selectedClass}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-60"
            >
              <Save size={14} />
              <span>{saving ? 'Menyimpan...' : 'Simpan Info & Aktifkan Alarm'}</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
