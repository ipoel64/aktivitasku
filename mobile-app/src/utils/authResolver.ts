import { supabase } from './supabase';

/**
 * Resolves an identifier (Email or NISN) for mobile app students
 * to the actual registered authentication email in Supabase.
 */
export async function resolveStudentLoginIdentifier(rawInput: string): Promise<string> {
  const clean = (rawInput || '').trim();
  if (!clean) return '';

  // 1. If it's already an email, return lowercase
  if (clean.includes('@')) {
    return clean.toLowerCase();
  }

  // 2. Normalize digits
  const digitsOnly = clean.replace(/[\s.-]/g, '');

  try {
    // 3. Search in students table by NISN
    const { data: stuList } = await supabase
      .from('students')
      .select('nisn, user_profiles(user_id, users(email))')
      .eq('nisn', digitsOnly)
      .limit(1);

    if (stuList && stuList.length > 0) {
      const email = (stuList[0].user_profiles as any)?.users?.email;
      if (email) return String(email).toLowerCase().trim();
    }

    // 4. Check notes JSON fallback
    const { data: notesStuList } = await supabase
      .from('students')
      .select('notes, user_profiles(user_id, users(email))')
      .ilike('notes', `%"nisn":"${digitsOnly}"%`)
      .limit(1);

    if (notesStuList && notesStuList.length > 0) {
      const email = (notesStuList[0].user_profiles as any)?.users?.email;
      if (email) return String(email).toLowerCase().trim();
    }
  } catch (err) {
    console.warn('Gagal mencari akun siswa melalui NISN:', err);
  }

  // 5. Fallback virtual alias for students without personal email
  return `${digitsOnly}@siswa.budiutomo.id`;
}

/**
 * Generates an internal virtual email for a student using their NISN.
 */
export function generateStudentVirtualEmail(nisn: string): string {
  const clean = nisn.replace(/[\s.-]/g, '').trim();
  return `${clean}@siswa.budiutomo.id`;
}

/**
 * Generates a virtual email for a parent linked to their child's NISN.
 */
export function generateParentVirtualEmail(childNisn: string): string {
  const clean = childNisn.replace(/[\s.-]/g, '').trim();
  return `ortu.${clean}@ortu.budiutomo.id`;
}

/**
 * Resolves a parent identifier (Email, child NISN, or parent phone)
 * to their actual Supabase auth email.
 */
export async function resolveParentLoginIdentifier(rawInput: string): Promise<string> {
  const clean = (rawInput || '').trim();
  if (!clean) return '';

  if (clean.includes('@')) {
    return clean.toLowerCase();
  }

  const digitsOnly = clean.replace(/[\s.-]/g, '');

  try {
    // 1. Check virtual email pattern first in public.users
    const virtualCandidate = `ortu.${digitsOnly}@ortu.budiutomo.id`;
    const { data: uDirect } = await supabase
      .from('users')
      .select('email, role')
      .ilike('email', virtualCandidate)
      .maybeSingle();
    if (uDirect?.email) return String(uDirect.email).toLowerCase().trim();

    // 2. Check linked parent by child's NISN via parent_student
    const { data: childSt } = await supabase
      .from('students')
      .select('id, parent_student(parents(profile_id, user_profiles(user_id, users(email, role))))')
      .eq('nisn', digitsOnly)
      .maybeSingle();

    const links = (childSt as any)?.parent_student;
    const firstLink = Array.isArray(links) ? links[0] : links;
    const linkedEmail = firstLink?.parents?.user_profiles?.users?.email;
    if (linkedEmail) return String(linkedEmail).toLowerCase().trim();

    // 3. Check parents.notes containing child_nisn
    const { data: noteParents } = await supabase
      .from('parents')
      .select('notes, user_profiles(user_id, users(email, role))')
      .ilike('notes', `%"child_nisn":"${digitsOnly}"%`)
      .limit(1);
    if (noteParents && noteParents.length > 0) {
      const nEmail = (noteParents[0].user_profiles as any)?.users?.email;
      if (nEmail) return String(nEmail).toLowerCase().trim();
    }

    // 4. Check user_profiles.phone matching digits for 'ortu' role
    if (digitsOnly.length >= 8) {
      const { data: phoneProfs } = await supabase
        .from('user_profiles')
        .select('users!inner(email, role)')
        .eq('phone', digitsOnly)
        .limit(3);
      const ortuProf = (phoneProfs || []).find((p: any) => p?.users?.role === 'ortu');
      if (ortuProf) {
        return String((ortuProf as any).users.email).toLowerCase().trim();
      }
    }
  } catch (err) {
    console.warn('Gagal mencari akun orang tua:', err);
  }

  return generateParentVirtualEmail(digitsOnly);
}
