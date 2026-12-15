import { supabase } from './supabase';

export interface UserCacheData {
  user: any;
  profile: any;
  student: any;
  role?: string;
}

export interface StudentAcademicInfo {
  jenjang: string;
  jurusan: string;
  kelas: string;
  nisn: string;
  nis: string;
  badgeLabel: string;
  shortLabel: string;
  notesObj: Record<string, any>;
}

let cachedData: UserCacheData | null = null;
let fetchPromise: Promise<UserCacheData | null> | null = null;

function cleanPlaceholder(val: unknown): string {
  const s = String(val || '').trim();
  if (!s || s === '-' || s === '—' || s.toLowerCase() === 'belum pilih kelas') return '';
  return s;
}

export function getStudentAcademicInfo(student: any, _profile?: any): StudentAcademicInfo {
  let notesObj: Record<string, any> = {};
  try {
    if (student?.notes) {
      notesObj = typeof student.notes === 'string' ? JSON.parse(student.notes) : student.notes;
    }
  } catch {
    notesObj = {};
  }

  let jenjang = cleanPlaceholder(notesObj.jenjang);
  if (!jenjang && student?.education_level) {
    if (student.education_level === 'SMP') jenjang = 'SMP Budi Utomo';
    else if (student.education_level === 'SMA') jenjang = 'SMK Budi Utomo';
    else jenjang = String(student.education_level).trim();
  }

  const jurusan = cleanPlaceholder(notesObj.jurusan);
  const kelas = cleanPlaceholder(notesObj.kelas);
  const nisn = cleanPlaceholder(student?.nisn);
  const nis = cleanPlaceholder(student?.nis);

  let badgeLabel = 'Lengkapi Data Kelas';
  if (kelas && jenjang) {
    badgeLabel = `${kelas} • ${jenjang}`;
  } else if (kelas) {
    badgeLabel = kelas;
  } else if (jenjang) {
    badgeLabel = jenjang;
  }

  const shortLabel = kelas || jenjang || 'Lengkapi Kelas';

  return {
    jenjang,
    jurusan,
    kelas,
    nisn,
    nis,
    badgeLabel,
    shortLabel,
    notesObj,
  };
}

export function getCachedUserStudentProfile(): UserCacheData | null {
  return cachedData;
}

/**
 * Sinkronkan cache langsung dari state profileData di halaman Profil
 * agar pengecekan kelengkapan profil di TabLayout & Dashboard selalu instan & akurat.
 */
export function syncUserCacheFromProfileData(profileData: any) {
  if (!profileData) return;
  const rawStudent = profileData.students;
  const student = (Array.isArray(rawStudent) ? rawStudent[0] : rawStudent) || cachedData?.student || null;
  cachedData = {
    user: cachedData?.user || { id: profileData.user_id || profileData.id },
    role: cachedData?.role || 'siswa',
    profile: {
      id: profileData.id,
      full_name: profileData.full_name,
      photo_url: profileData.photo_url,
      phone: profileData.phone,
      address: profileData.address,
      latitude: profileData.latitude,
      longitude: profileData.longitude,
      gender: profileData.gender,
      religion: profileData.religion,
      birth_date: profileData.birth_date,
    },
    student,
  };
}

export async function getUserStudentProfile(forceRefresh = false): Promise<UserCacheData | null> {
  if (cachedData && cachedData.student && isProfileComplete(cachedData) && !forceRefresh) {
    return cachedData;
  }

  if (fetchPromise && !forceRefresh) {
    return fetchPromise;
  }

  fetchPromise = (async () => {
    try {
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000));

      const queryPromise = (async (): Promise<UserCacheData | null> => {
        const { data: authData } = await supabase.auth.getUser();
        const user = authData?.user;
        if (!user) return null;

        const [{ data: userRow }, { data: profile }] = await Promise.all([
          supabase.from('users').select('role').eq('id', user.id).maybeSingle(),
          supabase
            .from('user_profiles')
            .select('id, full_name, photo_url, phone, address, latitude, longitude, gender, religion, birth_date')
            .eq('user_id', user.id)
            .maybeSingle(),
        ]);

        const role = String(userRow?.role || user.user_metadata?.role || 'siswa').toLowerCase();

        if (!profile) return { user, profile: null, student: null, role };

        let student = null;
        if (role === 'siswa') {
          const { data: st1 } = await supabase
            .from('students')
            .select('*')
            .eq('profile_id', profile.id)
            .maybeSingle();
          student = st1;
        }

        return { user, profile, student, role };
      })();

      const result = await Promise.race([queryPromise, timeoutPromise]);
      if (result) {
        cachedData = result;
      }
      return cachedData;
    } catch (e) {
      console.error('Error fetching user student profile:', e);
      return cachedData;
    } finally {
      fetchPromise = null;
    }
  })();

  return fetchPromise;
}

export function isProfileComplete(userCacheData: UserCacheData | null): boolean {
  if (!userCacheData || !userCacheData.user || !userCacheData.profile) {
    return false;
  }
  if (userCacheData.role === 'ortu') {
    return true;
  }
  const p = userCacheData.profile;
  const rawS = userCacheData.student;
  const s = Array.isArray(rawS) ? rawS[0] : rawS;

  const hasName = Boolean(p.full_name && String(p.full_name).trim());
  const hasPhone = Boolean(p.phone && String(p.phone).trim());
  const hasAddress = Boolean(p.address && String(p.address).trim());

  if (!hasName || !hasPhone || !hasAddress) return false;
  if (!s) return false;

  const hasNisnOrNis = Boolean((s.nisn && String(s.nisn).trim()) || (s.nis && String(s.nis).trim()));

  let notesObj: any = {};
  try {
    if (s.notes) notesObj = typeof s.notes === 'string' ? JSON.parse(s.notes) : s.notes;
  } catch {}

  const hasEduLevel = Boolean(
    (s.education_level && String(s.education_level).trim()) ||
      (notesObj.jenjang && String(notesObj.jenjang).trim())
  );
  const hasKelas = Boolean(notesObj.kelas && String(notesObj.kelas).trim());

  if (!hasNisnOrNis || !hasEduLevel || !hasKelas) return false;

  return true;
}

export function clearUserCache() {
  cachedData = null;
  fetchPromise = null;
}
