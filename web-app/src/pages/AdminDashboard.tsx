import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { supabase } from '../utils/supabase';
import {
  UserPlus,
  LogOut,
  CheckCircle,
  XCircle,
  Search,
  Shield,
  BookOpen,
  GraduationCap,
  Download,
  Edit3,
  Building2,
  Award,
  Plus,
  X,
  LayoutDashboard,
  Filter,
  FileSpreadsheet,
  CheckSquare,
  Square,
  Layers,
  Palette,
  ArrowUp,
  ArrowDown,
  Trash2,
  Save,
  CheckCircle2,
  Upload,
  MapPin,
  Copy,
  Check,
  RefreshCw,
  SkipForward,
  Smartphone,
} from 'lucide-react';
import { provisionStudentOrParentAccount } from '../utils/provisionHelper';
import {
  loadMasterData,
  loadLandingConfig,
  loadSchoolLocationConfig,
  saveAppConfig,
  DEFAULT_MASTER_DATA,
  DEFAULT_LANDING_CONFIG,
  DEFAULT_SCHOOL_CONFIG,
} from '../utils/appConfig';
import type {
  MasterDataConfig,
  LandingPageConfig,
  KaihSlideConfig,
  SchoolLocationConfig,
} from '../utils/appConfig';
import { isVirtualEmail } from '../utils/authResolver';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://zshxtebkopkvhdthavhb.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_BWHkngZK_Qym3GwhsJfTYQ___iWtw-n';

export function parseTeacherClasses(teacherRow: any): string[] {
  if (!teacherRow) return [];
  try {
    if (teacherRow.certifications) {
      const parsed = JSON.parse(teacherRow.certifications);
      if (Array.isArray(parsed?.assigned_classes)) {
        return parsed.assigned_classes;
      }
    }
  } catch {
    if (typeof teacherRow.certifications === 'string' && teacherRow.certifications.trim()) {
      return teacherRow.certifications.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

export function parseStudentNotes(studentRow: any): Record<string, any> {
  if (!studentRow?.notes) return {};
  try {
    return typeof studentRow.notes === 'string' ? JSON.parse(studentRow.notes) : studentRow.notes;
  } catch {
    return {};
  }
}

type ImportConflictMode = 'overwrite' | 'fill_empty' | 'skip';

interface BulkImportRow {
  full_name: string;
  email: string;
  password: string;
  role: 'siswa' | 'guru' | 'kepsek' | 'yayasan' | 'admin';
  kelas: string;
  jurusan: string;
  jenjang: string;
  extra: string;
  nik?: string;
  existingUserId?: string;
  existingMatchedBy?: 'email' | 'nisn' | 'nik';
  status?: 'pending' | 'success' | 'updated' | 'skipped' | 'error';
  message?: string;
}

export default function AdminDashboard() {
  const navigate = useNavigate();

  // Active Main Tab: 'users' | 'master_data' | 'school_location' | 'landing_page' | 'app_version'
  const [activeMainTab, setActiveMainTab] = useState<'users' | 'master_data' | 'school_location' | 'landing_page' | 'app_version'>('users');

  // App Version Config (Play Store Force Update)
  const [versionConfig, setVersionConfig] = useState({
    latest_version: '1.2.0',
    min_required_version: '1.2.0',
    force_update: true,
    play_store_url: 'https://play.google.com/store/apps/details?id=com.budiutomo.aktivitasku',
    release_notes: 'Pembaruan wajib AKTIVITAS.KU v1.2.0',
  });
  const [savingVersion, setSavingVersion] = useState(false);

  // Master Data & Landing Page Config & School Location State
  const [masterData, setMasterData] = useState<MasterDataConfig>(DEFAULT_MASTER_DATA);
  const [landingConfig, setLandingConfig] = useState<LandingPageConfig>(DEFAULT_LANDING_CONFIG);
  const [schoolConfig, setSchoolConfig] = useState<SchoolLocationConfig>(DEFAULT_SCHOOL_CONFIG);
  const [savingConfig, setSavingConfig] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // New item inputs for master data
  const [newJenjangInput, setNewJenjangInput] = useState('');
  const [newKelasInput, setNewKelasInput] = useState('');
  const [newJurusanInput, setNewJurusanInput] = useState('');
  const [newAgamaInput, setNewAgamaInput] = useState('');
  const [newSukuInput, setNewSukuInput] = useState('');

  // Users State
  const [users, setUsers] = useState<any[]>([]);
  const [teachersMap, setTeachersMap] = useState<Record<string, any>>({});
  const [studentsMap, setStudentsMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRole, setSelectedRole] = useState('all');
  const [selectedClassFilter, setSelectedClassFilter] = useState('all');

  // Copy to Clipboard Indicator State
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyText = (text: string, key: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    showToast(`✅ ${label} berhasil disalin! (${text})`);
    setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 2000);
  };

  // Create User Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<'siswa' | 'guru' | 'kepsek' | 'yayasan' | 'admin' | 'ortu'>('guru');
  const [newParentChildNisn, setNewParentChildNisn] = useState('');
  const [newParentRelation, setNewParentRelation] = useState<'Ayah' | 'Ibu' | 'Wali'>('Wali');
  const [newParentOccupation, setNewParentOccupation] = useState('');
  const [newTeacherNik, setNewTeacherNik] = useState('');
  const [newTeacherClasses, setNewTeacherClasses] = useState<string[]>([]);
  const [newTeacherAllClasses, setNewTeacherAllClasses] = useState(false);
  const [newTeacherSubjects, setNewTeacherSubjects] = useState('');
  const [newTeacherPosition, setNewTeacherPosition] = useState('Guru / Wali Kelas');
  const [newStudentJenjang, setNewStudentJenjang] = useState('SMK Budi Utomo');
  const [newStudentKelas, setNewStudentKelas] = useState('XI Bisnis Digital');
  const [newStudentJurusan, setNewStudentJurusan] = useState('Bisnis Digital');
  const [newStudentNisn, setNewStudentNisn] = useState('');
  const [customClassInput, setCustomClassInput] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit User Modal State
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<'siswa' | 'guru' | 'kepsek' | 'yayasan' | 'admin' | 'ortu'>('guru');
  const [editTeacherNik, setEditTeacherNik] = useState('');
  const [editTeacherClasses, setEditTeacherClasses] = useState<string[]>([]);
  const [editTeacherAllClasses, setEditTeacherAllClasses] = useState(false);
  const [editTeacherSubjects, setEditTeacherSubjects] = useState('');
  const [editTeacherPosition, setEditTeacherPosition] = useState('');
  const [editStudentJenjang, setEditStudentJenjang] = useState('SMK Budi Utomo');
  const [editStudentKelas, setEditStudentKelas] = useState('');
  const [editStudentJurusan, setEditStudentJurusan] = useState('');
  const [editStudentNisn, setEditStudentNisn] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Bulk Import Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [importRows, setImportRows] = useState<BulkImportRow[]>([]);
  const [importConflictMode, setImportConflictMode] = useState<ImportConflictMode>('overwrite');
  const [importOverwritePassword, setImportOverwritePassword] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });

  // Bulk Selection & Bulk Edit State
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkApplying, setBulkApplying] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });

  // Fields to update in Bulk Edit
  const [bulkUpdateClass, setBulkUpdateClass] = useState(true);
  const [bulkTargetClass, setBulkTargetClass] = useState('');
  const [bulkCustomClass, setBulkCustomClass] = useState('');
  const [bulkTeacherClassMode, setBulkTeacherClassMode] = useState<'add' | 'replace'>('replace');

  const [bulkUpdateJurusan, setBulkUpdateJurusan] = useState(false);
  const [bulkTargetJurusan, setBulkTargetJurusan] = useState('');
  const [bulkCustomJurusan, setBulkCustomJurusan] = useState('');

  const [bulkUpdateJenjang, setBulkUpdateJenjang] = useState(false);
  const [bulkTargetJenjang, setBulkTargetJenjang] = useState('');

  const [bulkUpdateStatus, setBulkUpdateStatus] = useState(false);
  const [bulkTargetStatus, setBulkTargetStatus] = useState<'active' | 'inactive'>('active');

  useEffect(() => {
    fetchAllData();
    loadConfigs();
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  };

  const loadConfigs = async () => {
    const [m, l, s, vRes] = await Promise.all([
      loadMasterData(),
      loadLandingConfig(),
      loadSchoolLocationConfig(),
      supabase.from('app_version_config').select('*').eq('id', 1).maybeSingle(),
    ]);
    setMasterData(m);
    setLandingConfig(l);
    setSchoolConfig(s);
    if (vRes?.data) {
      setVersionConfig({
        latest_version: vRes.data.latest_version || '1.2.0',
        min_required_version: vRes.data.min_required_version || '1.2.0',
        force_update: vRes.data.force_update !== false,
        play_store_url: vRes.data.play_store_url || 'https://play.google.com/store/apps/details?id=com.budiutomo.aktivitasku',
        release_notes: vRes.data.release_notes || '',
      });
    }
  };

  const handleSaveVersionConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVersion(true);
    try {
      const { error } = await supabase.from('app_version_config').upsert(
        {
          id: 1,
          latest_version: versionConfig.latest_version.trim(),
          min_required_version: versionConfig.min_required_version.trim(),
          force_update: versionConfig.force_update,
          play_store_url: versionConfig.play_store_url.trim(),
          release_notes: versionConfig.release_notes.trim(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (error) throw error;
      showToast('✅ Pengaturan versi & Force Update Play Store berhasil disimpan!');
    } catch (err: any) {
      alert('Gagal menyimpan pengaturan versi: ' + err.message);
    } finally {
      setSavingVersion(false);
    }
  };

  const handleSaveSchoolLocation = async () => {
    setSavingConfig(true);
    try {
      await saveAppConfig({ schoolLocation: schoolConfig });
      showToast('🎉 Berhasil menyimpan koordinat & lokasi sekolah!');
    } catch (err: any) {
      alert('Gagal menyimpan lokasi sekolah: ' + err.message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUploadImageFile = (
    file: File,
    onSuccess: (url: string) => void
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = reader.result as string;
      try {
        const fileExt = file.name.split('.').pop() || 'jpg';
        const fileName = `landing_${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const { data, error } = await supabase.storage.from('public_assets').upload(fileName, file, {
          cacheControl: '3600',
          upsert: true,
        });
        if (!error && data) {
          const { data: pub } = supabase.storage.from('public_assets').getPublicUrl(fileName);
          if (pub?.publicUrl) {
            onSuccess(pub.publicUrl);
            showToast('✅ Berhasil mengunggah gambar ke server penyimpanan!');
            return;
          }
        }
      } catch {
        // fallback to data URL
      }
      onSuccess(rawDataUrl);
      showToast('✅ Berhasil memuat gambar dari komputer!');
    };
    reader.readAsDataURL(file);
  };

  const fetchAllData = async () => {
    setLoading(true);
    const [usersRes, teachersRes, studentsRes] = await Promise.all([
      supabase
        .from('users')
        .select(`
          id, email, role, is_active, created_at,
          user_profiles (id, full_name, phone, photo_url)
        `)
        .order('created_at', { ascending: false }),
      supabase.from('teachers').select('*'),
      supabase.from('students').select('*'),
    ]);

    if (usersRes.data) {
      setUsers(usersRes.data);
    }

    const tMap: Record<string, any> = {};
    (teachersRes.data || []).forEach((t: any) => {
      if (t.profile_id) tMap[t.profile_id] = t;
    });
    setTeachersMap(tMap);

    const sMap: Record<string, any> = {};
    (studentsRes.data || []).forEach((s: any) => {
      if (s.profile_id) sMap[s.profile_id] = s;
    });
    setStudentsMap(sMap);

    setLoading(false);
  };

  // Combine Master Data classes with any existing classes
  const allAvailableClasses = useMemo(() => {
    const set = new Set<string>(masterData.kelas);
    Object.values(studentsMap).forEach((s: any) => {
      const notes = parseStudentNotes(s);
      if (notes.kelas) set.add(notes.kelas);
    });
    Object.values(teachersMap).forEach((t: any) => {
      parseTeacherClasses(t).forEach((c) => {
        if (c !== 'SEMUA_KELAS') set.add(c);
      });
    });
    return Array.from(set);
  }, [masterData.kelas, studentsMap, teachersMap]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const toggleUserStatus = async (id: string, currentStatus: boolean) => {
    const { error } = await supabase
      .from('users')
      .update({ is_active: !currentStatus })
      .eq('id', id);

    if (!error) {
      setUsers(users.map((u) => (u.id === id ? { ...u, is_active: !currentStatus } : u)));
    }
  };

  // ================= MASTER DATA ACTIONS =================
  const addMasterItem = (type: keyof MasterDataConfig, value: string, setter: (v: string) => void) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (masterData[type].includes(trimmed)) {
      alert(`Data "${trimmed}" sudah ada di daftar.`);
      return;
    }
    setMasterData({
      ...masterData,
      [type]: [...masterData[type], trimmed],
    });
    setter('');
  };

  const removeMasterItem = (type: keyof MasterDataConfig, value: string) => {
    if (confirm(`Hapus "${value}" dari daftar ${type}?`)) {
      setMasterData({
        ...masterData,
        [type]: masterData[type].filter((item) => item !== value),
      });
    }
  };

  const handleSaveMasterData = async () => {
    setSavingConfig(true);
    try {
      await saveAppConfig({ masterData });
      showToast('Master Data sekolah berhasil disimpan dan disinkronkan ke seluruh aplikasi!');
    } catch (err: any) {
      alert('Gagal menyimpan Master Data: ' + err.message);
    } finally {
      setSavingConfig(false);
    }
  };

  // ================= LANDING PAGE ACTIONS =================
  const handleSaveLandingPage = async () => {
    setSavingConfig(true);
    try {
      await saveAppConfig({ landingConfig });
      showToast('Tampilan Landing Page berhasil disimpan dan langsung tayang di portal web!');
    } catch (err: any) {
      alert('Gagal menyimpan Pengaturan Landing Page: ' + err.message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddSlide = () => {
    const newSlide: KaihSlideConfig = {
      id: `slide-${Date.now()}`,
      order: (landingConfig.slides?.length || 0) + 1,
      title: 'Kegiatan Siswa 7 KAIH Baru',
      habit: 'Kebiasaan Baru',
      image: 'https://images.unsplash.com/photo-1577896851231-70ef18881754?auto=format&fit=crop&w=1400&q=80',
      quote: 'Karakter hebat terwujud dari kebiasaan baik setiap hari.',
    };
    setLandingConfig({
      ...landingConfig,
      slides: [...(landingConfig.slides || []), newSlide],
    });
  };

  const handleUpdateSlide = (idx: number, field: keyof KaihSlideConfig, value: any) => {
    const updated = [...(landingConfig.slides || [])];
    updated[idx] = { ...updated[idx], [field]: value };
    setLandingConfig({ ...landingConfig, slides: updated });
  };

  const handleMoveSlide = (idx: number, direction: 'up' | 'down') => {
    const list = [...(landingConfig.slides || [])];
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;

    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;

    // re-assign order
    list.forEach((s, i) => {
      s.order = i + 1;
    });

    setLandingConfig({ ...landingConfig, slides: list });
  };

  const handleDeleteSlide = (idx: number) => {
    if (confirm('Hapus slide ini dari landing page?')) {
      const list = [...(landingConfig.slides || [])].filter((_, i) => i !== idx);
      list.forEach((s, i) => {
        s.order = i + 1;
      });
      setLandingConfig({ ...landingConfig, slides: list });
    }
  };

  // ================= SERVER-SIDE ADMIN PROVISIONING (BEBAS RATE LIMIT) =================
  const callAdminProvisionEdgeFunction = async (payload: {
    mode: ImportConflictMode;
    overwritePassword?: boolean;
    rows: Array<{
      index?: number;
      full_name: string;
      email: string;
      password?: string;
      role: 'siswa' | 'guru' | 'kepsek' | 'yayasan' | 'admin';
      kelas?: string;
      jurusan?: string;
      jenjang?: string;
      extra?: string;
      nik?: string;
      position?: string;
      teacherClasses?: string[];
    }>;
  }): Promise<
    Array<{
      index?: number;
      email: string;
      status: 'success' | 'updated' | 'skipped' | 'error';
      message: string;
      userId?: string;
    }>
  > => {
    let {
      data: { session },
    } = await supabase.auth.getSession();

    const nowSec = Math.floor(Date.now() / 1000);
    if (!session?.access_token || (session.expires_at && session.expires_at - nowSec < 60)) {
      const refreshed = await supabase.auth.refreshSession();
      session = refreshed.data.session;
    }

    if (!session?.access_token) {
      throw new Error('Sesi Administrator tidak ditemukan atau sudah habis. Silakan login ulang.');
    }

    const res = await fetch(`${supabaseUrl}/functions/v1/admin-provision-users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || data?.message || `Gagal memanggil server impor (HTTP ${res.status}).`);
    }

    return Array.isArray(data?.results) ? data.results : [];
  };

  // ================= SINGLE ACCOUNT PROVISIONING =================
  const provisionSingleAccount = async (params: {
    email?: string;
    password: string;
    fullName: string;
    role: 'siswa' | 'guru' | 'kepsek' | 'yayasan' | 'admin';
    teacherClasses?: string[];
    teacherSubjects?: string;
    teacherPosition?: string;
    teacherNik?: string;
    studentJenjang?: string;
    studentKelas?: string;
    studentJurusan?: string;
    studentNisn?: string;
  }) => {
    let effectiveEmail = params.email?.trim() || '';
    if (!effectiveEmail) {
      if (params.role === 'siswa') {
        const cleanNisn = (params.studentNisn || '').replace(/\D/g, '');
        effectiveEmail = cleanNisn ? `${cleanNisn}@siswa.budiutomo.id` : `${Date.now()}@siswa.budiutomo.id`;
      } else {
        const cleanNik = (params.teacherNik || '').replace(/\D/g, '');
        const cleanName = params.fullName.toLowerCase().replace(/[^a-z0-9]/g, '');
        effectiveEmail = cleanNik ? `${cleanNik}@guru.budiutomo.id` : `${cleanName || 'guru'}@guru.budiutomo.id`;
      }
    }

    const results = await callAdminProvisionEdgeFunction({
      mode: 'skip',
      rows: [
        {
          index: 0,
          full_name: params.fullName,
          email: effectiveEmail,
          password: params.password,
          role: params.role,
          kelas: params.role === 'siswa' ? params.studentKelas : undefined,
          jurusan: params.studentJurusan,
          jenjang: params.studentJenjang,
          extra: params.role === 'siswa' ? params.studentNisn : params.teacherSubjects,
          nik: params.teacherNik,
          position: params.teacherPosition,
          teacherClasses: params.teacherClasses,
        },
      ],
    });

    const first = results[0];
    if (!first) {
      throw new Error('Tidak ada respons dari server saat membuat akun.');
    }
    if (first.status === 'skipped') {
      throw new Error('Akun dengan Email, NISN, atau NIK tersebut sudah terdaftar di sistem.');
    }
    if (first.status === 'error') {
      throw new Error(first.message || 'Gagal membuat akun baru.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      if (newRole === 'ortu') {
        if (!newParentChildNisn.trim()) {
          alert('Masukkan NISN Anak yang akan dipantau oleh akun Orang Tua.');
          setCreating(false);
          return;
        }
        await provisionStudentOrParentAccount({
          role: 'ortu',
          fullName: newFullName,
          email: newEmail.trim() || undefined,
          password: newPassword,
          childNisn: newParentChildNisn,
          relation: newParentRelation,
          occupation: newParentOccupation,
        });
        setShowAddModal(false);
        setNewEmail('');
        setNewPassword('');
        setNewFullName('');
        setNewParentChildNisn('');
        setNewParentOccupation('');
        await fetchAllData();
        showToast(`Akun Orang Tua ${newFullName} berhasil dibuat!`);
        return;
      }

      const finalTeacherClasses = newTeacherAllClasses ? ['SEMUA_KELAS'] : newTeacherClasses;
      if (newRole === 'guru' && finalTeacherClasses.length === 0) {
        alert('Pilih minimal 1 kelas yang diajar oleh Guru ini (atau centang "Semua Kelas").');
        setCreating(false);
        return;
      }

      await provisionSingleAccount({
        email: newEmail,
        password: newPassword,
        fullName: newFullName,
        role: newRole,
        teacherClasses: finalTeacherClasses,
        teacherSubjects: newTeacherSubjects,
        teacherPosition: newTeacherPosition,
        teacherNik: newTeacherNik,
        studentJenjang: newStudentJenjang,
        studentKelas: newStudentKelas,
        studentJurusan: newStudentJurusan,
        studentNisn: newStudentNisn,
      });

      setShowAddModal(false);
      setNewEmail('');
      setNewPassword('');
      setNewFullName('');
      setNewTeacherNik('');
      setNewTeacherClasses([]);
      setNewTeacherAllClasses(false);
      setNewTeacherSubjects('');
      setNewStudentNisn('');
      await fetchAllData();
      showToast(`Akun ${newFullName} (${newRole.toUpperCase()}) berhasil dibuat!`);
    } catch (error: any) {
      alert('Gagal membuat pengguna: ' + error.message);
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: any) => {
    const profileObj = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
    const profileId = profileObj?.id;
    setEditingUser({ ...u, profileId, profileObj });
    setEditFullName(profileObj?.full_name || '');
    setEditRole(u.role);

    if (u.role === 'guru' && profileId) {
      const tRow = teachersMap[profileId];
      const classes = parseTeacherClasses(tRow);
      if (classes.includes('SEMUA_KELAS')) {
        setEditTeacherAllClasses(true);
        setEditTeacherClasses([]);
      } else {
        setEditTeacherAllClasses(false);
        setEditTeacherClasses(classes);
      }
      setEditTeacherNik(tRow?.nik || '');
      setEditTeacherSubjects(tRow?.subjects || '');
      setEditTeacherPosition(tRow?.position || 'Guru / Wali Kelas');
    } else {
      setEditTeacherAllClasses(false);
      setEditTeacherClasses([]);
      setEditTeacherNik('');
      setEditTeacherSubjects('');
      setEditTeacherPosition('Guru / Wali Kelas');
    }

    if (u.role === 'siswa' && profileId) {
      const sRow = studentsMap[profileId];
      const notes = parseStudentNotes(sRow);
      setEditStudentJenjang(notes.jenjang || masterData.jenjang[0] || 'SMK Budi Utomo');
      setEditStudentKelas(notes.kelas || masterData.kelas[0] || 'XI Bisnis Digital');
      setEditStudentJurusan(notes.jurusan || masterData.jurusan[0] || 'Bisnis Digital');
      setEditStudentNisn(sRow?.nisn || '');
    } else {
      setEditStudentJenjang(masterData.jenjang[0] || 'SMK Budi Utomo');
      setEditStudentKelas(masterData.kelas[0] || 'XI Bisnis Digital');
      setEditStudentJurusan(masterData.jurusan[0] || 'Bisnis Digital');
      setEditStudentNisn('');
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);

    try {
      const { error: uErr } = await supabase
        .from('users')
        .update({ role: editRole })
        .eq('id', editingUser.id);
      if (uErr) throw uErr;

      let profileId = editingUser.profileId;
      if (profileId) {
        await supabase
          .from('user_profiles')
          .update({ full_name: editFullName.trim() })
          .eq('id', profileId);
      } else {
        const { data: newProf } = await supabase
          .from('user_profiles')
          .insert({ user_id: editingUser.id, full_name: editFullName.trim() })
          .select()
          .single();
        profileId = newProf?.id;
      }

      if (editRole === 'guru' && profileId) {
        const finalClasses = editTeacherAllClasses ? ['SEMUA_KELAS'] : editTeacherClasses;
        const existingTeacher = teachersMap[profileId];
        const payload = {
          profile_id: profileId,
          nik: editTeacherNik ? editTeacherNik.trim() : null,
          subjects: editTeacherSubjects || null,
          position: editTeacherPosition || 'Guru / Wali Kelas',
          certifications: JSON.stringify({
            assigned_classes: finalClasses,
            updated_at: new Date().toISOString(),
          }),
        };
        if (existingTeacher?.id) {
          await supabase.from('teachers').update(payload).eq('id', existingTeacher.id);
        } else {
          await supabase.from('teachers').insert(payload);
        }
      } else if (editRole === 'siswa' && profileId) {
        const existingStudent = studentsMap[profileId];
        const existingNotes = parseStudentNotes(existingStudent);
        const updatedNotes = {
          ...existingNotes,
          jenjang: editStudentJenjang,
          kelas: editStudentKelas,
          jurusan: editStudentJurusan,
        };
        const eduLevel = editStudentJenjang.includes('SMP') ? 'SMP' : 'SMA';
        if (existingStudent?.id) {
          await supabase
            .from('students')
            .update({
              nisn: editStudentNisn ? editStudentNisn.trim() : existingStudent.nisn,
              education_level: eduLevel,
              notes: JSON.stringify(updatedNotes),
            })
            .eq('id', existingStudent.id);
        } else {
          await supabase.from('students').insert({
            profile_id: profileId,
            nisn: editStudentNisn ? editStudentNisn.trim() : null,
            education_level: eduLevel,
            notes: JSON.stringify(updatedNotes),
          });
        }
      }

      setEditingUser(null);
      await fetchAllData();
      showToast('Perubahan data pengguna berhasil disimpan!');
    } catch (err: any) {
      alert('Gagal menyimpan perubahan: ' + err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  // ================= EXCEL TEMPLATE DOWNLOAD & EXCEL FILE UPLOAD (Requirement 1) =================
  const handleDownloadExcelTemplate = () => {
    const exampleData = [
      {
        NAMA_LENGKAP: 'Budi Santoso, S.Pd',
        EMAIL: 'budi.guru@budiutomo.com',
        NIK_GURU: '3201123456780001',
        PASSWORD: 'password123',
        ROLE: 'guru',
        KELAS: 'XI Bisnis Digital;XI TKJ',
        JURUSAN: '',
        JENJANG: 'SMK Budi Utomo',
        MAPEL_ATAU_NISN: 'Produk Kreatif & Kewirausahaan',
      },
      {
        NAMA_LENGKAP: 'Siti Aminah, M.Pd',
        EMAIL: '',
        NIK_GURU: '3201987654320002',
        PASSWORD: 'password123',
        ROLE: 'kepsek',
        KELAS: '',
        JURUSAN: '',
        JENJANG: '',
        MAPEL_ATAU_NISN: 'Kepala Sekolah SMK',
      },
      {
        NAMA_LENGKAP: 'H. Ahmad Wijaya',
        EMAIL: 'yayasan@budiutomo.com',
        NIK_GURU: '',
        PASSWORD: 'password123',
        ROLE: 'yayasan',
        KELAS: '',
        JURUSAN: '',
        JENJANG: '',
        MAPEL_ATAU_NISN: 'Ketua Yayasan',
      },
      {
        NAMA_LENGKAP: 'Andi Pratama',
        EMAIL: '',
        NIK_GURU: '',
        PASSWORD: 'password123',
        ROLE: 'siswa',
        KELAS: 'XI Bisnis Digital',
        JURUSAN: 'Bisnis Digital',
        JENJANG: 'SMK Budi Utomo',
        MAPEL_ATAU_NISN: '0081234567',
      },
      {
        NAMA_LENGKAP: 'Dewi Lestari',
        EMAIL: 'dewi.siswa@budiutomo.com',
        NIK_GURU: '',
        PASSWORD: 'password123',
        ROLE: 'siswa',
        KELAS: 'Kelas VIII',
        JURUSAN: 'Umum (SMP)',
        JENJANG: 'SMP Budi Utomo',
        MAPEL_ATAU_NISN: '0097654321',
      },
    ];

    const guideData = [
      { KOLOM: 'NAMA_LENGKAP', DESKRIPSI: 'Nama lengkap beserta gelar (Wajib)', CONTOH: 'Dra. Hj. Siti Rahmah, M.Pd' },
      { KOLOM: 'EMAIL', DESKRIPSI: 'Alamat email login. OPSIONAL: boleh kosong jika NISN (siswa) atau NIK (guru) diisi, otomatis dibuat virtual email.', CONTOH: 'siti.guru@budiutomo.com' },
      { KOLOM: 'NIK_GURU', DESKRIPSI: 'Nomor Induk Kependudukan 16 digit KTP Guru untuk login tanpa email (Opsional)', CONTOH: '3201123456780001' },
      { KOLOM: 'PASSWORD', DESKRIPSI: 'Kata sandi akun, minimal 6 karakter (Wajib)', CONTOH: 'guru12345' },
      { KOLOM: 'ROLE', DESKRIPSI: 'Pilihan role: guru / siswa / kepsek / yayasan / admin (Wajib)', CONTOH: 'guru' },
      { KOLOM: 'KELAS', DESKRIPSI: 'Untuk Guru: pisahkan dengan titik koma jika > 1 kelas (misal: XI TKJ;XI TSM). Untuk Siswa: isi 1 nama kelas', CONTOH: 'XI Bisnis Digital;XI TKJ' },
      { KOLOM: 'JURUSAN', DESKRIPSI: 'Jurusan siswa (misal: Bisnis Digital, TKJ, TSM, Akuntansi)', CONTOH: 'Bisnis Digital' },
      { KOLOM: 'JENJANG', DESKRIPSI: 'Unit sekolah: SMK Budi Utomo / SMP Budi Utomo / SD Budi Utomo', CONTOH: 'SMK Budi Utomo' },
      { KOLOM: 'MAPEL_ATAU_NISN', DESKRIPSI: 'Mata pelajaran yang diampu untuk Guru, ATAU 10 Digit NISN untuk Siswa (Wajib bagi siswa tanpa email)', CONTOH: 'Matematika' },
    ];

    const wb = XLSX.utils.book_new();
    const wsData = XLSX.utils.json_to_sheet(exampleData);
    const wsGuide = XLSX.utils.json_to_sheet(guideData);

    wsData['!cols'] = [
      { wch: 25 },
      { wch: 28 },
      { wch: 20 },
      { wch: 15 },
      { wch: 12 },
      { wch: 30 },
      { wch: 25 },
      { wch: 20 },
      { wch: 30 },
    ];
    wsGuide['!cols'] = [
      { wch: 20 },
      { wch: 70 },
      { wch: 30 },
    ];

    XLSX.utils.book_append_sheet(wb, wsData, 'DATA_PENGGUNA');
    XLSX.utils.book_append_sheet(wb, wsGuide, 'PANDUAN_KOLOM');

    XLSX.writeFile(wb, 'Template_Impor_Akun_Aktivitasku_7KAIH.xlsx');
  };

  // ================= UNDUH SELURUH / HASIL FILTER DATA PENGGUNA KE EXCEL =================
  const handleExportUsersToExcel = () => {
    const targetUsers = selectedUserIds.length > 0
      ? filteredUsers.filter((u) => selectedUserIds.includes(u.id))
      : filteredUsers;

    if (targetUsers.length === 0) {
      alert('Tidak ada data pengguna yang dapat diunduh sesuai filter.');
      return;
    }

    const exportData = targetUsers.map((u, index) => {
      const profileObj = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
      const fullName = profileObj?.full_name || 'Tanpa Nama';
      const profileId = profileObj?.id;

      const teacherRow = profileId ? teachersMap[profileId] : null;
      const teacherClasses = parseTeacherClasses(teacherRow);
      const studentRow = profileId ? studentsMap[profileId] : null;
      const studentNotes = parseStudentNotes(studentRow);

      let roleLabel = u.role ? u.role.toUpperCase() : '-';
      if (u.role === 'admin') roleLabel = 'Administrator';
      else if (u.role === 'guru') roleLabel = 'Guru / Wali Kelas';
      else if (u.role === 'siswa') roleLabel = 'Siswa';
      else if (u.role === 'kepsek') roleLabel = 'Kepala Sekolah';
      else if (u.role === 'yayasan') roleLabel = 'Yayasan';

      let kelasInfo = '-';
      let jurusanInfo = '-';
      let jenjangInfo = '-';
      let nisnVal = '-';
      let mapelInfo = '-';

      if (u.role === 'siswa') {
        kelasInfo = studentNotes.kelas || '-';
        jurusanInfo = studentNotes.jurusan || '-';
        jenjangInfo = studentNotes.jenjang || 'SMK/SMP Budi Utomo';
        nisnVal = studentRow?.nisn || studentNotes?.nisn || '-';
      } else if (u.role === 'guru') {
        kelasInfo = teacherClasses.includes('SEMUA_KELAS') ? 'Semua Kelas' : teacherClasses.join(', ') || '-';
        mapelInfo = teacherRow?.subjects || '-';
      }

      const formattedDate = u.created_at
        ? new Date(u.created_at).toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })
        : '-';

      return {
        'No': index + 1,
        'Nama Lengkap': fullName,
        'Email': u.email || '-',
        'Role Akses': roleLabel,
        'Status Akun': u.is_active ? 'Aktif' : 'Nonaktif',
        'NIK (Guru)': teacherRow?.nik || '-',
        'NISN': nisnVal,
        'Kelas / Rombel': kelasInfo,
        'Jurusan': jurusanInfo,
        'Jenjang': jenjangInfo,
        'Mata Pelajaran (Guru)': mapelInfo,
        'No. Telepon': profileObj?.phone || studentNotes?.phone || '-',
        'Terdaftar Pada': formattedDate,
      };
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportData);

    ws['!cols'] = [
      { wch: 6 },  // No
      { wch: 28 }, // Nama Lengkap
      { wch: 32 }, // Email
      { wch: 20 }, // Role Akses
      { wch: 14 }, // Status Akun
      { wch: 18 }, // NIK (Guru)
      { wch: 16 }, // NISN
      { wch: 24 }, // Kelas / Rombel
      { wch: 24 }, // Jurusan
      { wch: 20 }, // Jenjang
      { wch: 24 }, // Mata Pelajaran (Guru)
      { wch: 18 }, // No. Telepon
      { wch: 22 }, // Terdaftar Pada
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'DATA_PENGGUNA');

    const dateStr = new Date().toISOString().slice(0, 10);
    const roleSuffix = selectedRole !== 'all' ? `_${selectedRole}` : '';
    const classSuffix = selectedClassFilter !== 'all' ? `_${selectedClassFilter.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const fileName = `Data_Pengguna_Budi_Utomo${roleSuffix}${classSuffix}_${dateStr}.xlsx`;

    XLSX.writeFile(wb, fileName);
    showToast(
      `✅ Berhasil mengunduh ${exportData.length} data pengguna${
        selectedUserIds.length > 0 ? ' terpilih' : ''
      } ke file Excel!`
    );
  };

  const cleanExcelCell = (val: any): string => {
    const str = String(val ?? '').trim();
    return str === '-' || str === '—' ? '' : str;
  };

  const normalizeImportRole = (raw: string): BulkImportRow['role'] => {
    const r = raw.toLowerCase().trim();
    if (r === 'admin' || r.includes('administrator')) return 'admin';
    if (r === 'guru' || r.includes('guru') || r.includes('wali kelas')) return 'guru';
    if (r === 'kepsek' || r.includes('kepala sekolah')) return 'kepsek';
    if (r === 'yayasan') return 'yayasan';
    return 'siswa';
  };

  const findExistingUserForImport = (params: {
    email: string;
    role: BulkImportRow['role'];
    extra: string;
    nik?: string;
  }): { user: any; matchedBy: 'email' | 'nisn' | 'nik' } | null => {
    const emailLower = params.email.trim().toLowerCase();
    if (emailLower) {
      const byEmail = users.find((u) => (u.email || '').trim().toLowerCase() === emailLower);
      if (byEmail) return { user: byEmail, matchedBy: 'email' };
    }

    if (params.role === 'siswa') {
      const cleanNisn = params.extra.replace(/\D/g, '');
      if (cleanNisn.length >= 4) {
        const byNisn = users.find((u) => {
          const prof = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
          const sRow = prof?.id ? studentsMap[prof.id] : null;
          const existingNisn = String(sRow?.nisn || '').replace(/\D/g, '');
          return existingNisn && existingNisn === cleanNisn;
        });
        if (byNisn) return { user: byNisn, matchedBy: 'nisn' };
      }
    } else {
      const cleanNik = (params.nik || '').replace(/\D/g, '');
      if (cleanNik.length >= 6) {
        const byNik = users.find((u) => {
          const prof = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
          const tRow = prof?.id ? teachersMap[prof.id] : null;
          const existingNik = String(tRow?.nik || '').replace(/\D/g, '');
          return existingNik && existingNik === cleanNik;
        });
        if (byNik) return { user: byNik, matchedBy: 'nik' };
      }
    }

    return null;
  };

  const handleExcelFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const json: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

        if (json.length === 0) {
          alert('File Excel kosong atau tidak memiliki baris data.');
          return;
        }

        const parsedRows: BulkImportRow[] = [];
        for (const row of json) {
          const full_name = cleanExcelCell(
            row.NAMA_LENGKAP || row['Nama Lengkap'] || row.nama_lengkap || row.Nama || row.nama
          );
          let email = cleanExcelCell(row.EMAIL || row.Email || row.email);
          const nik = cleanExcelCell(row.NIK_GURU || row['NIK (Guru)'] || row.NIK || row.nik || row.nik_guru);
          const password = cleanExcelCell(row.PASSWORD || row.Password || row.password);
          const roleRaw = cleanExcelCell(row.ROLE || row['Role Akses'] || row.role || row.Role || 'siswa');
          const kelas = cleanExcelCell(row.KELAS || row['Kelas / Rombel'] || row.kelas || row.Kelas);
          const jurusan = cleanExcelCell(row.JURUSAN || row.Jurusan || row.jurusan);
          const jenjang = cleanExcelCell(row.JENJANG || row.Jenjang || row.jenjang);
          const validRole = normalizeImportRole(roleRaw);
          const extra = cleanExcelCell(
            validRole === 'siswa'
              ? row.MAPEL_ATAU_NISN || row.NISN || row.nisn || row.mapel_atau_nisn || row.Extra
              : row.MAPEL_ATAU_NISN || row['Mata Pelajaran (Guru)'] || row.mapel_atau_nisn || row.mapel || row.Extra
          );

          if (!full_name && !email) continue;

          // If email is empty, generate virtual email from NISN or NIK or Full Name
          if (!email) {
            if (validRole === 'siswa') {
              const cleanNisn = extra.replace(/\D/g, '');
              email = cleanNisn
                ? `${cleanNisn}@siswa.budiutomo.id`
                : `${Date.now()}_${Math.floor(Math.random() * 1000)}@siswa.budiutomo.id`;
            } else {
              const cleanNik = (nik || (/^\d{10,}$/.test(extra) ? extra : '')).replace(/\D/g, '');
              const cleanName = full_name.toLowerCase().replace(/[^a-z0-9]/g, '');
              email = cleanNik
                ? `${cleanNik}@guru.budiutomo.id`
                : `${cleanName || 'guru'}@guru.budiutomo.id`;
            }
          }

          const existingMatch = findExistingUserForImport({
            email,
            role: validRole,
            extra,
            nik,
          });

          const existingProf = existingMatch
            ? Array.isArray(existingMatch.user.user_profiles)
              ? existingMatch.user.user_profiles[0]
              : existingMatch.user.user_profiles
            : null;

          parsedRows.push({
            full_name: full_name || existingProf?.full_name || email.split('@')[0],
            email: existingMatch?.user?.email || email,
            password,
            role: validRole,
            kelas,
            jurusan,
            jenjang,
            extra,
            nik,
            existingUserId: existingMatch?.user?.id,
            existingMatchedBy: existingMatch?.matchedBy,
            status: 'pending',
          });
        }

        if (parsedRows.length === 0) {
          alert('Tidak ditemukan baris data valid (pastikan minimal kolom NAMA_LENGKAP atau EMAIL terisi).');
          return;
        }

        setImportRows(parsedRows);
      } catch (err: any) {
        alert('Gagal membaca file Excel: ' + (err.message || 'Format file tidak didukung'));
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleRunBulkImport = async () => {
    if (importRows.length === 0) return;
    setImporting(true);
    setImportProgress({ done: 0, total: importRows.length });

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;

    // Reset previous non-created statuses so admin can re-run cleanly after switching mode
    const updated: BulkImportRow[] = importRows.map((r) => ({
      ...r,
      status: r.status === 'success' ? 'success' : 'pending',
      message: r.status === 'success' ? r.message : undefined,
    }));
    setImportRows([...updated]);

    const pendingIndices: number[] = [];
    for (let i = 0; i < updated.length; i++) {
      if (updated[i].status === 'success') {
        createdCount++;
      } else {
        pendingIndices.push(i);
      }
    }

    let processedSoFar = updated.length - pendingIndices.length;
    setImportProgress({ done: processedSoFar, total: updated.length });

    // Send in fast server-side batches of 20 rows via Edge Function (ZERO Auth rate limit!)
    const BATCH_SIZE = 20;

    for (let start = 0; start < pendingIndices.length; start += BATCH_SIZE) {
      const batchIdxSlice = pendingIndices.slice(start, start + BATCH_SIZE);
      const batchRows = batchIdxSlice.map((rowIdx) => {
        const row = updated[rowIdx];
        return {
          index: rowIdx,
          full_name: row.full_name,
          email: row.email,
          password: row.password,
          role: row.role,
          kelas: row.kelas,
          jurusan: row.jurusan,
          jenjang: row.jenjang,
          extra: row.extra,
          nik: row.nik,
        };
      });

      try {
        const batchResults = await callAdminProvisionEdgeFunction({
          mode: importConflictMode,
          overwritePassword: importConflictMode !== 'skip' && importOverwritePassword,
          rows: batchRows,
        });

        const resultByIdx = new Map<number, (typeof batchResults)[number]>();
        batchResults.forEach((r, pos) => {
          const targetIdx = typeof r.index === 'number' ? r.index : batchIdxSlice[pos];
          if (typeof targetIdx === 'number') {
            resultByIdx.set(targetIdx, r);
          }
        });

        for (const rowIdx of batchIdxSlice) {
          const res = resultByIdx.get(rowIdx);
          if (!res) {
            updated[rowIdx] = {
              ...updated[rowIdx],
              status: 'error',
              message: 'Tidak ada respons dari server untuk baris ini',
            };
            errorCount++;
          } else {
            updated[rowIdx] = {
              ...updated[rowIdx],
              existingUserId: res.userId || updated[rowIdx].existingUserId,
              status: res.status,
              message: res.message,
            };
            if (res.status === 'success') createdCount++;
            else if (res.status === 'updated') updatedCount++;
            else if (res.status === 'skipped') skippedCount++;
            else errorCount++;
          }
        }
      } catch (batchErr: any) {
        const errMsg = batchErr?.message || 'Gagal menghubungi server impor';
        for (const rowIdx of batchIdxSlice) {
          updated[rowIdx] = {
            ...updated[rowIdx],
            status: 'error',
            message: errMsg,
          };
          errorCount++;
        }
      }

      processedSoFar += batchIdxSlice.length;
      setImportRows([...updated]);
      setImportProgress({ done: processedSoFar, total: updated.length });
    }

    setImporting(false);
    await fetchAllData();
    showToast(
      `Impor selesai! Baru: ${createdCount}, Diperbarui: ${updatedCount}, Dilewati: ${skippedCount}${
        errorCount > 0 ? `, Gagal: ${errorCount}` : ''
      }`
    );
  };

  const toggleClassInList = (cls: string, list: string[], setList: (v: string[]) => void) => {
    if (list.includes(cls)) {
      setList(list.filter((c) => c !== cls));
    } else {
      setList([...list, cls]);
    }
  };

  const addCustomClass = (targetList: string[], setTargetList: (v: string[]) => void) => {
    const trimmed = customClassInput.trim();
    if (!trimmed) return;
    if (!targetList.includes(trimmed)) {
      setTargetList([...targetList, trimmed]);
    }
    setCustomClassInput('');
  };

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const profileObj = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
      const fullName = profileObj?.full_name || '';
      const profileId = profileObj?.id;

      const matchesSearch =
        fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.email.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesRole = selectedRole === 'all' || u.role === selectedRole;

      let matchesClass = true;
      if (selectedClassFilter !== 'all') {
        if (u.role === 'siswa' && profileId) {
          const notes = parseStudentNotes(studentsMap[profileId]);
          matchesClass = notes.kelas === selectedClassFilter;
        } else if (u.role === 'guru' && profileId) {
          const tClasses = parseTeacherClasses(teachersMap[profileId]);
          matchesClass = tClasses.includes('SEMUA_KELAS') || tClasses.includes(selectedClassFilter);
        } else {
          matchesClass = false;
        }
      }

      return matchesSearch && matchesRole && matchesClass;
    });
  }, [users, searchTerm, selectedRole, selectedClassFilter, studentsMap, teachersMap]);

  const roleCounts = useMemo(() => {
    return {
      total: users.length,
      admin: users.filter((u) => u.role === 'admin').length,
      guru: users.filter((u) => u.role === 'guru').length,
      siswa: users.filter((u) => u.role === 'siswa').length,
      ortu: users.filter((u) => u.role === 'ortu').length,
      kepsek: users.filter((u) => u.role === 'kepsek').length,
      yayasan: users.filter((u) => u.role === 'yayasan').length,
    };
  }, [users]);

  // ================= BULK SELECTION & BULK ACTIONS =================
  const isAllFilteredSelected = useMemo(() => {
    if (filteredUsers.length === 0) return false;
    return filteredUsers.every((u) => selectedUserIds.includes(u.id));
  }, [filteredUsers, selectedUserIds]);

  const isSomeFilteredSelected = useMemo(() => {
    return filteredUsers.some((u) => selectedUserIds.includes(u.id)) && !isAllFilteredSelected;
  }, [filteredUsers, selectedUserIds, isAllFilteredSelected]);

  const handleToggleSelectAll = () => {
    if (isAllFilteredSelected) {
      const filteredSet = new Set(filteredUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const filteredIds = filteredUsers.map((u) => u.id);
      setSelectedUserIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleToggleSelectUser = (userId: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const selectedUsersList = useMemo(() => {
    return users.filter((u) => selectedUserIds.includes(u.id));
  }, [users, selectedUserIds]);

  const selectedStudentsCount = useMemo(() => {
    return selectedUsersList.filter((u) => u.role === 'siswa').length;
  }, [selectedUsersList]);

  const selectedTeachersCount = useMemo(() => {
    return selectedUsersList.filter((u) => u.role === 'guru').length;
  }, [selectedUsersList]);

  const handleBulkToggleStatus = async (targetActive: boolean) => {
    if (selectedUserIds.length === 0) return;
    const actionName = targetActive ? 'mengaktifkan' : 'menonaktifkan';
    if (!confirm(`Yakin ingin ${actionName} ${selectedUserIds.length} akun pengguna terpilih sekaligus?`)) {
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase
        .from('users')
        .update({ is_active: targetActive })
        .in('id', selectedUserIds);

      if (error) throw error;

      setUsers((prev) =>
        prev.map((u) => (selectedUserIds.includes(u.id) ? { ...u, is_active: targetActive } : u))
      );
      showToast(`✅ Berhasil ${actionName} ${selectedUserIds.length} akun!`);
      setSelectedUserIds([]);
    } catch (err: any) {
      alert(`Gagal memperbarui status akun: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const openBulkEditModal = () => {
    if (selectedUserIds.length === 0) {
      alert('Pilih minimal satu akun pengguna terlebih dahulu melalui centang di tabel.');
      return;
    }
    setBulkUpdateClass(true);
    setBulkTargetClass(allAvailableClasses[0] || 'Kelas VII');
    setBulkCustomClass('');
    setBulkTeacherClassMode('replace');

    setBulkUpdateJurusan(false);
    setBulkTargetJurusan(masterData.jurusan[0] || 'Bisnis Digital');
    setBulkCustomJurusan('');

    setBulkUpdateJenjang(false);
    setBulkTargetJenjang(masterData.jenjang[0] || 'SMK Budi Utomo');

    setBulkUpdateStatus(false);
    setBulkTargetStatus('active');

    setShowBulkEditModal(true);
  };

  const handleApplyBulkEdit = async () => {
    if (selectedUserIds.length === 0) return;

    const finalClass = bulkTargetClass === '__CUSTOM__' ? bulkCustomClass.trim() : bulkTargetClass.trim();
    const finalJurusan = bulkTargetJurusan === '__CUSTOM__' ? bulkCustomJurusan.trim() : bulkTargetJurusan.trim();
    const finalJenjang = bulkTargetJenjang.trim();
    const finalStatus = bulkTargetStatus === 'active';

    if (!bulkUpdateClass && !bulkUpdateJurusan && !bulkUpdateJenjang && !bulkUpdateStatus) {
      alert('Pilih minimal satu data yang ingin diperbarui (Kelas, Jurusan, Jenjang, atau Status).');
      return;
    }
    if (bulkUpdateClass && !finalClass) {
      alert('Silakan pilih atau ketik nama kelas tujuan.');
      return;
    }
    if (bulkUpdateJurusan && !finalJurusan) {
      alert('Silakan pilih atau ketik nama jurusan tujuan.');
      return;
    }
    if (bulkUpdateJenjang && !finalJenjang) {
      alert('Silakan pilih jenjang / unit sekolah tujuan.');
      return;
    }

    setBulkApplying(true);
    setBulkProgress({ done: 0, total: selectedUsersList.length });

    try {
      // 1. Batch update users status if chosen
      if (bulkUpdateStatus) {
        await supabase
          .from('users')
          .update({ is_active: finalStatus })
          .in('id', selectedUserIds);
      }

      // 2. Loop through selected users and update role-specific data
      for (let i = 0; i < selectedUsersList.length; i++) {
        const u = selectedUsersList[i];
        const profileObj = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
        const profileId = profileObj?.id;

        if (!profileId) {
          setBulkProgress((p) => ({ ...p, done: i + 1 }));
          continue;
        }

        // Handle Siswa
        if (u.role === 'siswa') {
          const existingStudent = studentsMap[profileId];
          const existingNotes = parseStudentNotes(existingStudent);
          const updatedNotes = { ...existingNotes };

          if (bulkUpdateClass) updatedNotes.kelas = finalClass;
          if (bulkUpdateJurusan) updatedNotes.jurusan = finalJurusan;
          if (bulkUpdateJenjang) updatedNotes.jenjang = finalJenjang;

          const effectiveJenjang = updatedNotes.jenjang || existingNotes.jenjang || masterData.jenjang[0] || 'SMK Budi Utomo';
          const eduLevel = effectiveJenjang.includes('SMP') ? 'SMP' : 'SMA';

          if (existingStudent?.id) {
            await supabase
              .from('students')
              .update({
                education_level: eduLevel,
                notes: JSON.stringify(updatedNotes),
              })
              .eq('id', existingStudent.id);
          } else {
            await supabase.from('students').insert({
              profile_id: profileId,
              education_level: eduLevel,
              notes: JSON.stringify(updatedNotes),
            });
          }
        }

        // Handle Guru
        if (u.role === 'guru' && bulkUpdateClass) {
          const existingTeacher = teachersMap[profileId];
          let currentClasses = parseTeacherClasses(existingTeacher);
          if (bulkTeacherClassMode === 'add') {
            if (!currentClasses.includes(finalClass)) {
              currentClasses = [...currentClasses, finalClass];
            }
          } else {
            currentClasses = [finalClass];
          }

          const certPayload = {
            assigned_classes: currentClasses,
            updated_at: new Date().toISOString(),
          };

          if (existingTeacher?.id) {
            await supabase
              .from('teachers')
              .update({
                certifications: JSON.stringify(certPayload),
              })
              .eq('id', existingTeacher.id);
          } else {
            await supabase.from('teachers').insert({
              profile_id: profileId,
              position: 'Guru / Wali Kelas',
              certifications: JSON.stringify(certPayload),
            });
          }
        }

        setBulkProgress((p) => ({ ...p, done: i + 1 }));
      }

      await fetchAllData();
      setShowBulkEditModal(false);
      setSelectedUserIds([]);
      showToast(`🎉 Sukses memperbarui ${selectedUsersList.length} akun sekaligus!`);
    } catch (err: any) {
      alert(`Terjadi kesalahan saat pembaruan massal: ${err.message}`);
    } finally {
      setBulkApplying(false);
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'admin':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-purple-100 text-purple-800 border border-purple-200">
            <Shield size={12} className="mr-1" /> Admin
          </span>
        );
      case 'guru':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-teal-100 text-teal-800 border border-teal-200">
            <BookOpen size={12} className="mr-1" /> Guru / Wali Kelas
          </span>
        );
      case 'kepsek':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200">
            <Award size={12} className="mr-1" /> Kepala Sekolah
          </span>
        );
      case 'yayasan':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-fuchsia-100 text-fuchsia-800 border border-fuchsia-200">
            <Building2 size={12} className="mr-1" /> Yayasan
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
            <GraduationCap size={12} className="mr-1" /> Siswa
          </span>
        );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src={landingConfig.logoKaihUrl || '/kaih_logo.png'} alt="7 KAIH" className="w-10 h-10 object-contain" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                  Panel Super Admin — AKTIVITASKU & 7 KAIH
                </h1>
                <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-600 text-white">
                  FULL CONTROL
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Pusat Manajemen Pengguna, Master Data Sekolah & Kustomisasi Landing Page
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => navigate('/dashboard')}
              className="flex items-center gap-2 text-xs sm:text-sm font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
            >
              <LayoutDashboard size={16} />
              <span>Buka Monitoring 7 KAIH</span>
            </button>

            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
            >
              <LogOut size={16} />
              <span>Keluar</span>
            </button>
          </div>
        </div>

        {/* Admin Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap gap-2 border-t border-slate-100 pt-1 pb-1">
          <button
            onClick={() => setActiveMainTab('users')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeMainTab === 'users'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Shield size={16} />
            <span>Kelola Akun & Penugasan Guru ({users.length})</span>
          </button>

          <button
            onClick={() => setActiveMainTab('master_data')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeMainTab === 'master_data'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers size={16} />
            <span>Master Data Dropdown</span>
          </button>

          <button
            onClick={() => setActiveMainTab('school_location')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeMainTab === 'school_location'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MapPin size={16} />
            <span>Lokasi Sekolah (Peta)</span>
          </button>

          <button
            onClick={() => setActiveMainTab('landing_page')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeMainTab === 'landing_page'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Palette size={16} />
            <span>Pengaturan Landing Page</span>
          </button>

          <button
            onClick={() => setActiveMainTab('app_version')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeMainTab === 'app_version'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Smartphone size={16} />
            <span>Versi & Force Update Play Store</span>
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-600 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <CheckCircle2 size={18} />
          <span className="text-xs sm:text-sm font-bold">{toastMessage}</span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full space-y-6">
        {/* ================= TAB 1: USERS MANAGEMENT ================= */}
        {activeMainTab === 'users' && (
          <>
            {/* Summary Stats Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <p className="text-xs font-semibold text-slate-500">Total Akun</p>
                <p className="text-2xl font-extrabold text-slate-900 mt-1">{roleCounts.total}</p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-teal-200 bg-gradient-to-br from-white to-teal-50/40 shadow-xs">
                <p className="text-xs font-semibold text-teal-700">Guru / Wali Kelas</p>
                <p className="text-2xl font-extrabold text-teal-900 mt-1">{roleCounts.guru}</p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-blue-200 bg-gradient-to-br from-white to-blue-50/40 shadow-xs">
                <p className="text-xs font-semibold text-blue-700">Siswa Terdaftar</p>
                <p className="text-2xl font-extrabold text-blue-900 mt-1">{roleCounts.siswa}</p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-amber-200 bg-gradient-to-br from-white to-amber-50/40 shadow-xs">
                <p className="text-xs font-semibold text-amber-700">Kepala Sekolah</p>
                <p className="text-2xl font-extrabold text-amber-900 mt-1">{roleCounts.kepsek}</p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-fuchsia-200 bg-gradient-to-br from-white to-fuchsia-50/40 shadow-xs">
                <p className="text-xs font-semibold text-fuchsia-700">Yayasan</p>
                <p className="text-2xl font-extrabold text-fuchsia-900 mt-1">{roleCounts.yayasan}</p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-purple-200 bg-gradient-to-br from-white to-purple-50/40 shadow-xs">
                <p className="text-xs font-semibold text-purple-700">Administrator</p>
                <p className="text-2xl font-extrabold text-purple-900 mt-1">{roleCounts.admin}</p>
              </div>
            </div>

            {/* Action & Filter Bar */}
            <div className="bg-white p-4 rounded-2xl shadow-xs border border-slate-200 flex flex-col lg:flex-row gap-3 justify-between items-stretch lg:items-center">
              <div className="flex flex-1 flex-wrap gap-2.5 items-center">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Cari nama pengguna atau email..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10 pr-4 py-2 w-full border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>

                <select
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value)}
                  className="border border-slate-300 rounded-xl px-3.5 py-2 text-sm bg-white font-medium text-slate-700 focus:ring-2 focus:ring-blue-500"
                >
                  <option value="all">Semua Role ({roleCounts.total})</option>
                  <option value="guru">Guru ({roleCounts.guru})</option>
                  <option value="siswa">Siswa ({roleCounts.siswa})</option>
                  <option value="ortu">Orang Tua ({roleCounts.ortu})</option>
                  <option value="kepsek">Kepala Sekolah ({roleCounts.kepsek})</option>
                  <option value="yayasan">Yayasan ({roleCounts.yayasan})</option>
                  <option value="admin">Admin ({roleCounts.admin})</option>
                </select>

                <div className="flex items-center gap-1.5 border border-slate-300 rounded-xl px-3 py-2 bg-white">
                  <Filter className="w-4 h-4 text-slate-400" />
                  <select
                    value={selectedClassFilter}
                    onChange={(e) => setSelectedClassFilter(e.target.value)}
                    className="text-sm bg-transparent font-medium text-slate-700 focus:outline-none"
                  >
                    <option value="all">Semua Kelas</option>
                    {allAvailableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleExportUsersToExcel}
                  className="flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
                  title="Unduh seluruh data pengguna atau akun yang dipilih dalam bentuk file Excel (.xlsx)"
                >
                  <Download size={16} />
                  <span>
                    {selectedUserIds.length > 0
                      ? `Unduh ${selectedUserIds.length} Terpilih (Excel)`
                      : 'Unduh Data (Excel .xlsx)'}
                  </span>
                </button>

                <button
                  onClick={() => setShowImportModal(true)}
                  className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={16} />
                  <span>Impor Massal (Excel .xlsx)</span>
                </button>

                <button
                  onClick={() => setShowAddModal(true)}
                  className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <UserPlus size={16} />
                  <span>Tambah Akun Baru</span>
                </button>
              </div>
            </div>

            {/* Quick Multi-select Bar */}
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500 px-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-600">Pilih Cepat:</span>
                <button
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="font-bold text-purple-700 hover:text-purple-800 underline cursor-pointer"
                >
                  {isAllFilteredSelected
                    ? 'Batal Pilih Semua yang Tampil'
                    : `Pilih Semua yang Tampil (${filteredUsers.length})`}
                </button>
                {selectedRole !== 'siswa' && roleCounts.siswa > 0 && (
                  <>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => {
                        const siswaIds = users.filter((u) => u.role === 'siswa').map((u) => u.id);
                        setSelectedUserIds(siswaIds);
                      }}
                      className="font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                    >
                      Pilih Seluruh Siswa ({roleCounts.siswa})
                    </button>
                  </>
                )}
                {selectedRole !== 'guru' && roleCounts.guru > 0 && (
                  <>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => {
                        const guruIds = users.filter((u) => u.role === 'guru').map((u) => u.id);
                        setSelectedUserIds(guruIds);
                      }}
                      className="font-bold text-teal-600 hover:text-teal-800 underline cursor-pointer"
                    >
                      Pilih Seluruh Guru ({roleCounts.guru})
                    </button>
                  </>
                )}
              </div>

              {selectedUserIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedUserIds([])}
                  className="font-semibold text-red-600 hover:text-red-700 cursor-pointer"
                >
                  Hapus Pilihan ({selectedUserIds.length})
                </button>
              )}
            </div>

            {/* Sticky/Prominent Bulk Action Floating Banner */}
            {selectedUserIds.length > 0 && (
              <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 border-2 border-purple-300 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-md animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center font-black text-base shadow-xs shrink-0">
                    {selectedUserIds.length}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-extrabold text-purple-950">
                        {selectedUserIds.length} Pengguna Terpilih
                      </p>
                      <span className="text-[11px] font-bold text-purple-700 bg-purple-200/70 px-2 py-0.5 rounded-md">
                        {selectedStudentsCount} Siswa • {selectedTeachersCount} Guru
                        {selectedUserIds.length - selectedStudentsCount - selectedTeachersCount > 0 &&
                          ` • ${selectedUserIds.length - selectedStudentsCount - selectedTeachersCount} Lainnya`}
                      </span>
                    </div>
                    <p className="text-xs text-purple-700 mt-0.5">
                      Pilih aksi serentak untuk mengubah kelas, jurusan, jenjang, atau status aktif sekaligus.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={openBulkEditModal}
                    className="flex items-center justify-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs cursor-pointer hover:shadow-md"
                  >
                    <Edit3 size={16} />
                    <span>Ubah Data Sekaligus (Bulk Edit)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleBulkToggleStatus(true)}
                    className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                    title="Aktifkan seluruh akun yang dicentang"
                  >
                    <CheckCircle size={15} />
                    <span>Aktifkan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleBulkToggleStatus(false)}
                    className="flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                    title="Nonaktifkan seluruh akun yang dicentang"
                  >
                    <XCircle size={15} />
                    <span>Nonaktifkan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedUserIds([])}
                    className="flex items-center justify-center gap-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    title="Batalkan pilihan"
                  >
                    <X size={15} />
                    <span>Batal</span>
                  </button>
                </div>
              </div>
            )}

            {/* Users Table */}
            <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="w-12 px-4 py-3.5 text-center">
                        <input
                          type="checkbox"
                          checked={isAllFilteredSelected}
                          ref={(el) => {
                            if (el) el.indeterminate = isSomeFilteredSelected;
                          }}
                          onChange={handleToggleSelectAll}
                          className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 cursor-pointer"
                          title={isAllFilteredSelected ? 'Batal pilih semua' : 'Pilih semua akun yang tampil'}
                        />
                      </th>
                      <th className="px-5 py-3.5 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Pengguna & Email
                      </th>
                      <th className="px-5 py-3.5 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Role Akses
                      </th>
                      <th className="px-5 py-3.5 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Kelas Ajar (Guru) / Rombel & Jurusan (Siswa)
                      </th>
                      <th className="px-5 py-3.5 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Status Akun
                      </th>
                      <th className="px-5 py-3.5 text-right text-xs font-bold text-slate-500 uppercase tracking-wider">
                        Aksi Kontrol Admin
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-200">
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-10 text-center text-sm text-slate-500">
                          Memuat data seluruh pengguna...
                        </td>
                      </tr>
                    ) : filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-10 text-center text-sm text-slate-500">
                          Tidak ada pengguna yang sesuai dengan filter pencarian.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const profileObj = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
                        const fullName = profileObj?.full_name || 'Tanpa Nama';
                        const profileId = profileObj?.id;

                        const teacherRow = profileId ? teachersMap[profileId] : null;
                        const teacherClasses = parseTeacherClasses(teacherRow);
                        const studentRow = profileId ? studentsMap[profileId] : null;
                        const studentNotes = parseStudentNotes(studentRow);
                        const studentNisn = studentRow?.nisn || studentNotes?.nisn || '';

                        return (
                          <tr
                            key={u.id}
                            className={`transition-colors ${
                              selectedUserIds.includes(u.id)
                                ? 'bg-purple-50/70 hover:bg-purple-100/60'
                                : 'hover:bg-slate-50/80'
                            }`}
                          >
                            <td className="w-12 px-4 py-4 whitespace-nowrap text-center">
                              <input
                                type="checkbox"
                                checked={selectedUserIds.includes(u.id)}
                                onChange={() => handleToggleSelectUser(u.id)}
                                className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 cursor-pointer"
                              />
                            </td>
                            <td className="px-5 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div className="h-10 w-10 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
                                  {profileObj?.photo_url ? (
                                    <img src={profileObj.photo_url} alt={fullName} className="w-full h-full object-cover" />
                                  ) : (
                                    fullName.charAt(0).toUpperCase()
                                  )}
                                </div>
                                <div>
                                  <div className="text-sm font-bold text-slate-900">{fullName}</div>
                                  <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 flex-wrap">
                                    <span className="font-mono text-slate-600">{u.email}</span>
                                    {isVirtualEmail(u.email) && (
                                      <span
                                        className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200"
                                        title="Akun login menggunakan NISN/NIK tanpa email pribadi."
                                      >
                                        Tanpa Email Pribadi
                                      </span>
                                    )}
                                    {u.email && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleCopyText(u.email, `email-${u.id}`, 'Email');
                                        }}
                                        className="p-1 rounded-md hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 transition-all cursor-pointer inline-flex items-center justify-center shrink-0"
                                        title="Salin Email"
                                      >
                                        {copiedKey === `email-${u.id}` ? (
                                          <Check size={13} className="text-emerald-600" />
                                        ) : (
                                          <Copy size={13} />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4 whitespace-nowrap">{getRoleBadge(u.role)}</td>

                            <td className="px-5 py-4">
                              {u.role === 'guru' ? (
                                <div className="space-y-1">
                                  {teacherClasses.length === 0 ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                      Belum diatur kelas ajarnya (Klik Atur Kelas)
                                    </span>
                                  ) : teacherClasses.includes('SEMUA_KELAS') ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                      Semua Kelas (Akses Penuh Seluruh Kelas)
                                    </span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1">
                                      {teacherClasses.map((cls) => (
                                        <span
                                          key={cls}
                                          className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200"
                                        >
                                          {cls}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {teacherRow?.subjects && (
                                    <div className="text-[11px] text-slate-500">
                                      Mapel: <span className="font-semibold text-slate-700">{teacherRow.subjects}</span>
                                    </div>
                                  )}
                                  {teacherRow?.nik && (
                                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-1">
                                      <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200">
                                        <span>NIK: <b className="font-mono text-slate-800">{teacherRow.nik}</b></span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleCopyText(teacherRow.nik, `nik-${u.id}`, 'NIK Guru');
                                          }}
                                          className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-800 transition-all cursor-pointer inline-flex items-center justify-center shrink-0"
                                          title="Salin NIK"
                                        >
                                          {copiedKey === `nik-${u.id}` ? (
                                            <Check size={12} className="text-emerald-600" />
                                          ) : (
                                            <Copy size={12} />
                                          )}
                                        </button>
                                      </span>
                                    </div>
                                  )}
                                </div>
                              ) : u.role === 'siswa' ? (
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200">
                                      {studentNotes.kelas || 'Belum pilih kelas'}
                                    </span>
                                    {studentNotes.jurusan && (
                                      <span className="text-xs font-medium text-slate-600">• {studentNotes.jurusan}</span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                                    <span>{studentNotes.jenjang || 'SMK/SMP Budi Utomo'}</span>
                                    {studentNisn && (
                                      <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200">
                                        <span>NISN: <b className="font-mono text-slate-800">{studentNisn}</b></span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleCopyText(studentNisn, `nisn-${u.id}`, 'NISN');
                                          }}
                                          className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-800 transition-all cursor-pointer inline-flex items-center justify-center shrink-0"
                                          title="Salin NISN"
                                        >
                                          {copiedKey === `nisn-${u.id}` ? (
                                            <Check size={12} className="text-emerald-600" />
                                          ) : (
                                            <Copy size={12} />
                                          )}
                                        </button>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ) : u.role === 'kepsek' ? (
                                <span className="text-xs font-semibold text-slate-600">
                                  Monitoring Akademik Seluruh Kelas
                                </span>
                              ) : u.role === 'yayasan' ? (
                                <span className="text-xs font-semibold text-slate-600">
                                  Executive Monitoring Yayasan
                                </span>
                              ) : (
                                <span className="text-xs font-semibold text-purple-700">
                                  Kontrol Penuh Seluruh Sistem
                                </span>
                              )}
                            </td>

                            <td className="px-5 py-4 whitespace-nowrap">
                              {u.is_active ? (
                                <span className="inline-flex items-center text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                                  <CheckCircle size={13} className="mr-1" /> Aktif
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-xs font-bold text-red-700 bg-red-50 px-2.5 py-1 rounded-full border border-red-200">
                                  <XCircle size={13} className="mr-1" /> Nonaktif
                                </span>
                              )}
                            </td>

                            <td className="px-5 py-4 whitespace-nowrap text-right text-xs font-medium space-x-2">
                              <button
                                onClick={() => openEditModal(u)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer"
                              >
                                <Edit3 size={13} />
                                <span>{u.role === 'guru' ? 'Atur Kelas / Edit' : 'Edit Data'}</span>
                              </button>

                              <button
                                onClick={() => toggleUserStatus(u.id, u.is_active)}
                                className={`inline-flex items-center px-3 py-1.5 rounded-lg font-bold border transition-colors cursor-pointer ${
                                  u.is_active
                                    ? 'text-red-600 bg-red-50 hover:bg-red-100 border-red-200'
                                    : 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                }`}
                              >
                                {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* ================= TAB 2: MASTER DATA MANAGEMENT (Requirement 2) ================= */}
        {activeMainTab === 'master_data' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                  Master Data Terpadu Sekolah
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Seluruh data pilihan di bawah ini akan seragam digunakan pada menu pendaftaran, dropdown profil Guru & Siswa, serta filter kelas.
                </p>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={handleSaveMasterData}
                className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-colors cursor-pointer disabled:opacity-50"
              >
                <Save size={16} />
                <span>{savingConfig ? 'Menyimpan...' : 'Simpan Perubahan Master Data'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* 1. KELAS / ROMBEL */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Daftar Kelas / Rombel</h3>
                    <p className="text-[11px] text-slate-500">Kelas untuk penugasan guru & siswa</p>
                  </div>
                  <span className="text-xs font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full border border-teal-200">
                    {masterData.kelas.length} Kelas
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto p-1">
                  {masterData.kelas.map((cls) => (
                    <span
                      key={cls}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200"
                    >
                      <span>{cls}</span>
                      <button
                        type="button"
                        onClick={() => removeMasterItem('kelas', cls)}
                        className="text-teal-400 hover:text-red-600 cursor-pointer"
                        title="Hapus Kelas"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={newKelasInput}
                    onChange={(e) => setNewKelasInput(e.target.value)}
                    placeholder="Tambah nama kelas baru (misal: XII RPL 1)..."
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMasterItem('kelas', newKelasInput, setNewKelasInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addMasterItem('kelas', newKelasInput, setNewKelasInput)}
                    className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              {/* 2. JURUSAN / KOMPETENSI KEAHLIAN */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Daftar Jurusan / Kompetensi</h3>
                    <p className="text-[11px] text-slate-500">Pilihan program keahlian siswa</p>
                  </div>
                  <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200">
                    {masterData.jurusan.length} Jurusan
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto p-1">
                  {masterData.jurusan.map((jur) => (
                    <span
                      key={jur}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200"
                    >
                      <span>{jur}</span>
                      <button
                        type="button"
                        onClick={() => removeMasterItem('jurusan', jur)}
                        className="text-blue-400 hover:text-red-600 cursor-pointer"
                        title="Hapus Jurusan"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={newJurusanInput}
                    onChange={(e) => setNewJurusanInput(e.target.value)}
                    placeholder="Tambah jurusan baru (misal: Desain Komunikasi Visual)..."
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMasterItem('jurusan', newJurusanInput, setNewJurusanInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addMasterItem('jurusan', newJurusanInput, setNewJurusanInput)}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              {/* 3. JENJANG / UNIT SEKOLAH */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Jenjang / Unit Pendidikan</h3>
                    <p className="text-[11px] text-slate-500">Unit di lingkungan Perguruan Budi Utomo</p>
                  </div>
                  <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-1 rounded-full border border-purple-200">
                    {masterData.jenjang.length} Jenjang
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto p-1">
                  {masterData.jenjang.map((j) => (
                    <span
                      key={j}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-purple-50 text-purple-800 border border-purple-200"
                    >
                      <span>{j}</span>
                      <button
                        type="button"
                        onClick={() => removeMasterItem('jenjang', j)}
                        className="text-purple-400 hover:text-red-600 cursor-pointer"
                        title="Hapus Jenjang"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={newJenjangInput}
                    onChange={(e) => setNewJenjangInput(e.target.value)}
                    placeholder="Tambah unit jenjang (misal: TK Budi Utomo)..."
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMasterItem('jenjang', newJenjangInput, setNewJenjangInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addMasterItem('jenjang', newJenjangInput, setNewJenjangInput)}
                    className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              {/* 4. AGAMA */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Pilihan Agama</h3>
                    <p className="text-[11px] text-slate-500">Standar pengisian biodata siswa & guru</p>
                  </div>
                  <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                    {masterData.agama.length} Agama
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto p-1">
                  {masterData.agama.map((ag) => (
                    <span
                      key={ag}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200"
                    >
                      <span>{ag}</span>
                      <button
                        type="button"
                        onClick={() => removeMasterItem('agama', ag)}
                        className="text-amber-400 hover:text-red-600 cursor-pointer"
                        title="Hapus Agama"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={newAgamaInput}
                    onChange={(e) => setNewAgamaInput(e.target.value)}
                    placeholder="Tambah pilihan agama..."
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMasterItem('agama', newAgamaInput, setNewAgamaInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addMasterItem('agama', newAgamaInput, setNewAgamaInput)}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              {/* 5. SUKU / ETNIS */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5 lg:col-span-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Daftar Suku / Etnis Siswa</h3>
                    <p className="text-[11px] text-slate-500">Standar isian suku pada biodata siswa & pencetakan resmi PDF</p>
                  </div>
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    {masterData.suku.length} Suku
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto p-1">
                  {masterData.suku.map((sk) => (
                    <span
                      key={sk}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                    >
                      <span>{sk}</span>
                      <button
                        type="button"
                        onClick={() => removeMasterItem('suku', sk)}
                        className="text-emerald-400 hover:text-red-600 cursor-pointer"
                        title="Hapus Suku"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100 max-w-md">
                  <input
                    type="text"
                    value={newSukuInput}
                    onChange={(e) => setNewSukuInput(e.target.value)}
                    placeholder="Tambah nama suku baru..."
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMasterItem('suku', newSukuInput, setNewSukuInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addMasterItem('suku', newSukuInput, setNewSukuInput)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Tambah Suku
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: LOKASI SEKOLAH & PETA SEBARAN (Requirement 4) ================= */}
        {activeMainTab === 'school_location' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <MapPin className="text-purple-600" size={20} />
                  <span>Pengaturan Titik Lokasi Sekolah (Peta Sebaran)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tentukan titik koordinat akurat Latitude & Longitude sekolah. Titik ini menjadi pusat pin sekolah pada Peta Sebaran dan acuan radius absensi siswa.
                </p>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={handleSaveSchoolLocation}
                className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-colors cursor-pointer disabled:opacity-50"
              >
                <Save size={16} />
                <span>{savingConfig ? 'Menyimpan...' : 'Simpan Koordinat & Lokasi Sekolah'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Form Koordinat GPS */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  1. Titik Koordinat GPS Sekolah
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Latitude (Lintang) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={schoolConfig.latitude}
                      onChange={(e) => setSchoolConfig({ ...schoolConfig, latitude: parseFloat(e.target.value) || 0 })}
                      className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-mono font-bold"
                      placeholder="3.6006"
                    />
                    <span className="text-[10px] text-slate-400">Contoh Sumatera Utara: 3.6006</span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Longitude (Bujur) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={schoolConfig.longitude}
                      onChange={(e) => setSchoolConfig({ ...schoolConfig, longitude: parseFloat(e.target.value) || 0 })}
                      className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-mono font-bold"
                      placeholder="98.4854"
                    />
                    <span className="text-[10px] text-slate-400">Contoh Sumatera Utara: 98.4854</span>
                  </div>
                </div>

                {/* Preset & GPS Helper Buttons */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="text-[11px] font-bold text-slate-600">Pilihan Cepat / Preset:</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSchoolConfig({
                          ...schoolConfig,
                          latitude: 3.6006,
                          longitude: 98.4854,
                          name: 'Yayasan Pendidikan Budi Utomo Binjai',
                        });
                        showToast('📍 Koordinat disetel ke SMK/SMP Budi Utomo Binjai!');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-bold cursor-pointer"
                    >
                      📍 Budi Utomo Binjai (3.6006, 98.4854)
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!navigator.geolocation) {
                          alert('Browser Anda tidak mendukung deteksi GPS');
                          return;
                        }
                        navigator.geolocation.getCurrentPosition(
                          (pos) => {
                            setSchoolConfig({
                              ...schoolConfig,
                              latitude: parseFloat(pos.coords.latitude.toFixed(6)),
                              longitude: parseFloat(pos.coords.longitude.toFixed(6)),
                            });
                            showToast('🎯 Berhasil mendeteksi titik koordinat perangkat!');
                          },
                          (err) => {
                            alert('Gagal mendeteksi lokasi GPS: ' + err.message);
                          },
                          { enableHighAccuracy: true }
                        );
                      }}
                      className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold cursor-pointer"
                    >
                      🎯 Deteksi GPS Saya Saat Ini
                    </button>

                    <a
                      href={`https://www.google.com/maps?q=${schoolConfig.latitude},${schoolConfig.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-bold"
                    >
                      🗺️ Cek di Google Maps
                    </a>
                  </div>
                </div>
              </div>

              {/* Form Identitas & Alamat */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  2. Identitas & Alamat Resmi Sekolah
                </h3>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Satuan Pendidikan / Sekolah
                  </label>
                  <input
                    type="text"
                    value={schoolConfig.name}
                    onChange={(e) => setSchoolConfig({ ...schoolConfig, name: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-bold"
                    placeholder="Yayasan Pendidikan Budi Utomo Binjai"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    No. Telepon / WhatsApp Sekolah
                  </label>
                  <input
                    type="text"
                    value={schoolConfig.phone}
                    onChange={(e) => setSchoolConfig({ ...schoolConfig, phone: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs"
                    placeholder="+62 812-3456-7890"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Alamat Lengkap Sekolah
                  </label>
                  <textarea
                    rows={2}
                    value={schoolConfig.address}
                    onChange={(e) => setSchoolConfig({ ...schoolConfig, address: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs"
                    placeholder="Jl. Budi Utomo No. 12, Kel. Dataran Tinggi, Kec. Binjai Timur, Kota Binjai, Sumatera Utara 20731"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 4: LANDING PAGE CUSTOMIZATION (Requirement 3) ================= */}
        {activeMainTab === 'landing_page' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                  Pengaturan Tampilan Landing Page
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur urutan foto *background* 7 KAIH, kalimat kutipan, teks sambutan, serta logo 7 KAIH & Yayasan secara langsung.
                </p>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={handleSaveLandingPage}
                className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-colors cursor-pointer disabled:opacity-50"
              >
                <Save size={16} />
                <span>{savingConfig ? 'Menyimpan...' : 'Simpan & Terapkan ke Landing Page'}</span>
              </button>
            </div>

            {/* Logo Settings */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                1. Logo Aplikasi & Yayasan
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    URL Logo 7 KAIH (Gerakan Tujuh Kebiasaan Anak Indonesia Hebat)
                  </label>
                  <div className="flex items-center gap-3">
                    <img
                      src={landingConfig.logoKaihUrl || '/kaih_logo.png'}
                      alt="Logo 7 KAIH"
                      className="w-12 h-12 rounded-xl object-contain border bg-slate-50 p-1 shrink-0"
                    />
                    <input
                      type="text"
                      value={landingConfig.logoKaihUrl}
                      onChange={(e) => setLandingConfig({ ...landingConfig, logoKaihUrl: e.target.value })}
                      placeholder="/kaih_logo.png"
                      className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer border border-slate-300 transition-colors">
                      <Upload size={13} />
                      <span>Unggah dari File Komputer</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadImageFile(f, (url) => setLandingConfig((prev) => ({ ...prev, logoKaihUrl: url })));
                        }}
                      />
                    </label>
                    <span className="text-[11px] text-slate-400">JPG, PNG, WebP, SVG</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    URL Logo Yayasan Pendidikan Budi Utomo
                  </label>
                  <div className="flex items-center gap-3">
                    {landingConfig.logoYaspenUrl ? (
                      <img
                        src={landingConfig.logoYaspenUrl}
                        alt="Logo Yayasan"
                        className="w-12 h-12 rounded-xl object-contain border bg-slate-50 p-1 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                        YASPEN
                      </div>
                    )}
                    <input
                      type="text"
                      value={landingConfig.logoYaspenUrl}
                      onChange={(e) => setLandingConfig({ ...landingConfig, logoYaspenUrl: e.target.value })}
                      placeholder="Masukkan URL foto/logo Yayasan..."
                      className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer border border-slate-300 transition-colors">
                      <Upload size={13} />
                      <span>Unggah dari File Komputer</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadImageFile(f, (url) => setLandingConfig((prev) => ({ ...prev, logoYaspenUrl: url })));
                        }}
                      />
                    </label>
                    <span className="text-[11px] text-slate-400">JPG, PNG, WebP, SVG</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Main Texts Settings */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                2. Teks Utama Sambutan & Fitur
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Judul Sambutan</label>
                  <input
                    type="text"
                    value={landingConfig.heroTitle}
                    onChange={(e) => setLandingConfig({ ...landingConfig, heroTitle: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Sub-Deskripsi Sistem</label>
                  <textarea
                    rows={2}
                    value={landingConfig.heroSubtitle}
                    onChange={(e) => setLandingConfig({ ...landingConfig, heroSubtitle: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Teks Fitur 1</label>
                    <input
                      type="text"
                      value={landingConfig.feature1}
                      onChange={(e) => setLandingConfig({ ...landingConfig, feature1: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Teks Fitur 2</label>
                    <input
                      type="text"
                      value={landingConfig.feature2}
                      onChange={(e) => setLandingConfig({ ...landingConfig, feature2: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Teks Fitur 3</label>
                    <input
                      type="text"
                      value={landingConfig.feature3}
                      onChange={(e) => setLandingConfig({ ...landingConfig, feature3: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Background Slides List & Ordering (Requirement 3) */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    3. Daftar Gambar Background & Urutan Tampilan (Slide 1, 2, 3...)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Foto-foto ini akan berputar otomatis secara berurutan di latar belakang halaman masuk.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddSlide}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 text-xs font-bold cursor-pointer"
                >
                  <Plus size={14} /> + Tambah Slide Foto
                </button>
              </div>

              <div className="space-y-4">
                {(landingConfig.slides || []).map((slide, idx) => (
                  <div
                    key={slide.id || idx}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 transition-colors flex flex-col md:flex-row gap-4 items-start"
                  >
                    <div className="relative w-full md:w-44 h-28 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-200">
                      <img src={slide.image} alt={slide.title} className="w-full h-full object-cover" />
                      <div className="absolute top-1.5 left-1.5 bg-slate-900/80 text-white font-extrabold text-[10px] px-2 py-0.5 rounded-md">
                        Urutan #{idx + 1}
                      </div>
                    </div>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                          URL Gambar Background
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={slide.image}
                            onChange={(e) => handleUpdateSlide(idx, 'image', e.target.value)}
                            className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs bg-white"
                          />
                          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 text-[11px] font-bold cursor-pointer border border-purple-200 transition-colors shrink-0" title="Pilih dari Komputer">
                            <Upload size={12} />
                            <span>Unggah</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleUploadImageFile(f, (url) => handleUpdateSlide(idx, 'image', url));
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                          Tag Kebiasaan (Pill Hijau)
                        </label>
                        <input
                          type="text"
                          value={slide.habit}
                          onChange={(e) => handleUpdateSlide(idx, 'habit', e.target.value)}
                          className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs bg-white"
                          placeholder="Kebiasaan 1: Bangun Pagi"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                          Judul Kegiatan
                        </label>
                        <input
                          type="text"
                          value={slide.title}
                          onChange={(e) => handleUpdateSlide(idx, 'title', e.target.value)}
                          className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs bg-white font-semibold"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                          Kalimat Kutipan / Quote
                        </label>
                        <input
                          type="text"
                          value={slide.quote}
                          onChange={(e) => handleUpdateSlide(idx, 'quote', e.target.value)}
                          className="w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs bg-white italic"
                        />
                      </div>
                    </div>

                    <div className="flex md:flex-col gap-1.5 shrink-0 self-center md:self-start">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveSlide(idx, 'up')}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 cursor-pointer"
                        title="Geser Naik"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === (landingConfig.slides?.length || 1) - 1}
                        onClick={() => handleMoveSlide(idx, 'down')}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 cursor-pointer"
                        title="Geser Turun"
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSlide(idx)}
                        className="p-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                        title="Hapus Slide"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 5: VERSI APLIKASI & FORCE UPDATE PLAY STORE ================= */}
        {activeMainTab === 'app_version' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 max-w-2xl space-y-5">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <Smartphone size={20} className="text-purple-600" />
                Kontrol Versi & Pembaruan Wajib Google Play Store
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Setiap kali Anda merilis versi baru di Play Store, naikkan nilai versi di bawah ini. Aplikasi siswa/orang tua dengan versi lama akan langsung diminta update ke Google Play Store.
              </p>
            </div>

            <form onSubmit={handleSaveVersionConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Versi Terbaru Play Store</label>
                  <input
                    type="text"
                    required
                    value={versionConfig.latest_version}
                    onChange={(e) => setVersionConfig({ ...versionConfig, latest_version: e.target.value })}
                    placeholder="1.2.0"
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Versi Minimum Diizinkan</label>
                  <input
                    type="text"
                    required
                    value={versionConfig.min_required_version}
                    onChange={(e) => setVersionConfig({ ...versionConfig, min_required_version: e.target.value })}
                    placeholder="1.2.0"
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm font-mono font-bold"
                  />
                </div>
              </div>

              <label className="flex items-center gap-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={versionConfig.force_update}
                  onChange={(e) => setVersionConfig({ ...versionConfig, force_update: e.target.checked })}
                  className="w-4 h-4 accent-purple-600"
                />
                <div>
                  <div className="text-xs font-extrabold text-amber-950">Paksa Update (Force Update Wajib)</div>
                  <div className="text-[11px] text-amber-800">
                    Jika aktif, pengguna di bawah versi minimum tidak bisa menutup popup sebelum update di Play Store.
                  </div>
                </div>
              </label>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">URL Google Play Store</label>
                <input
                  type="url"
                  required
                  value={versionConfig.play_store_url}
                  onChange={(e) => setVersionConfig({ ...versionConfig, play_store_url: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan Rilis (Release Notes)</label>
                <textarea
                  rows={3}
                  value={versionConfig.release_notes}
                  onChange={(e) => setVersionConfig({ ...versionConfig, release_notes: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={savingVersion}
                className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-extrabold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Save size={15} />
                <span>{savingVersion ? 'Menyimpan...' : 'Simpan Pengaturan Force Update'}</span>
              </button>
            </form>
          </div>
        )}
      </main>

      {/* MODAL 1: TAMBAH AKUN BARU (SATU PER SATU) */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 shadow-2xl border border-slate-100 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center">
                  <UserPlus size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">Buat Akun Pengguna Baru</h2>
                  <p className="text-xs text-slate-500">
                    Hanya Admin yang dapat menerbitkan akun Guru, Siswa, Kepala Sekolah, & Yayasan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  Pilih Role / Jabatan Akun <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  {[
                    { id: 'guru', label: 'Guru / Wali' },
                    { id: 'siswa', label: 'Siswa' },
                    { id: 'ortu', label: 'Orang Tua' },
                    { id: 'kepsek', label: 'Kepsek' },
                    { id: 'yayasan', label: 'Yayasan' },
                    { id: 'admin', label: 'Admin' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setNewRole(r.id as any)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        newRole === r.id
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Lengkap & Gelar <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-blue-500"
                    placeholder={newRole === 'guru' ? 'Contoh: Dra. Hj. Siti Rahmah, M.Pd' : 'Nama Lengkap'}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Email Login {newRole === 'siswa' || newRole === 'guru' ? <span className="text-slate-400 font-normal">(Opsional)</span> : <span className="text-red-500">*</span>}
                    </label>
                    {(newRole === 'siswa' || newRole === 'guru') && (
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                        {newRole === 'siswa' ? 'Bisa NISN' : 'Bisa NIK'}
                      </span>
                    )}
                  </div>
                  <input
                    type="email"
                    required={newRole !== 'siswa' && newRole !== 'guru' && newRole !== 'ortu'}
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-blue-500"
                    placeholder={
                      newRole === 'siswa'
                        ? 'Kosongkan jika siswa login via NISN'
                        : newRole === 'guru'
                        ? 'Kosongkan jika guru login via NIK'
                        : newRole === 'ortu'
                        ? 'Kosongkan = ortu.<NISN>@ortu.budiutomo.id'
                        : 'nama@budiutomo.com'
                    }
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    {newRole === 'siswa'
                      ? 'Jika kosong, sistem membuatkan email virtual otomatis dari NISN.'
                      : newRole === 'guru'
                      ? 'Jika kosong, sistem membuatkan email virtual otomatis dari NIK.'
                      : 'Alamat email aktif untuk login sistem.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Password Awal <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-blue-500"
                    placeholder="Minimal 6 karakter"
                  />
                </div>
              </div>

              {/* Dynamic Fields for GURU */}
              {newRole === 'guru' && (
                <div className="p-4 rounded-2xl bg-teal-50/60 border border-teal-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold text-teal-900 uppercase tracking-wider">
                      Pengaturan Kelas yang Diajar Guru
                    </h3>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newTeacherAllClasses}
                        onChange={(e) => setNewTeacherAllClasses(e.target.checked)}
                        className="rounded text-teal-600 focus:ring-teal-500"
                      />
                      <span>Akses Semua Kelas</span>
                    </label>
                  </div>

                  {!newTeacherAllClasses && (
                    <>
                      <p className="text-[11px] text-teal-700">
                        Centang kelas yang diajar oleh guru ini (data diambil dari Master Data Kelas):
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto p-1">
                        {allAvailableClasses.map((cls) => {
                          const checked = newTeacherClasses.includes(cls);
                          return (
                            <button
                              key={cls}
                              type="button"
                              onClick={() => toggleClassInList(cls, newTeacherClasses, setNewTeacherClasses)}
                              className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-bold border text-left transition-all cursor-pointer ${
                                checked
                                  ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-teal-50'
                              }`}
                            >
                              {checked ? <CheckSquare size={14} className="shrink-0" /> : <Square size={14} className="shrink-0 text-slate-400" />}
                              <span className="truncate">{cls}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customClassInput}
                          onChange={(e) => setCustomClassInput(e.target.value)}
                          placeholder="Tambah nama kelas lain..."
                          className="flex-1 border border-teal-300 rounded-xl px-3 py-1.5 text-xs bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => addCustomClass(newTeacherClasses, setNewTeacherClasses)}
                          className="px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={14} /> Tambah
                        </button>
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-teal-900 mb-1">
                        NIK Guru (16 Digit KTP)
                      </label>
                      <input
                        type="text"
                        value={newTeacherNik}
                        onChange={(e) => setNewTeacherNik(e.target.value)}
                        placeholder="3201123456780001"
                        className="w-full border border-teal-300 rounded-xl px-3 py-2 text-xs bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-teal-900 mb-1">Mata Pelajaran Diampu</label>
                      <input
                        type="text"
                        value={newTeacherSubjects}
                        onChange={(e) => setNewTeacherSubjects(e.target.value)}
                        placeholder="Misal: Matematika / TKJ"
                        className="w-full border border-teal-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-teal-900 mb-1">Jabatan Guru</label>
                      <input
                        type="text"
                        value={newTeacherPosition}
                        onChange={(e) => setNewTeacherPosition(e.target.value)}
                        placeholder="Wali Kelas / Guru Mapel"
                        className="w-full border border-teal-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Dynamic Fields for ORANG TUA */}
              {newRole === 'ortu' && (
                <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
                  <h3 className="text-xs font-extrabold text-amber-900 uppercase tracking-wider">
                    Tautkan Akun Orang Tua ke Siswa (Hanya Lihat)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-amber-900 mb-1">NISN Anak *</label>
                      <input
                        type="text"
                        required
                        value={newParentChildNisn}
                        onChange={(e) => setNewParentChildNisn(e.target.value)}
                        placeholder="Contoh: 0081234567"
                        className="w-full border border-amber-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-amber-900 mb-1">Hubungan</label>
                      <select
                        value={newParentRelation}
                        onChange={(e) => setNewParentRelation(e.target.value as any)}
                        className="w-full border border-amber-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        <option value="Ayah">Ayah</option>
                        <option value="Ibu">Ibu</option>
                        <option value="Wali">Wali</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-amber-900 mb-1">Pekerjaan</label>
                      <input
                        type="text"
                        value={newParentOccupation}
                        onChange={(e) => setNewParentOccupation(e.target.value)}
                        placeholder="Wiraswasta / PNS"
                        className="w-full border border-amber-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Dynamic Fields for SISWA */}
              {newRole === 'siswa' && (
                <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-3">
                  <h3 className="text-xs font-extrabold text-blue-900 uppercase tracking-wider">
                    Penempatan Kelas & Jurusan Siswa
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">Unit / Jenjang Sekolah</label>
                      <select
                        value={newStudentJenjang}
                        onChange={(e) => setNewStudentJenjang(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        {masterData.jenjang.map((j) => (
                          <option key={j} value={j}>
                            {j}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">Kelas / Rombel</label>
                      <select
                        value={newStudentKelas}
                        onChange={(e) => setNewStudentKelas(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        {allAvailableClasses.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">Jurusan / Kompetensi</label>
                      <select
                        value={newStudentJurusan}
                        onChange={(e) => setNewStudentJurusan(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        {masterData.jurusan.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">NISN / NIS (Opsional)</label>
                      <input
                        type="text"
                        value={newStudentNisn}
                        onChange={(e) => setNewStudentNisn(e.target.value)}
                        placeholder="Nomor Induk Siswa"
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-6 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer shadow-sm"
                >
                  {creating ? 'Menyimpan Akun...' : 'Simpan & Aktifkan Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: EDIT PENGGUNA & ATUR KELAS GURU / SISWA */}
      {editingUser && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 shadow-2xl border border-slate-100 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Edit Data & Hak Kelas Pengguna
                </h2>
                <p className="text-xs text-slate-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEditUser} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Role Sistem</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as any)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm bg-white font-semibold"
                  >
                    <option value="guru">Guru / Wali Kelas</option>
                    <option value="siswa">Siswa</option>
                    <option value="ortu">Orang Tua / Wali</option>
                    <option value="kepsek">Kepala Sekolah</option>
                    <option value="yayasan">Yayasan</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
              </div>

              {editRole === 'guru' && (
                <div className="p-4 rounded-2xl bg-teal-50/70 border border-teal-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold text-teal-900 uppercase">
                      Kelas yang Diajar Guru Ini
                    </h3>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editTeacherAllClasses}
                        onChange={(e) => setEditTeacherAllClasses(e.target.checked)}
                        className="rounded text-teal-600"
                      />
                      <span>Akses Semua Kelas</span>
                    </label>
                  </div>

                  {!editTeacherAllClasses && (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-1">
                        {allAvailableClasses.map((cls) => {
                          const checked = editTeacherClasses.includes(cls);
                          return (
                            <button
                              key={cls}
                              type="button"
                              onClick={() => toggleClassInList(cls, editTeacherClasses, setEditTeacherClasses)}
                              className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-bold border text-left transition-all cursor-pointer ${
                                checked
                                  ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-teal-50'
                              }`}
                            >
                              {checked ? <CheckSquare size={14} className="shrink-0" /> : <Square size={14} className="shrink-0 text-slate-400" />}
                              <span className="truncate">{cls}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customClassInput}
                          onChange={(e) => setCustomClassInput(e.target.value)}
                          placeholder="Tambah kelas baru..."
                          className="flex-1 border border-teal-300 rounded-xl px-3 py-1.5 text-xs bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => addCustomClass(editTeacherClasses, setEditTeacherClasses)}
                          className="px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-bold cursor-pointer"
                        >
                          + Kelas
                        </button>
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-teal-900 mb-1">NIK Guru (16 Digit KTP)</label>
                      <input
                        type="text"
                        value={editTeacherNik}
                        onChange={(e) => setEditTeacherNik(e.target.value)}
                        placeholder="3201123456780001"
                        className="w-full border border-teal-300 rounded-xl px-3 py-2 text-xs bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-teal-900 mb-1">Mata Pelajaran</label>
                      <input
                        type="text"
                        value={editTeacherSubjects}
                        onChange={(e) => setEditTeacherSubjects(e.target.value)}
                        className="w-full border border-teal-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-teal-900 mb-1">Jabatan</label>
                      <input
                        type="text"
                        value={editTeacherPosition}
                        onChange={(e) => setEditTeacherPosition(e.target.value)}
                        className="w-full border border-teal-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {editRole === 'siswa' && (
                <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 space-y-3">
                  <h3 className="text-xs font-extrabold text-blue-900 uppercase">
                    Data Kelas & Jurusan Siswa
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">Jenjang</label>
                      <select
                        value={editStudentJenjang}
                        onChange={(e) => setEditStudentJenjang(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        {masterData.jenjang.map((j) => (
                          <option key={j} value={j}>
                            {j}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">Kelas</label>
                      <select
                        value={editStudentKelas}
                        onChange={(e) => setEditStudentKelas(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        {allAvailableClasses.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">Jurusan</label>
                      <select
                        value={editStudentJurusan}
                        onChange={(e) => setEditStudentJurusan(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                      >
                        {masterData.jurusan.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-blue-900 mb-1">NISN</label>
                      <input
                        type="text"
                        value={editStudentNisn}
                        onChange={(e) => setEditStudentNisn(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3 py-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-6 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: IMPOR MASSAL EXCEL (.XLSX) (Requirement 1) */}
      {showImportModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 sm:p-7 shadow-2xl border border-slate-100 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    Impor & Perbarui Massal Akun (Microsoft Excel .xlsx)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Mendukung file Template Impor maupun file hasil Unduh Data Excel untuk membuat akun baru atau menimpa/memperbarui data sekaligus
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !importing && setShowImportModal(false)}
                disabled={importing}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 space-y-1">
                  <p className="font-bold text-slate-800">Langkah 1: Siapkan File Excel (.xlsx)</p>
                  <p>
                    Gunakan Template Resmi Excel atau langsung unggah ulang file hasil <strong>Unduh Data (Excel .xlsx)</strong> yang sudah diedit.
                    Untuk Guru multi-kelas, pisahkan dengan <code className="bg-slate-200 px-1 rounded">;</code> (contoh: <code className="bg-slate-200 px-1 rounded">XI Bisnis Digital;XI TKJ</code>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadExcelTemplate}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0 cursor-pointer shadow-sm"
                >
                  <Download size={15} />
                  <span>Unduh Template Excel (.xlsx)</span>
                </button>
              </div>

              <div className="p-4 rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-400 transition-colors text-center">
                <label className="cursor-pointer block">
                  <FileSpreadsheet className="w-9 h-9 text-emerald-600 mx-auto mb-2" />
                  <span className="text-sm font-bold text-slate-800 block">
                    Klik untuk Memilih File Excel (.xlsx / .xls) dari Komputer Anda
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5 block">
                    Mendukung berkas Microsoft Excel (.xlsx, .xls) serta CSV — otomatis mendeteksi akun baru & akun yang sudah terdaftar
                  </span>
                  <input
                    type="file"
                    accept=".xlsx, .xls, .csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                    onChange={handleExcelFileUpload}
                    disabled={importing}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Opsi Penanganan Data Jika Akun Sudah Terdaftar */}
              <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200/80 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-xs font-extrabold text-blue-950">
                    Opsi Jika Akun Sudah Terdaftar di Sistem (Email / NISN / NIK Sama):
                  </p>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                    ⚡ Mode Server Admin — Bebas Rate Limit
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setImportConflictMode('overwrite')}
                    className={`text-left p-3 rounded-xl border-2 transition-all cursor-pointer disabled:opacity-60 ${
                      importConflictMode === 'overwrite'
                        ? 'bg-white border-blue-600 shadow-sm ring-2 ring-blue-500/15'
                        : 'bg-white/70 border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                        <RefreshCw size={13} className="text-blue-600" />
                        Timpa & Perbarui
                      </span>
                      <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                        Disarankan
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Menimpa Nama, Role, Kelas, Jurusan, Jenjang, NISN/Mapel & NIK sesuai Excel (kolom kosong di Excel tidak menghapus data lama). Akun baru tetap dibuat.
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setImportConflictMode('fill_empty')}
                    className={`text-left p-3 rounded-xl border-2 transition-all cursor-pointer disabled:opacity-60 ${
                      importConflictMode === 'fill_empty'
                        ? 'bg-white border-emerald-600 shadow-sm ring-2 ring-emerald-500/15'
                        : 'bg-white/70 border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <CheckCircle2 size={13} className="text-emerald-600" />
                      <span className="text-xs font-extrabold text-slate-900">Lengkapi Kosong Saja</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Hanya mengisi kolom yang masih kosong di database tanpa mengubah data lama yang sudah terisi. Akun baru tetap dibuat.
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setImportConflictMode('skip')}
                    className={`text-left p-3 rounded-xl border-2 transition-all cursor-pointer disabled:opacity-60 ${
                      importConflictMode === 'skip'
                        ? 'bg-white border-amber-500 shadow-sm ring-2 ring-amber-500/15'
                        : 'bg-white/70 border-slate-200 hover:border-amber-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <SkipForward size={13} className="text-amber-600" />
                      <span className="text-xs font-extrabold text-slate-900">Lewati yang Sudah Ada</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Hanya membuat akun baru yang belum terdaftar. Akun yang sudah ada dilewati otomatis tanpa error merah.
                    </p>
                  </button>
                </div>

                {importConflictMode !== 'skip' && (
                  <label className="flex items-center gap-2 pt-1 text-[11px] font-semibold text-blue-900 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={importOverwritePassword}
                      disabled={importing}
                      onChange={(e) => setImportOverwritePassword(e.target.checked)}
                      className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Sekalian reset password akun yang sudah terdaftar sesuai kolom <code className="bg-white/80 px-1 rounded font-bold">PASSWORD</code> di Excel{' '}
                      <span className="text-blue-700/80 font-normal">(jika tidak dicentang, password lama pengguna tetap aman)</span>
                    </span>
                  </label>
                )}
              </div>

              {importRows.length > 0 && (() => {
                const newCount = importRows.filter((r) => !r.existingUserId).length;
                const existingCount = importRows.filter((r) => Boolean(r.existingUserId)).length;
                const doneCreated = importRows.filter((r) => r.status === 'success').length;
                const doneUpdated = importRows.filter((r) => r.status === 'updated').length;
                const doneSkipped = importRows.filter((r) => r.status === 'skipped').length;
                const doneError = importRows.filter((r) => r.status === 'error').length;
                const hasProcessed = doneCreated + doneUpdated + doneSkipped + doneError > 0;

                return (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-extrabold text-slate-800 uppercase">
                        Pratinjau Data ({importRows.length} Baris Terbaca dari Excel)
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                          Akun Baru: {newCount}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          Sudah Terdaftar: {existingCount}
                        </span>
                        {hasProcessed && (
                          <>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              ✓ Baru: {doneCreated}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                              ↻ Diperbarui: {doneUpdated}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                              ↷ Dilewati: {doneSkipped}
                            </span>
                            {doneError > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                                ✕ Gagal: {doneError}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {importing && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs font-bold text-emerald-700">
                          <span>Memproses data Excel...</span>
                          <span>
                            {importProgress.done} / {importProgress.total} (
                            {Math.round((importProgress.done / (importProgress.total || 1)) * 100)}%)
                          </span>
                        </div>
                        <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 transition-all duration-200"
                            style={{
                              width: `${Math.round((importProgress.done / (importProgress.total || 1)) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl">
                      <table className="min-w-full divide-y divide-slate-200 text-xs">
                        <thead className="bg-slate-50 sticky top-0 z-10">
                          <tr>
                            <th className="px-3 py-2 text-left font-bold text-slate-600">Nama</th>
                            <th className="px-3 py-2 text-left font-bold text-slate-600">Email</th>
                            <th className="px-3 py-2 text-left font-bold text-slate-600">Role</th>
                            <th className="px-3 py-2 text-left font-bold text-slate-600">Kelas</th>
                            <th className="px-3 py-2 text-left font-bold text-slate-600">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importRows.map((r, i) => (
                            <tr key={i} className={r.existingUserId ? 'bg-amber-50/30' : ''}>
                              <td className="px-3 py-2 font-semibold text-slate-800">{r.full_name}</td>
                              <td className="px-3 py-2 text-slate-600">{r.email}</td>
                              <td className="px-3 py-2 uppercase font-bold text-slate-700">{r.role}</td>
                              <td className="px-3 py-2 text-slate-600">{r.kelas || '-'}</td>
                              <td className="px-3 py-2">
                                {r.status === 'pending' && (
                                  r.existingUserId ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px]">
                                      Sudah Ada &rarr;{' '}
                                      {importConflictMode === 'overwrite'
                                        ? 'Akan Ditimpa'
                                        : importConflictMode === 'fill_empty'
                                        ? 'Akan Dilengkapi'
                                        : 'Akan Dilewati'}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-bold text-[11px]">
                                      Akun Baru
                                    </span>
                                  )
                                )}
                                {r.status === 'success' && (
                                  <span className="text-emerald-600 font-bold">✓ {r.message || 'Berhasil'}</span>
                                )}
                                {r.status === 'updated' && (
                                  <span className="text-indigo-600 font-bold">↻ {r.message || 'Diperbarui'}</span>
                                )}
                                {r.status === 'skipped' && (
                                  <span className="text-slate-500 font-bold">↷ {r.message || 'Dilewati'}</span>
                                )}
                                {r.status === 'error' && (
                                  <span className="text-red-600 font-bold" title={r.message}>
                                    ✕ {r.message}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setShowImportModal(false);
                    setImportRows([]);
                  }}
                  className="px-4 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={importing || importRows.length === 0}
                  onClick={handleRunBulkImport}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer shadow-sm"
                >
                  {importing
                    ? `Memproses (${importProgress.done}/${importProgress.total})...`
                    : importConflictMode === 'overwrite'
                    ? `Proses Impor & Timpa (${importRows.length} Data)`
                    : importConflictMode === 'fill_empty'
                    ? `Proses Impor & Lengkapi (${importRows.length} Data)`
                    : `Proses Akun Baru Saja (${importRows.length} Data)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: UBAH DATA PENGGUNA SEKALIGUS (BULK / MASS EDIT) */}
      {showBulkEditModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-100 my-8 max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white flex items-center justify-center shadow-md">
                  <Edit3 size={22} />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    Ubah Data Sekaligus (Mass Edit)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Memperbarui data{' '}
                    <span className="font-bold text-purple-700">{selectedUserIds.length} pengguna terpilih</span>{' '}
                    secara bersamaan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !bulkApplying && setShowBulkEditModal(false)}
                disabled={bulkApplying}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            {/* Target Breakdown Card */}
            <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-200 mb-5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-purple-900">👥 Target Akun Terpilih:</span>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 font-bold">
                  {selectedStudentsCount} Siswa
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-teal-100 text-teal-800 font-bold">
                  {selectedTeachersCount} Guru
                </span>
                {selectedUserIds.length - selectedStudentsCount - selectedTeachersCount > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                    {selectedUserIds.length - selectedStudentsCount - selectedTeachersCount} Lainnya
                  </span>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleApplyBulkEdit();
              }}
              className="space-y-4"
            >
              <p className="text-xs text-slate-500 font-medium italic">
                💡 Centang kolom yang ingin diubah. Kolom yang tidak dicentang tidak akan terpengaruh/tidak diubah.
              </p>

              {/* 1. UBAH KELAS / ROMBEL */}
              <div
                className={`p-4 rounded-2xl border transition-all ${
                  bulkUpdateClass
                    ? 'bg-blue-50/60 border-blue-300 ring-1 ring-blue-400/20'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkUpdateClass}
                    onChange={(e) => setBulkUpdateClass(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                      Perbarui Kelas / Rombel
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Ubah rombel siswa ke kelas baru atau atur kelas yang diajar guru.
                    </p>
                  </div>
                </label>

                {bulkUpdateClass && (
                  <div className="mt-3.5 pt-3 border-t border-blue-200/80 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Pilih Kelas Tujuan:
                      </label>
                      <select
                        value={bulkTargetClass}
                        onChange={(e) => setBulkTargetClass(e.target.value)}
                        className="w-full border border-blue-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm bg-white font-bold text-slate-800 focus:ring-2 focus:ring-blue-500"
                      >
                        {allAvailableClasses.map((cls) => (
                          <option key={cls} value={cls}>
                            {cls}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Ketik Nama Kelas Baru...</option>
                      </select>
                    </div>

                    {bulkTargetClass === '__CUSTOM__' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Nama Kelas Baru:
                        </label>
                        <input
                          type="text"
                          required
                          value={bulkCustomClass}
                          onChange={(e) => setBulkCustomClass(e.target.value)}
                          placeholder="Misal: XII Bisnis Digital 2 / Kelas X A"
                          className="w-full border border-blue-300 rounded-xl px-3.5 py-2 text-xs sm:text-sm bg-white font-bold"
                        />
                      </div>
                    )}

                    {selectedTeachersCount > 0 && (
                      <div className="p-3 bg-white/80 rounded-xl border border-blue-200 text-xs">
                        <label className="block font-bold text-slate-800 mb-1.5">
                          Tindakan untuk Guru Terpilih ({selectedTeachersCount}):
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                            <input
                              type="radio"
                              name="teacherClassMode"
                              value="replace"
                              checked={bulkTeacherClassMode === 'replace'}
                              onChange={() => setBulkTeacherClassMode('replace')}
                              className="text-blue-600"
                            />
                            <span>Ganti kelas ajar menjadi hanya kelas ini</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                            <input
                              type="radio"
                              name="teacherClassMode"
                              value="add"
                              checked={bulkTeacherClassMode === 'add'}
                              onChange={() => setBulkTeacherClassMode('add')}
                              className="text-blue-600"
                            />
                            <span>Tambahkan kelas ini ke kelas yang sudah ada</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2. UBAH JURUSAN / PEMINATAN */}
              <div
                className={`p-4 rounded-2xl border transition-all ${
                  bulkUpdateJurusan
                    ? 'bg-indigo-50/60 border-indigo-300 ring-1 ring-indigo-400/20'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkUpdateJurusan}
                    onChange={(e) => setBulkUpdateJurusan(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                      Perbarui Jurusan / Peminatan (Khusus Siswa)
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Ubah jurusan seluruh siswa yang dipilih (misal: Bisnis Digital, TKJ, TSM, Akuntansi).
                    </p>
                  </div>
                </label>

                {bulkUpdateJurusan && (
                  <div className="mt-3.5 pt-3 border-t border-indigo-200/80 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Pilih Jurusan Tujuan:
                      </label>
                      <select
                        value={bulkTargetJurusan}
                        onChange={(e) => setBulkTargetJurusan(e.target.value)}
                        className="w-full border border-indigo-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm bg-white font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                      >
                        {masterData.jurusan.map((j) => (
                          <option key={j} value={j}>
                            {j}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Ketik Jurusan Baru...</option>
                      </select>
                    </div>

                    {bulkTargetJurusan === '__CUSTOM__' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Nama Jurusan Baru:
                        </label>
                        <input
                          type="text"
                          required
                          value={bulkCustomJurusan}
                          onChange={(e) => setBulkCustomJurusan(e.target.value)}
                          placeholder="Misal: Manajemen Logistik"
                          className="w-full border border-indigo-300 rounded-xl px-3.5 py-2 text-xs sm:text-sm bg-white font-bold"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 3. UBAH JENJANG / UNIT SEKOLAH */}
              <div
                className={`p-4 rounded-2xl border transition-all ${
                  bulkUpdateJenjang
                    ? 'bg-teal-50/60 border-teal-300 ring-1 ring-teal-400/20'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkUpdateJenjang}
                    onChange={(e) => setBulkUpdateJenjang(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-600 focus:ring-teal-500 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                      Perbarui Jenjang / Unit Sekolah (Khusus Siswa)
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Ubah unit sekolah siswa (SMK Budi Utomo / SMP Budi Utomo / SD Budi Utomo).
                    </p>
                  </div>
                </label>

                {bulkUpdateJenjang && (
                  <div className="mt-3.5 pt-3 border-t border-teal-200/80">
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Pilih Jenjang Sekolah Tujuan:
                    </label>
                    <select
                      value={bulkTargetJenjang}
                      onChange={(e) => setBulkTargetJenjang(e.target.value)}
                      className="w-full border border-teal-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm bg-white font-bold text-slate-800 focus:ring-2 focus:ring-teal-500"
                    >
                      {masterData.jenjang.map((jen) => (
                        <option key={jen} value={jen}>
                          {jen}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* 4. UBAH STATUS AKUN */}
              <div
                className={`p-4 rounded-2xl border transition-all ${
                  bulkUpdateStatus
                    ? 'bg-amber-50/60 border-amber-300 ring-1 ring-amber-400/20'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkUpdateStatus}
                    onChange={(e) => setBulkUpdateStatus(e.target.checked)}
                    className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                      Perbarui Status Akun (Aktif / Nonaktif)
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Ubah status akses akun untuk seluruh pengguna yang dipilih.
                    </p>
                  </div>
                </label>

                {bulkUpdateStatus && (
                  <div className="mt-3.5 pt-3 border-t border-amber-200/80 flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-emerald-800 bg-white px-3 py-2 rounded-xl border border-emerald-300">
                      <input
                        type="radio"
                        name="bulkStatus"
                        value="active"
                        checked={bulkTargetStatus === 'active'}
                        onChange={() => setBulkTargetStatus('active')}
                        className="text-emerald-600"
                      />
                      <span>Setel Aktif (Bisa Login)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-red-800 bg-white px-3 py-2 rounded-xl border border-red-300">
                      <input
                        type="radio"
                        name="bulkStatus"
                        value="inactive"
                        checked={bulkTargetStatus === 'inactive'}
                        onChange={() => setBulkTargetStatus('inactive')}
                        className="text-red-600"
                      />
                      <span>Setel Nonaktif (Blokir Login)</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Daftar Pengguna yang Terdampak (Preview List) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Daftar Pengguna yang Akan Diperbarui ({selectedUsersList.length}):
                </label>
                <div className="max-h-36 overflow-y-auto p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap gap-1.5">
                  {selectedUsersList.map((u) => {
                    const prof = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
                    const name = prof?.full_name || 'Tanpa Nama';
                    const sRow = prof?.id ? studentsMap[prof.id] : null;
                    const sNotes = parseStudentNotes(sRow);
                    const currentCls = sNotes.kelas || '-';

                    return (
                      <span
                        key={u.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 text-slate-800 shadow-2xs"
                      >
                        <span className="font-bold">{name}</span>
                        <span className="text-[10px] text-slate-500">
                          ({u.role === 'siswa' ? `Siswa: ${currentCls}` : u.role.toUpperCase()})
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Progress Bar (Visible while saving) */}
              {bulkApplying && (
                <div className="p-3.5 bg-purple-50 rounded-2xl border border-purple-200 space-y-2">
                  <div className="flex justify-between text-xs font-bold text-purple-900">
                    <span>Sedang memperbarui akun massal...</span>
                    <span>
                      {bulkProgress.done} / {bulkProgress.total}
                    </span>
                  </div>
                  <div className="w-full bg-purple-200 rounded-full h-2.5 overflow-hidden">
                    <div
                      className="bg-purple-600 h-2.5 rounded-full transition-all duration-200"
                      style={{
                        width: `${Math.round((bulkProgress.done / (bulkProgress.total || 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Modal Action Buttons */}
              <div className="mt-6 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={bulkApplying}
                  onClick={() => setShowBulkEditModal(false)}
                  className="px-4 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={bulkApplying || selectedUserIds.length === 0}
                  className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer shadow-md flex items-center gap-2"
                >
                  {bulkApplying ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Memproses Perubahan...</span>
                    </>
                  ) : (
                    <>
                      <Edit3 size={15} />
                      <span>Terapkan ke {selectedUserIds.length} Pengguna</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
