import { createClient } from '@supabase/supabase-js';
import { supabase } from './supabase';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || 'https://zshxtebkopkvhdthavhb.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_BWHkngZK_Qym3GwhsJfTYQ___iWtw-n';

// Isolated non-persistent client so creating new accounts via signUp never overwrites the logged-in Teacher/Admin session
const isolatedAuthClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storageKey: 'budi-utomo-provision-iso',
  },
});

export interface ProvisionParams {
  role: 'siswa' | 'ortu';
  fullName: string;
  email?: string;
  password: string;
  phone?: string;
  address?: string;
  // Student fields
  nisn?: string;
  nis?: string;
  jenjang?: string;
  jurusan?: string;
  kelas?: string;
  // Parent fields
  relation?: 'Ayah' | 'Ibu' | 'Wali' | string;
  occupation?: string;
  childNisn?: string;
  childKelas?: string;
  childStudentId?: string;
}

export interface ProvisionResult {
  userId: string;
  email: string;
  status: 'created' | 'updated';
  message: string;
}

function isSmpClassName(cls: string): boolean {
  return /kelas\s*(vii|viii|ix|7|8|9)/i.test(cls) || /^(vii|viii|ix|7|8|9)[a-z0-9\s-]*$/i.test(cls.trim());
}

export async function provisionStudentOrParentAccount(
  params: ProvisionParams
): Promise<ProvisionResult> {
  const cleanName = params.fullName.trim();
  const cleanPass = params.password.trim();
  if (!cleanName) throw new Error('Nama lengkap wajib diisi.');
  if (cleanPass.length < 6) throw new Error('Password minimal 6 karakter.');

  const cleanNisn = String(params.nisn || '').replace(/\D/g, '');
  const cleanChildNisn = String(params.childNisn || params.nisn || '').replace(/\D/g, '');

  let effectiveEmail = String(params.email || '').trim().toLowerCase();
  if (!effectiveEmail) {
    if (params.role === 'siswa') {
      effectiveEmail = cleanNisn
        ? `${cleanNisn}@siswa.budiutomo.id`
        : `siswa.${Date.now()}@siswa.budiutomo.id`;
    } else {
      effectiveEmail = cleanChildNisn
        ? `ortu.${cleanChildNisn}@ortu.budiutomo.id`
        : `ortu.${Date.now()}@ortu.budiutomo.id`;
    }
  }

  // 1. Try Edge Function first (works for Admin or once deployed with teacher/ortu support)
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.access_token) {
      const res = await fetch(`${supabaseUrl}/functions/v1/admin-provision-users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          mode: 'overwrite',
          overwritePassword: true,
          rows: [
            {
              index: 0,
              full_name: cleanName,
              email: effectiveEmail,
              password: cleanPass,
              role: params.role,
              kelas: params.kelas || params.childKelas,
              jurusan: params.jurusan,
              jenjang: params.jenjang,
              extra: params.role === 'siswa' ? cleanNisn : cleanChildNisn,
              childNisn: cleanChildNisn,
              relation: params.relation,
              occupation: params.occupation,
              phone: params.phone,
            },
          ],
        }),
      });

      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        const first = Array.isArray(json?.results) ? json.results[0] : null;
        if (first && first.status !== 'error' && first.userId) {
          return {
            userId: first.userId,
            email: first.email || effectiveEmail,
            status: first.status === 'success' ? 'created' : 'updated',
            message: first.message || 'Akun berhasil diproses.',
          };
        }
      }
    }
  } catch {
    // Fall back cleanly to isolated signUp + direct DB provisioning below
  }

  // 2. Fallback provisioning via non-persisted Auth signUp + DB sync (RLS disabled on tables)
  let userId: string | undefined;
  let status: 'created' | 'updated' = 'created';

  const { data: existingByEmail } = await supabase
    .from('users')
    .select('id, email, role')
    .ilike('email', effectiveEmail)
    .maybeSingle();

  if (existingByEmail?.id) {
    userId = existingByEmail.id;
    status = 'updated';
  } else {
    const { data: signUpData, error: signUpErr } = await isolatedAuthClient.auth.signUp({
      email: effectiveEmail,
      password: cleanPass,
      options: {
        data: {
          full_name: cleanName,
          role: params.role,
        },
      },
    });

    if (signUpErr) {
      const msg = String(signUpErr.message || '');
      if (/already registered|already exists/i.test(msg)) {
        const { data: retryUser } = await supabase
          .from('users')
          .select('id')
          .ilike('email', effectiveEmail)
          .maybeSingle();
        if (retryUser?.id) {
          userId = retryUser.id;
          status = 'updated';
        } else {
          throw new Error(
            `Email ${effectiveEmail} sudah terdaftar di sistem Auth. Gunakan email berbeda atau hubungi Admin.`
          );
        }
      } else {
        throw signUpErr;
      }
    } else {
      userId = signUpData.user?.id;
    }
  }

  if (!userId) {
    throw new Error('Gagal membuat ID pengguna baru.');
  }

  // Sync public.users
  const { error: uErr } = await supabase.from('users').upsert({
    id: userId,
    email: effectiveEmail,
    role: params.role,
    is_active: true,
  });
  if (uErr) throw uErr;

  // Sync public.user_profiles
  const { data: existingProf } = await supabase
    .from('user_profiles')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  let profileId = existingProf?.id as string | undefined;
  if (!profileId) {
    const { data: newProf, error: pErr } = await supabase
      .from('user_profiles')
      .upsert(
        {
          user_id: userId,
          full_name: cleanName,
          phone: params.phone?.trim() || null,
          address: params.address?.trim() || null,
        },
        { onConflict: 'user_id' }
      )
      .select('id')
      .single();
    if (pErr) throw pErr;
    profileId = newProf.id;
  } else {
    const { error: pUpdErr } = await supabase
      .from('user_profiles')
      .update({
        full_name: cleanName,
        ...(params.phone ? { phone: params.phone.trim() } : {}),
        ...(params.address ? { address: params.address.trim() } : {}),
      })
      .eq('id', profileId);
    if (pUpdErr) throw pUpdErr;
  }

  // Sync role-specific tables
  if (params.role === 'siswa' && profileId) {
    const nextKelas = (params.kelas || 'XI Bisnis Digital').trim();
    const nextJenjang =
      (params.jenjang || (isSmpClassName(nextKelas) ? 'SMP Budi Utomo' : 'SMK Budi Utomo')).trim();
    const nextJurusan =
      (params.jurusan || (nextJenjang.toUpperCase().includes('SMP') ? 'Umum (SMP)' : 'Bisnis Digital')).trim();
    const eduLevel =
      nextJenjang.toUpperCase().includes('SMP') || isSmpClassName(nextKelas) ? 'SMP' : 'SMA';

    const { error: sErr } = await supabase.from('students').upsert(
      {
        profile_id: profileId,
        nisn: cleanNisn || null,
        nis: params.nis?.trim() || null,
        education_level: eduLevel,
        notes: JSON.stringify({
          jenjang: nextJenjang,
          jurusan: nextJurusan,
          kelas: nextKelas,
        }),
      },
      { onConflict: 'profile_id' }
    );
    if (sErr) throw sErr;
  } else if (params.role === 'ortu' && profileId) {
    const relationVal = ['Ayah', 'Ibu', 'Wali'].includes(String(params.relation || ''))
      ? String(params.relation)
      : 'Wali';

    const { data: existingParent } = await supabase
      .from('parents')
      .select('id, notes')
      .eq('profile_id', profileId)
      .maybeSingle();

    let prevNotes: Record<string, any> = {};
    try {
      if (existingParent?.notes) {
        prevNotes =
          typeof existingParent.notes === 'string'
            ? JSON.parse(existingParent.notes)
            : existingParent.notes;
      }
    } catch {
      prevNotes = {};
    }

    const parentNotes = JSON.stringify({
      ...prevNotes,
      child_nisn: cleanChildNisn || prevNotes.child_nisn || '',
      child_kelas: params.childKelas || params.kelas || prevNotes.child_kelas || '',
      updated_at: new Date().toISOString(),
    });

    let parentId = existingParent?.id as string | undefined;
    if (!parentId) {
      const { data: insParent, error: pInsErr } = await supabase
        .from('parents')
        .insert({
          profile_id: profileId,
          relation: relationVal,
          occupation: params.occupation?.trim() || null,
          notes: parentNotes,
        })
        .select('id')
        .single();
      if (pInsErr) throw pInsErr;
      parentId = insParent.id;
    } else {
      const { error: pUpdErr } = await supabase
        .from('parents')
        .update({
          relation: relationVal,
          occupation: params.occupation?.trim() || null,
          notes: parentNotes,
        })
        .eq('id', parentId);
      if (pUpdErr) throw pUpdErr;
    }

    // Link child in parent_student
    let studentId = params.childStudentId;
    if (!studentId && cleanChildNisn.length >= 4) {
      const { data: childRow } = await supabase
        .from('students')
        .select('id')
        .eq('nisn', cleanChildNisn)
        .maybeSingle();
      studentId = childRow?.id;
    }

    if (parentId && studentId) {
      const { data: existingLink } = await supabase
        .from('parent_student')
        .select('id')
        .eq('parent_id', parentId)
        .eq('student_id', studentId)
        .maybeSingle();

      if (!existingLink?.id) {
        const { error: linkErr } = await supabase
          .from('parent_student')
          .insert({ parent_id: parentId, student_id: studentId });
        if (linkErr) throw linkErr;
      }
    }
  }

  return {
    userId,
    email: effectiveEmail,
    status,
    message:
      status === 'created'
        ? `Akun ${params.role === 'ortu' ? 'Orang Tua' : 'Siswa'} berhasil dibuat (${effectiveEmail}).`
        : `Data akun ${params.role === 'ortu' ? 'Orang Tua' : 'Siswa'} berhasil diperbarui.`,
  };
}

export async function updateStudentRecordByTeacher(
  student: any,
  updates: {
    full_name: string;
    nisn: string;
    nis: string;
    phone: string;
    address: string;
    jenjang: string;
    jurusan: string;
    kelas: string;
    parentName?: string;
  }
) {
  if (!student?.profile_id || !student?.id) {
    throw new Error('Data profil siswa tidak lengkap.');
  }

  const { error: profErr } = await supabase
    .from('user_profiles')
    .update({
      full_name: updates.full_name.trim(),
      phone: updates.phone.trim() || null,
      address: updates.address.trim() || null,
    })
    .eq('id', student.profile_id);
  if (profErr) throw profErr;

  let prevNotes: Record<string, any> = {};
  try {
    if (student.notes) {
      prevNotes = typeof student.notes === 'string' ? JSON.parse(student.notes) : student.notes;
    }
  } catch {
    prevNotes = {};
  }

  const nextNotes = {
    ...prevNotes,
    jenjang: updates.jenjang.trim(),
    jurusan: updates.jurusan.trim(),
    kelas: updates.kelas.trim(),
    ...(updates.parentName !== undefined ? { name: updates.parentName.trim() } : {}),
  };

  const eduLevel =
    updates.jenjang.toUpperCase().includes('SMP') || isSmpClassName(updates.kelas) ? 'SMP' : 'SMA';

  const { error: stErr } = await supabase
    .from('students')
    .update({
      nisn: updates.nisn.trim() || null,
      nis: updates.nis.trim() || null,
      education_level: eduLevel,
      notes: JSON.stringify(nextNotes),
    })
    .eq('id', student.id);
  if (stErr) throw stErr;
}

export async function bulkUpdateStudentsByTeacher(
  studentsList: any[],
  updates: {
    jenjang?: string;
    jurusan?: string;
    kelas?: string;
  }
) {
  for (const st of studentsList) {
    let prevNotes: Record<string, any> = {};
    try {
      if (st.notes) {
        prevNotes = typeof st.notes === 'string' ? JSON.parse(st.notes) : st.notes;
      }
    } catch {
      prevNotes = {};
    }

    const nextJenjang = updates.jenjang || prevNotes.jenjang || st.jenjang || 'SMK Budi Utomo';
    const nextJurusan = updates.jurusan || prevNotes.jurusan || st.jurusan || '';
    const nextKelas = updates.kelas || prevNotes.kelas || st.kelas || '';
    const eduLevel =
      String(nextJenjang).toUpperCase().includes('SMP') || isSmpClassName(nextKelas)
        ? 'SMP'
        : 'SMA';

    const { error } = await supabase
      .from('students')
      .update({
        education_level: eduLevel,
        notes: JSON.stringify({
          ...prevNotes,
          jenjang: nextJenjang,
          jurusan: nextJurusan,
          kelas: nextKelas,
        }),
      })
      .eq('id', st.id);
    if (error) throw error;
  }
}
