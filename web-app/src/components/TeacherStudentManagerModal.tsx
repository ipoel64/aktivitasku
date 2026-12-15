import React, { useState, useEffect } from 'react';
import { X, UserPlus, Edit3, Users, KeyRound, Save, CheckCircle2, AlertCircle } from 'lucide-react';
import type { MasterDataConfig } from '../utils/appConfig';
import {
  provisionStudentOrParentAccount,
  updateStudentRecordByTeacher,
  bulkUpdateStudentsByTeacher,
} from '../utils/provisionHelper';

export type TeacherModalMode =
  | null
  | 'create_student'
  | 'edit_student'
  | 'bulk_edit'
  | 'create_parent';

interface TeacherStudentManagerModalProps {
  mode: TeacherModalMode;
  student?: any | null;
  selectedStudents?: any[];
  masterData: MasterDataConfig;
  allowedClasses?: string[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const TeacherStudentManagerModal: React.FC<TeacherStudentManagerModalProps> = ({
  mode,
  student,
  selectedStudents = [],
  masterData,
  allowedClasses,
  onClose,
  onSuccess,
}) => {
  const classOptions =
    allowedClasses && allowedClasses.length > 0 && !allowedClasses.includes('SEMUA_KELAS')
      ? allowedClasses
      : masterData.kelas;

  const [fullName, setFullName] = useState('');
  const [nisn, setNisn] = useState('');
  const [nis, setNis] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('123456');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [jenjang, setJenjang] = useState(masterData.jenjang[0] || 'SMK Budi Utomo');
  const [jurusan, setJurusan] = useState(masterData.jurusan[0] || 'Bisnis Digital');
  const [kelas, setKelas] = useState(classOptions[0] || '');
  const [parentName, setParentName] = useState('');
  const [relation, setRelation] = useState<'Ayah' | 'Ibu' | 'Wali'>('Wali');
  const [occupation, setOccupation] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setErrorMsg(null);
    if (mode === 'create_student') {
      setFullName('');
      setNisn('');
      setNis('');
      setEmail('');
      setPassword('');
      setPhone('');
      setAddress('');
      setJenjang(masterData.jenjang[1] || masterData.jenjang[0] || 'SMK Budi Utomo');
      setJurusan(masterData.jurusan[1] || masterData.jurusan[0] || 'Bisnis Digital');
      setKelas(classOptions[0] || masterData.kelas[0] || '');
    } else if (mode === 'edit_student' && student) {
      setFullName(student.name || '');
      setNisn(student.nisn && student.nisn !== '-' ? student.nisn : '');
      setNis(student.nis && student.nis !== '-' ? student.nis : '');
      setPhone(student.phone && student.phone !== '-' ? student.phone : '');
      setAddress(student.address && student.address !== '-' ? student.address : '');
      setJenjang(
        student.jenjang && student.jenjang !== '-'
          ? student.jenjang
          : masterData.jenjang[0] || 'SMK Budi Utomo'
      );
      setJurusan(
        student.jurusan && student.jurusan !== '-'
          ? student.jurusan
          : masterData.jurusan[0] || 'Umum (SMP)'
      );
      setKelas(
        student.kelas && student.kelas !== '-' ? student.kelas : classOptions[0] || ''
      );
      setParentName(student.parentNotes?.name && student.parentNotes.name !== '-' ? student.parentNotes.name : '');
    } else if (mode === 'bulk_edit') {
      setJenjang('');
      setJurusan('');
      setKelas(classOptions[0] || masterData.kelas[0] || '');
    } else if (mode === 'create_parent' && student) {
      const childNisn = student.nisn && student.nisn !== '-' ? student.nisn : '';
      const defParentName =
        student.parentNotes?.name && student.parentNotes.name !== '-'
          ? student.parentNotes.name
          : `Orang Tua ${student.name || ''}`.trim();
      setFullName(defParentName);
      setNisn(childNisn);
      setEmail(childNisn ? `ortu.${childNisn}@ortu.budiutomo.id` : '');
      setPassword(childNisn.length >= 6 ? childNisn.slice(0, 8) : 'ortu123456');
      setPhone(student.parentNotes?.phone && student.parentNotes.phone !== '-' ? student.parentNotes.phone : '');
      setRelation('Wali');
      setOccupation(
        student.parentNotes?.occupation && student.parentNotes.occupation !== '-'
          ? student.parentNotes.occupation
          : ''
      );
    }
  }, [mode, student, masterData]);

  if (!mode) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      if (mode === 'create_student') {
        const effectivePassword =
          password.trim() || (nisn.replace(/\D/g, '').length >= 6 ? nisn.replace(/\D/g, '') : '123456');
        const res = await provisionStudentOrParentAccount({
          role: 'siswa',
          fullName,
          email: email.trim() || undefined,
          password: effectivePassword,
          phone,
          address,
          nisn,
          nis,
          jenjang,
          jurusan,
          kelas,
        });
        onSuccess(`${res.message} (Password awal: ${effectivePassword})`);
      } else if (mode === 'edit_student' && student) {
        await updateStudentRecordByTeacher(student, {
          full_name: fullName,
          nisn,
          nis,
          phone,
          address,
          jenjang,
          jurusan,
          kelas,
          parentName,
        });
        onSuccess(`Data siswa ${fullName} berhasil diperbarui.`);
      } else if (mode === 'bulk_edit') {
        if (selectedStudents.length === 0) throw new Error('Pilih minimal 1 siswa.');
        await bulkUpdateStudentsByTeacher(selectedStudents, {
          jenjang: jenjang || undefined,
          jurusan: jurusan || undefined,
          kelas: kelas || undefined,
        });
        onSuccess(`${selectedStudents.length} siswa berhasil diperbarui sekaligus.`);
      } else if (mode === 'create_parent' && student) {
        const res = await provisionStudentOrParentAccount({
          role: 'ortu',
          fullName,
          email: email.trim() || undefined,
          password,
          phone,
          relation,
          occupation,
          childNisn: nisn,
          childKelas: student.kelas !== '-' ? student.kelas : '',
          childStudentId: student.id,
        });
        onSuccess(
          `${res.message} Orang tua dapat login menggunakan NISN anak (${nisn || '-'}) atau email ${res.email}.`
        );
      }
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat menyimpan data.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-100">
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            {mode === 'create_student' && <UserPlus size={18} />}
            {mode === 'edit_student' && <Edit3 size={18} />}
            {mode === 'bulk_edit' && <Users size={18} />}
            {mode === 'create_parent' && <KeyRound size={18} />}
            <span>
              {mode === 'create_student' && 'Tambah Akun & Data Siswa Baru'}
              {mode === 'edit_student' && `Edit Data Siswa — ${student?.name || ''}`}
              {mode === 'bulk_edit' && `Edit Massal (${selectedStudents.length} Siswa)`}
              {mode === 'create_parent' && `Buat Akun Orang Tua — ${student?.name || ''}`}
            </span>
          </div>
          <button onClick={onClose} className="p-1 rounded-full hover:bg-white/20 cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3 max-h-[80vh] overflow-y-auto text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-2">
              <AlertCircle size={15} />
              <span>{errorMsg}</span>
            </div>
          )}

          {(mode === 'create_student' || mode === 'edit_student') && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">NISN *</label>
                  <input
                    type="text"
                    required={mode === 'create_student'}
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="Contoh: 0081234567"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                  />
                </div>
              </div>

              {mode === 'create_student' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Email (Opsional)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Kosongkan = otomatis dari NISN"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Password Awal</label>
                    <input
                      type="text"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Default: NISN / 123456"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jenjang</label>
                  <select
                    value={jenjang}
                    onChange={(e) => setJenjang(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                  >
                    {masterData.jenjang.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurusan</label>
                  <select
                    value={jurusan}
                    onChange={(e) => setJurusan(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                  >
                    {masterData.jurusan.map((jur) => (
                      <option key={jur} value={jur}>{jur}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kelas *</label>
                  <select
                    value={kelas}
                    onChange={(e) => setKelas(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                  >
                    {!classOptions.includes(kelas) && kelas && <option value={kelas}>{kelas}</option>}
                    {classOptions.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Telepon / WA</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                  />
                </div>
                {mode === 'edit_student' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nama Orang Tua / Wali</label>
                    <input
                      type="text"
                      value={parentName}
                      onChange={(e) => setParentName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                    />
                  </div>
                )}
              </div>

              {mode === 'edit_student' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Alamat Domisili</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                  />
                </div>
              )}
            </>
          )}

          {mode === 'bulk_edit' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                Memperbarui {selectedStudents.length} siswa terpilih secara serentak. Biarkan opsi kosong jika tidak ingin diubah.
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Ubah Kelas Menjadi</label>
                <select
                  value={kelas}
                  onChange={(e) => setKelas(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                >
                  <option value="">-- Tidak Diubah --</option>
                  {classOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ubah Jenjang</label>
                  <select
                    value={jenjang}
                    onChange={(e) => setJenjang(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                  >
                    <option value="">-- Tidak Diubah --</option>
                    {masterData.jenjang.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ubah Jurusan</label>
                  <select
                    value={jurusan}
                    onChange={(e) => setJurusan(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                  >
                    <option value="">-- Tidak Diubah --</option>
                    {masterData.jurusan.map((jur) => (
                      <option key={jur} value={jur}>{jur}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {mode === 'create_parent' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
                <p className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-blue-600" />
                  Akses Pantau Orang Tua (Hanya Lihat)
                </p>
                <p className="text-[11px] mt-1">
                  Orang tua akan ditautkan ke siswa <b>{student?.name}</b> (NISN: <b>{nisn || '-'}</b>) untuk memantau realisasi 7 KAIH, rekap, dan jadwal pelajaran anak.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nama Orang Tua / Wali *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hubungan Keluarga</label>
                  <select
                    value={relation}
                    onChange={(e) => setRelation(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                  >
                    <option value="Ayah">Ayah</option>
                    <option value="Ibu">Ibu</option>
                    <option value="Wali">Wali</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">NISN Anak Tertaut *</label>
                  <input
                    type="text"
                    required
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. HP Orang Tua</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email Login Ortu</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ortu.<NISN>@ortu.budiutomo.id"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Password Login *</label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save size={14} />
              <span>{saving ? 'Menyimpan...' : 'Simpan'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
