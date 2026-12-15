import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LogOut,
  Eye,
  GraduationCap,
  CheckCircle2,
  Clock,
  CalendarClock,
  Star,
  BookOpen,
  User,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { supabase } from '../utils/supabase';
import KaihLoadingScreen from '../components/KaihLoadingScreen';

const DAY_NAMES = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

function cleanNotes(raw: any): Record<string, any> {
  if (!raw) return {};
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return {};
  }
}

export default function ParentDashboard() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [parentName, setParentName] = useState('Orang Tua / Wali');
  const [children, setChildren] = useState<any[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [activities, setActivities] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [preparations, setPreparations] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'activities' | 'schedule' | 'profile'>('activities');

  const fetchParentPortal = async () => {
    setLoading(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        navigate('/');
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

        // Fallback via child_nisn stored in parents.notes or virtual email ortu.<nisn>@ortu.budiutomo.id
        if (linkedStudents.length === 0) {
          const pNotes = cleanNotes(parentRow?.notes);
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
      console.error('Error loading ParentDashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchParentPortal();
  }, []);

  const selectedChild = useMemo(
    () => children.find((c) => c.id === selectedChildId) || children[0] || null,
    [children, selectedChildId]
  );

  const childAcademic = useMemo(() => {
    if (!selectedChild) return { kelas: '-', jenjang: '-', jurusan: '-' };
    const n = cleanNotes(selectedChild.notes);
    return {
      kelas: n.kelas || '-',
      jenjang: n.jenjang || (selectedChild.education_level === 'SMP' ? 'SMP Budi Utomo' : 'SMK Budi Utomo'),
      jurusan: n.jurusan || '-',
    };
  }, [selectedChild]);

  useEffect(() => {
    if (!selectedChild?.id) return;
    const loadChildDetails = async () => {
      const [{ data: acts }, { data: evals }] = await Promise.all([
        supabase
          .from('activities')
          .select('*, activity_categories(name)')
          .eq('student_id', selectedChild.id)
          .order('created_at', { ascending: false })
          .limit(60),
        supabase.from('evaluations').select('id, activity_id, rating, comment'),
      ]);

      const merged = (acts || []).map((a: any) => ({
        ...a,
        evaluations: (evals || []).filter((e: any) => e.activity_id === a.id),
        isRealized:
          String(a.description || '').includes('[STATUS:REALISASI]') ||
          a.status === 'REALISASI' ||
          a.status === 'VERIFIED',
      }));
      setActivities(merged);

      if (childAcademic.kelas && childAcademic.kelas !== '-') {
        const [{ data: sched }, { data: prep }] = await Promise.all([
          supabase
            .from('class_schedules')
            .select('*')
            .eq('class_name', childAcademic.kelas)
            .order('day_of_week')
            .order('period_order'),
          supabase
            .from('class_daily_preparations')
            .select('*')
            .eq('class_name', childAcademic.kelas)
            .order('day_of_week'),
        ]);
        setSchedules(sched || []);
        setPreparations(prep || []);
      } else {
        setSchedules([]);
        setPreparations([]);
      }
    };

    loadChildDetails();
  }, [selectedChild?.id, childAcademic.kelas]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate('/');
  };

  if (loading) {
    return <KaihLoadingScreen message="Memuat Portal Pantau Orang Tua..." />;
  }

  const realizedCount = activities.filter((a) => a.isRealized).length;
  const planCount = activities.filter((a) => !a.isRealized).length;
  const childProfile = selectedChild?.user_profiles;

  return (
    <div className="min-h-screen bg-[#F4F7F5] text-slate-800">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
              <GraduationCap size={20} />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-extrabold text-slate-900">
                Portal Pantau Orang Tua — AKTIVITAS.KU
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span>Selamat datang, <b>{parentName}</b></span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                  <Eye size={11} /> Hanya Lihat (Read-Only)
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {children.length > 1 && (
              <select
                value={selectedChild?.id || ''}
                onChange={(e) => setSelectedChildId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                {children.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.user_profiles?.full_name || c.nisn}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={fetchParentPortal}
              className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
              title="Muat ulang data"
            >
              <RefreshCw size={15} />
            </button>
            <button
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut size={14} /> Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {!selectedChild ? (
          <div className="bg-white rounded-3xl p-8 border border-slate-200 text-center space-y-2">
            <ShieldAlert size={36} className="mx-auto text-amber-500" />
            <h2 className="text-base font-extrabold text-slate-900">Belum Ada Siswa Tertaut</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Akun Anda belum terhubung dengan data siswa. Silakan hubungi Guru atau Admin Sekolah untuk menautkan NISN anak Anda.
            </p>
          </div>
        ) : (
          <>
            {/* Child Summary Card */}
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 rounded-3xl p-5 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center font-black text-xl overflow-hidden">
                  {childProfile?.photo_url ? (
                    <img src={childProfile.photo_url} alt={childProfile.full_name} className="w-full h-full object-cover" />
                  ) : (
                    (childProfile?.full_name || 'S')[0]
                  )}
                </div>
                <div>
                  <h2 className="text-lg font-extrabold">{childProfile?.full_name || 'Siswa'}</h2>
                  <p className="text-xs text-amber-50 font-semibold">
                    {childAcademic.kelas} • {childAcademic.jenjang}
                  </p>
                  <p className="text-[11px] text-amber-100 mt-0.5">NISN: {selectedChild.nisn || '-'}</p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="bg-white/15 rounded-2xl px-4 py-2 text-center">
                  <div className="text-lg font-black">{realizedCount}</div>
                  <div className="text-[10px] font-bold text-amber-50">Terealisasi</div>
                </div>
                <div className="bg-white/15 rounded-2xl px-4 py-2 text-center">
                  <div className="text-lg font-black">{planCount}</div>
                  <div className="text-[10px] font-bold text-amber-50">Rencana</div>
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setActiveTab('activities')}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'activities'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                <CheckCircle2 size={14} /> Aktivitas 7 KAIH
              </button>
              <button
                onClick={() => setActiveTab('schedule')}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'schedule'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                <CalendarClock size={14} /> Jadwal & Persiapan Sekolah
              </button>
              <button
                onClick={() => setActiveTab('profile')}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'profile'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                <User size={14} /> Biodata Anak
              </button>
            </div>

            {activeTab === 'activities' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {activities.length === 0 ? (
                  <div className="col-span-full bg-white rounded-2xl p-8 text-center text-xs text-slate-400 border border-slate-200">
                    Belum ada catatan aktivitas 7 KAIH untuk siswa ini.
                  </div>
                ) : (
                  activities.map((act) => (
                    <div key={act.id} className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900">
                          {act.activity_categories?.name || act.title}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            act.isRealized
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {act.isRealized ? '✅ Terealisasi' : '⏳ Rencana'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 whitespace-pre-line line-clamp-4">
                        {String(act.description || '').replace(/\[STATUS:[^\]]+\]/g, '').trim()}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                        <span className="flex items-center gap-1">
                          <Clock size={12} /> {act.activity_date || String(act.created_at || '').slice(0, 10)}
                        </span>
                        {act.evaluations && act.evaluations.length > 0 && (
                          <span className="text-amber-600 font-bold flex items-center gap-1">
                            <Star size={12} /> Dinilai Guru ({act.evaluations[0].rating})
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'schedule' && (
              <div className="space-y-4">
                {[1, 2, 3, 4, 5, 6].map((day) => {
                  const lessons = schedules.filter((s) => s.day_of_week === day);
                  const prep = preparations.find((p) => p.day_of_week === day);
                  if (lessons.length === 0 && !prep) return null;
                  return (
                    <div key={day} className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                          <BookOpen size={15} className="text-blue-600" />
                          {DAY_NAMES[day - 1]} ({childAcademic.kelas})
                        </h3>
                        {prep?.uniform_name && (
                          <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 text-[11px] font-bold">
                            👕 Seragam: {prep.uniform_name}
                          </span>
                        )}
                      </div>
                      {(prep?.books_summary || prep?.extra_items) && (
                        <div className="text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5 space-y-1">
                          {prep.books_summary && <div>📚 Buku Tambahan: {prep.books_summary}</div>}
                          {prep.extra_items && <div>📌 Perlengkapan: {prep.extra_items}</div>}
                        </div>
                      )}
                      {lessons.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="bg-slate-50 text-slate-500 text-[10px] uppercase">
                                <th className="py-2 px-3">Jam</th>
                                <th className="py-2 px-3">Mata Pelajaran</th>
                                <th className="py-2 px-3">Guru</th>
                                <th className="py-2 px-3">Buku Wajib</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {lessons.map((l) => (
                                <tr key={l.id}>
                                  <td className="py-2 px-3 font-bold text-blue-700">
                                    {l.start_time} - {l.end_time}
                                  </td>
                                  <td className="py-2 px-3 font-bold text-slate-800">{l.subject_name}</td>
                                  <td className="py-2 px-3 text-slate-600">{l.teacher_name || '-'}</td>
                                  <td className="py-2 px-3 text-slate-600">{l.books_required || '-'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
                {schedules.length === 0 && preparations.length === 0 && (
                  <div className="bg-white rounded-2xl p-8 text-center text-xs text-slate-400 border border-slate-200">
                    Jadwal pelajaran untuk kelas {childAcademic.kelas} belum diatur oleh guru.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'profile' && (
              <div className="bg-white rounded-2xl p-5 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-slate-400 font-semibold">Nama Lengkap</span>
                  <div className="font-bold text-slate-900 mt-0.5">{childProfile?.full_name || '-'}</div>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold">NISN / NIS</span>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {selectedChild.nisn || '-'} / {selectedChild.nis || '-'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold">Jenjang & Kelas</span>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {childAcademic.kelas} ({childAcademic.jenjang})
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold">Jurusan</span>
                  <div className="font-bold text-slate-900 mt-0.5">{childAcademic.jurusan}</div>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold">Cita-cita</span>
                  <div className="font-bold text-slate-900 mt-0.5">{selectedChild.aspiration || '-'}</div>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold">Hobi & Ekstrakurikuler</span>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {selectedChild.hobbies || '-'} • {selectedChild.extracurriculars || '-'}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
