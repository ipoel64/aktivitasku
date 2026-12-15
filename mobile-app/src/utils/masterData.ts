import { supabase } from './supabase';

export const KNOWN_ADMIN_ID = '6d106817-03c9-4bc2-a98f-6eb8b6973774';

export interface MasterDataConfig {
  jenjang: string[];
  kelas: string[];
  jurusan: string[];
  agama: string[];
  suku: string[];
}

export const DEFAULT_MASTER_DATA: MasterDataConfig = {
  jenjang: ['SMP Budi Utomo', 'SMK Budi Utomo'],
  kelas: [
    'Kelas VIIa',
    'Kelas VIIb',
    'Kelas VIIc',
    'Kelas VIIIa',
    'Kelas VIIIb',
    'Kelas VIIIc',
    'Kelas IXa',
    'Kelas IXb',
    'Kelas IXc',
    'X Bisnis Digital',
    'XI Bisnis Digital',
    'XII Bisnis Digital',
    'X Rekayasa Perangkat Lunak',
    'XI Rekayasa Perangkat Lunak',
    'XII Rekayasa Perangkat Lunak',
    'X Teknik Komputer & Jaringan',
    'XI Teknik Komputer & Jaringan',
    'XII Teknik Komputer & Jaringan',
  ],
  jurusan: [
    'Umum (SMP)',
    'Bisnis Digital',
    'Rekayasa Perangkat Lunak',
    'Teknik Komputer & Jaringan',
    'Akuntansi & Keuangan Lembaga',
  ],
  agama: ['Islam', 'Kristen Protestan', 'Katolik', 'Hindu', 'Buddha', 'Konghucu'],
  suku: ['Jawa', 'Sunda', 'Batak', 'Melayu', 'Minang', 'Bugis', 'Banjar', 'Aceh', 'Lainnya'],
};

let cachedMasterData: MasterDataConfig | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

function mergeUnique(primary: unknown, fallback: string[]): string[] {
  if (!Array.isArray(primary) || primary.length === 0) return [...fallback];
  const cleaned = primary
    .map((item) => String(item || '').trim())
    .filter(Boolean);
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...fallback];
}

function parseAddressConfig(addressRaw: unknown): MasterDataConfig | null {
  if (!addressRaw || typeof addressRaw !== 'string') return null;
  try {
    const parsed = JSON.parse(addressRaw);
    const md = parsed?.master_data;
    if (!md || typeof md !== 'object') return null;
    return {
      jenjang: mergeUnique(md.jenjang, DEFAULT_MASTER_DATA.jenjang),
      kelas: mergeUnique(md.kelas, DEFAULT_MASTER_DATA.kelas),
      jurusan: mergeUnique(md.jurusan, DEFAULT_MASTER_DATA.jurusan),
      agama: mergeUnique(md.agama, DEFAULT_MASTER_DATA.agama),
      suku: mergeUnique(md.suku, DEFAULT_MASTER_DATA.suku),
    };
  } catch {
    return null;
  }
}

export async function loadMasterData(forceRefresh = false): Promise<MasterDataConfig> {
  if (!forceRefresh && cachedMasterData && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedMasterData;
  }

  try {
    const { data: primaryAdmin } = await supabase
      .from('user_profiles')
      .select('address')
      .eq('user_id', KNOWN_ADMIN_ID)
      .maybeSingle();

    const parsedPrimary = parseAddressConfig(primaryAdmin?.address);
    if (parsedPrimary) {
      cachedMasterData = parsedPrimary;
      cachedAt = Date.now();
      return cachedMasterData;
    }

    const { data: adminUsers } = await supabase
      .from('users')
      .select('id')
      .eq('role', 'admin')
      .limit(5);

    if (adminUsers && adminUsers.length > 0) {
      const adminIds = adminUsers.map((u: any) => u.id);
      const { data: adminProfiles } = await supabase
        .from('user_profiles')
        .select('address')
        .in('user_id', adminIds);

      for (const prof of adminProfiles || []) {
        const parsed = parseAddressConfig(prof?.address);
        if (parsed) {
          cachedMasterData = parsed;
          cachedAt = Date.now();
          return cachedMasterData;
        }
      }
    }
  } catch (e) {
    console.warn('loadMasterData fallback:', e);
  }

  cachedMasterData = DEFAULT_MASTER_DATA;
  cachedAt = Date.now();
  return DEFAULT_MASTER_DATA;
}

export function isSmpClassLabel(label: string): boolean {
  const clean = String(label || '').trim();
  return (
    /^kelas\s*(vii|viii|ix|7|8|9)/i.test(clean) ||
    /^(vii|viii|ix|7|8|9)[a-z0-9\s-]*$/i.test(clean)
  );
}

const JURUSAN_KEYWORDS: Record<string, string[]> = {
  'bisnis digital': ['bisnis digital', 'bd'],
  'rekayasa perangkat lunak': ['rekayasa perangkat lunak', 'rpl'],
  'teknik komputer & jaringan': ['teknik komputer', 'tkj', 'jaringan'],
  'akuntansi & keuangan lembaga': ['akuntansi', 'akl'],
};

export function inferKelasForSelection(
  allKelas: string[],
  jenjang?: string,
  jurusan?: string,
  showAll = false
): string[] {
  const uniqueKelas = Array.from(new Set((allKelas || []).filter(Boolean)));
  if (showAll || !jenjang || jenjang === '-') return uniqueKelas;

  const isSmp = jenjang.toUpperCase().includes('SMP');
  if (isSmp) {
    const smpOnly = uniqueKelas.filter((k) => isSmpClassLabel(k));
    return smpOnly.length > 0 ? smpOnly : uniqueKelas;
  }

  // SMK / SMA: exclude explicit SMP classes
  const nonSmp = uniqueKelas.filter((k) => !isSmpClassLabel(k));
  const pool = nonSmp.length > 0 ? nonSmp : uniqueKelas;

  const jurClean = String(jurusan || '').trim().toLowerCase();
  if (!jurClean || jurClean === '-' || jurClean.includes('umum')) {
    return pool;
  }

  const mappedAliases = JURUSAN_KEYWORDS[jurClean] || [];
  const words = jurClean.split(/\s+/).filter((w) => w.length >= 3);

  const matched = pool.filter((k) => {
    const kl = k.toLowerCase();
    if (kl.includes(jurClean)) return true;
    if (mappedAliases.some((alias) => kl.includes(alias))) return true;
    return words.length > 0 && words.some((w) => kl.includes(w));
  });

  return matched.length > 0 ? matched : pool;
}

export function inferJurusanForJenjang(allJurusan: string[], jenjang?: string): string[] {
  const unique = Array.from(new Set((allJurusan || []).filter(Boolean)));
  if (!jenjang || jenjang === '-') return unique;
  const isSmp = jenjang.toUpperCase().includes('SMP');
  if (isSmp) {
    const smpOpts = unique.filter((j) => j.toLowerCase().includes('smp') || j.toLowerCase().includes('umum'));
    return smpOpts.length > 0 ? smpOpts : ['Umum (SMP)'];
  }
  const nonSmp = unique.filter((j) => !j.toLowerCase().includes('umum (smp)'));
  return nonSmp.length > 0 ? nonSmp : unique;
}
