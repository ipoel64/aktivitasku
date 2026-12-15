export type UserRole = "siswa" | "guru" | "kepsek" | "yayasan" | "admin" | "ortu";
export type ImportMode = "overwrite" | "fill_empty" | "skip";

export interface ImportRowInput {
  index?: number;
  full_name: string;
  email: string;
  password?: string;
  role: UserRole;
  kelas?: string;
  jurusan?: string;
  jenjang?: string;
  extra?: string; // NISN for siswa/ortu, Mapel for guru
  nik?: string;
  position?: string;
  teacherClasses?: string[];
  relation?: string;
  occupation?: string;
  childNisn?: string;
  phone?: string;
}

export interface RowResult {
  index?: number;
  email: string;
  status: "success" | "updated" | "skipped" | "error";
  message: string;
  userId?: string;
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const VALID_ROLES = new Set<UserRole>(["siswa", "guru", "kepsek", "yayasan", "admin", "ortu"]);

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

export function isPlaceholder(val?: string | null): boolean {
  const s = String(val || "").trim().toLowerCase();
  return !s || s === "-" || s === "—" || s === "belum pilih kelas" || s === "tanpa nama" || s === "smk/smp budi utomo";
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email);
}

export function isSmpClassName(cls: string): boolean {
  return /kelas\s*(vii|viii|ix|7|8|9)/i.test(cls) || /^(vii|viii|ix|7|8|9)[a-z0-9\s-]*$/i.test(cls.trim());
}

export function parseTeacherClassesFromRow(tRow: any): string[] {
  if (!tRow?.certifications) return [];
  try {
    const parsed = typeof tRow.certifications === "string"
      ? JSON.parse(tRow.certifications)
      : tRow.certifications;
    if (Array.isArray(parsed?.assigned_classes)) {
      return parsed.assigned_classes.filter(Boolean);
    }
    if (Array.isArray(parsed)) {
      return parsed.filter(Boolean);
    }
  } catch {
    // ignore
  }
  return [];
}

export function parseInputTeacherClasses(rawKelas?: string, explicit?: string[]): string[] {
  if (Array.isArray(explicit) && explicit.length > 0) {
    return explicit.map((s) => s.trim()).filter(Boolean);
  }
  const cleaned = String(rawKelas || "").trim();
  if (!cleaned) return [];
  if (/^semua[\s_]*kelas$/i.test(cleaned)) return ["SEMUA_KELAS"];
  return cleaned
    .split(/[;|,]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (/^semua[\s_]*kelas$/i.test(s) ? "SEMUA_KELAS" : s));
}

export function parseJsonNotes(raw: any): Record<string, any> {
  if (!raw) return {};
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return {};
  }
}

export function friendlyDbError(err: any): string {
  const msg = String(err?.message || err || "Terjadi kesalahan database");
  if (err?.code === "23505" || msg.includes("duplicate key")) {
    if (msg.toLowerCase().includes("nisn")) return "NISN sudah digunakan akun siswa lain";
    if (msg.toLowerCase().includes("nik")) return "NIK sudah digunakan akun guru lain";
    if (msg.toLowerCase().includes("email")) return "Email sudah digunakan akun lain";
    return "Data duplikat pada kolom unik (Email/NISN/NIK)";
  }
  return msg;
}
