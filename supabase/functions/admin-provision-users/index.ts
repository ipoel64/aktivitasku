import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type UserRole = "siswa" | "guru" | "kepsek" | "yayasan" | "admin";
type ImportMode = "overwrite" | "fill_empty" | "skip";

interface ImportRowInput {
  index?: number;
  full_name: string;
  email: string;
  password?: string;
  role: UserRole;
  kelas?: string;
  jurusan?: string;
  jenjang?: string;
  extra?: string; // NISN for siswa, Mapel for guru
  nik?: string;
  position?: string;
  teacherClasses?: string[];
}

interface RowResult {
  index?: number;
  email: string;
  status: "success" | "updated" | "skipped" | "error";
  message: string;
  userId?: string;
}

const VALID_ROLES = new Set<UserRole>(["siswa", "guru", "kepsek", "yayasan", "admin"]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function isPlaceholder(val?: string | null): boolean {
  const s = String(val || "").trim().toLowerCase();
  return !s || s === "-" || s === "—" || s === "belum pilih kelas" || s === "tanpa nama" || s === "smk/smp budi utomo";
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email);
}

function isSmpClassName(cls: string): boolean {
  return /kelas\s*(vii|viii|ix|7|8|9)/i.test(cls) || /^(vii|viii|ix|7|8|9)[a-z0-9\s-]*$/i.test(cls.trim());
}

function parseTeacherClassesFromRow(tRow: any): string[] {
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
    // ignore invalid JSON
  }
  return [];
}

function parseInputTeacherClasses(rawKelas?: string, explicit?: string[]): string[] {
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

function parseStudentNotes(sRow: any): Record<string, any> {
  if (!sRow?.notes) return {};
  try {
    return typeof sRow.notes === "string" ? JSON.parse(sRow.notes) : sRow.notes;
  } catch {
    return {};
  }
}

function friendlyDbError(err: any): string {
  const msg = String(err?.message || err || "Terjadi kesalahan database");
  if (err?.code === "23505" || msg.includes("duplicate key")) {
    if (msg.toLowerCase().includes("nisn")) return "NISN sudah digunakan akun siswa lain";
    if (msg.toLowerCase().includes("nik")) return "NIK sudah digunakan akun guru lain";
    if (msg.toLowerCase().includes("email")) return "Email sudah digunakan akun lain";
    return "Data duplikat pada kolom unik (Email/NISN/NIK)";
  }
  return msg;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Konfigurasi server Supabase tidak lengkap." }, 500);
    }

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return jsonResponse({ error: "Token autentikasi tidak ditemukan." }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // 1. Verify caller identity & strict admin role
    const {
      data: { user: caller },
      error: callerErr,
    } = await adminClient.auth.getUser(token);

    if (callerErr || !caller) {
      return jsonResponse({ error: "Sesi login tidak valid atau kedaluwarsa. Silakan login ulang." }, 401);
    }

    const { data: callerProfile, error: roleErr } = await adminClient
      .from("users")
      .select("id, role, is_active")
      .eq("id", caller.id)
      .maybeSingle();

    if (roleErr || !callerProfile || callerProfile.role !== "admin" || callerProfile.is_active === false) {
      return jsonResponse(
        { error: "Akses ditolak. Hanya Administrator aktif yang diizinkan menjalankan impor akun." },
        403
      );
    }

    // 2. Parse request body
    const payload = await req.json();
    const mode: ImportMode = ["overwrite", "fill_empty", "skip"].includes(payload?.mode)
      ? payload.mode
      : "overwrite";
    const overwritePassword = Boolean(payload?.overwritePassword);
    const rows: ImportRowInput[] = Array.isArray(payload?.rows) ? payload.rows : [];

    if (rows.length === 0) {
      return jsonResponse({ error: "Daftar baris data kosong." }, 400);
    }
    if (rows.length > 50) {
      return jsonResponse({ error: "Maksimal 50 akun per batch permintaan." }, 400);
    }

    // Lazy cache of Auth users by email (only loaded if an orphan auth user is encountered)
    let authEmailMap: Map<string, string> | null = null;
    const findAuthUserIdByEmail = async (emailLower: string): Promise<string | null> => {
      if (!authEmailMap) {
        authEmailMap = new Map<string, string>();
        let page = 1;
        const perPage = 1000;
        while (page <= 15) {
          const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
          if (error || !data?.users?.length) break;
          for (const u of data.users) {
            if (u.email) {
              authEmailMap.set(u.email.trim().toLowerCase(), u.id);
            }
          }
          if (data.users.length < perPage) break;
          page++;
        }
      }
      return authEmailMap.get(emailLower) ?? null;
    };

    const syncProfileAndRoleTables = async (
      userId: string,
      existingUser: { id: string; email: string; role: string; is_active?: boolean },
      row: ImportRowInput,
      syncMode: "overwrite" | "fill_empty" | "create"
    ): Promise<{ updated: boolean; message: string }> => {
      const targetRole: UserRole =
        syncMode === "fill_empty" && VALID_ROLES.has(existingUser.role as UserRole)
          ? (existingUser.role as UserRole)
          : row.role;

      let changed = syncMode === "create";

      // 1. public.users
      if (syncMode === "create") {
        const { error: uErr } = await adminClient.from("users").upsert({
          id: userId,
          email: existingUser.email,
          role: targetRole,
          is_active: true,
        });
        if (uErr) throw uErr;
      } else if (
        syncMode === "overwrite" &&
        (existingUser.role !== targetRole || existingUser.is_active === false)
      ) {
        const { error: uErr } = await adminClient
          .from("users")
          .update({ role: targetRole, is_active: true })
          .eq("id", userId);
        if (uErr) throw uErr;
        changed = true;
      }

      // 2. public.user_profiles
      const fullNameClean = (row.full_name || "").trim();
      const { data: existingProf } = await adminClient
        .from("user_profiles")
        .select("id, full_name")
        .eq("user_id", userId)
        .maybeSingle();

      let profileId = existingProf?.id as string | undefined;
      if (!profileId) {
        const { data: newProf, error: pErr } = await adminClient
          .from("user_profiles")
          .upsert(
            {
              user_id: userId,
              full_name: fullNameClean || existingUser.email.split("@")[0],
            },
            { onConflict: "user_id" }
          )
          .select("id")
          .single();
        if (pErr) throw pErr;
        profileId = newProf.id;
        changed = true;
      } else if (fullNameClean) {
        const shouldUpdateName =
          syncMode === "create" ||
          (syncMode === "overwrite"
            ? existingProf?.full_name !== fullNameClean
            : isPlaceholder(existingProf?.full_name));
        if (shouldUpdateName) {
          const { error: pUpdErr } = await adminClient
            .from("user_profiles")
            .update({ full_name: fullNameClean })
            .eq("id", profileId);
          if (pUpdErr) throw pUpdErr;
          changed = true;
        }
      }

      // 3. Role-specific tables
      if (targetRole === "siswa" && profileId) {
        const { data: sRow } = await adminClient
          .from("students")
          .select("*")
          .eq("profile_id", profileId)
          .maybeSingle();

        const existingNotes = parseStudentNotes(sRow);
        const curKelas = String(existingNotes.kelas || "").trim();
        const curJurusan = String(existingNotes.jurusan || "").trim();
        const curJenjang = String(existingNotes.jenjang || "").trim();
        const curNisn = String(sRow?.nisn || "").trim();

        const rowKelas = String(row.kelas || "").trim();
        const rowJurusan = String(row.jurusan || "").trim();
        const rowJenjang = String(row.jenjang || "").trim();
        const rowNisn = String(row.extra || "").trim();

        const inferredSmp = isSmpClassName(rowKelas || curKelas);

        let nextKelas = curKelas;
        let nextJenjang = curJenjang;
        let nextJurusan = curJurusan;
        let nextNisn: string | null = curNisn || null;

        if (syncMode === "create" || syncMode === "overwrite") {
          nextKelas = rowKelas || curKelas || (inferredSmp ? "Kelas VII" : "XI Bisnis Digital");
          nextJenjang = rowJenjang || curJenjang || (inferredSmp ? "SMP Budi Utomo" : "SMK Budi Utomo");
          nextJurusan = rowJurusan || curJurusan || (inferredSmp ? "Umum (SMP)" : "Bisnis Digital");
          nextNisn = rowNisn || curNisn || null;
        } else {
          // fill_empty
          if (isPlaceholder(curKelas) && rowKelas) nextKelas = rowKelas;
          if (isPlaceholder(curJenjang) && rowJenjang) nextJenjang = rowJenjang;
          if (isPlaceholder(curJurusan) && rowJurusan) nextJurusan = rowJurusan;
          if (isPlaceholder(curNisn) && rowNisn) nextNisn = rowNisn;
        }

        const eduLevel =
          nextJenjang.toUpperCase().includes("SMP") || isSmpClassName(nextKelas) ? "SMP" : "SMA";

        const studentChanged =
          syncMode === "create" ||
          !sRow?.id ||
          nextKelas !== curKelas ||
          nextJurusan !== curJurusan ||
          nextJenjang !== curJenjang ||
          (nextNisn || "") !== curNisn ||
          sRow?.education_level !== eduLevel;

        if (studentChanged) {
          const updatedNotes = {
            ...existingNotes,
            jenjang: nextJenjang,
            kelas: nextKelas,
            jurusan: nextJurusan,
          };

          const { error: sErr } = await adminClient.from("students").upsert(
            {
              profile_id: profileId,
              nisn: nextNisn,
              education_level: eduLevel,
              notes: JSON.stringify(updatedNotes),
            },
            { onConflict: "profile_id" }
          );
          if (sErr) throw sErr;
          changed = true;
        }
      } else if (targetRole === "guru" && profileId) {
        const { data: tRow } = await adminClient
          .from("teachers")
          .select("*")
          .eq("profile_id", profileId)
          .maybeSingle();

        const existingClasses = parseTeacherClassesFromRow(tRow);
        const inputClasses = parseInputTeacherClasses(row.kelas, row.teacherClasses);
        const curNik = String(tRow?.nik || "").trim();
        const curSubjects = String(tRow?.subjects || "").trim();
        const curPosition = String(tRow?.position || "").trim();

        const rowNik = String(row.nik || "").trim();
        const rowSubjects = String(row.extra || "").trim();
        const rowPosition = String(row.position || "").trim();

        let nextClasses = existingClasses;
        let nextNik: string | null = curNik || null;
        let nextSubjects: string | null = curSubjects || null;
        let nextPosition = curPosition || "Guru / Wali Kelas";

        if (syncMode === "create" || syncMode === "overwrite") {
          nextClasses =
            inputClasses.length > 0
              ? inputClasses
              : existingClasses.length > 0
              ? existingClasses
              : ["SEMUA_KELAS"];
          nextNik = rowNik || curNik || null;
          nextSubjects = rowSubjects || curSubjects || null;
          nextPosition = rowPosition || curPosition || "Guru / Wali Kelas";
        } else {
          if (existingClasses.length === 0 && inputClasses.length > 0) nextClasses = inputClasses;
          if (isPlaceholder(curNik) && rowNik) nextNik = rowNik;
          if (isPlaceholder(curSubjects) && rowSubjects) nextSubjects = rowSubjects;
        }

        const teacherChanged =
          syncMode === "create" ||
          !tRow?.id ||
          JSON.stringify(nextClasses) !== JSON.stringify(existingClasses) ||
          (nextNik || "") !== curNik ||
          (nextSubjects || "") !== curSubjects ||
          nextPosition !== curPosition;

        if (teacherChanged) {
          const { error: tErr } = await adminClient.from("teachers").upsert(
            {
              profile_id: profileId,
              nik: nextNik,
              subjects: nextSubjects,
              position: nextPosition,
              certifications: JSON.stringify({
                assigned_classes: nextClasses,
                updated_at: new Date().toISOString(),
              }),
            },
            { onConflict: "profile_id" }
          );
          if (tErr) throw tErr;
          changed = true;
        }
      }

      if (syncMode === "create") {
        return { updated: true, message: "Akun baru berhasil dibuat" };
      }
      if (!changed) {
        return {
          updated: false,
          message: syncMode === "fill_empty" ? "Sudah lengkap (tidak berubah)" : "Data sudah sama",
        };
      }
      return {
        updated: true,
        message: syncMode === "overwrite" ? "Data ditimpa & diperbarui" : "Kolom kosong dilengkapi",
      };
    };

    // 3. Process each row sequentially inside the batch (fast, server-side, zero rate limits)
    const results: RowResult[] = [];

    for (const rawRow of rows) {
      const role: UserRole = VALID_ROLES.has(rawRow.role) ? rawRow.role : "siswa";
      const row: ImportRowInput = { ...rawRow, role };
      let effectiveEmail = String(row.email || "").trim().toLowerCase();

      if (!effectiveEmail) {
        if (role === "siswa") {
          const cleanNisn = String(row.extra || "").replace(/\D/g, "");
          effectiveEmail = cleanNisn
            ? `${cleanNisn}@siswa.budiutomo.id`
            : `${Date.now()}_${Math.floor(Math.random() * 10000)}@siswa.budiutomo.id`;
        } else {
          const cleanNik = String(row.nik || "").replace(/\D/g, "");
          const cleanName = String(row.full_name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
          effectiveEmail = cleanNik
            ? `${cleanNik}@guru.budiutomo.id`
            : `${cleanName || "guru"}@guru.budiutomo.id`;
        }
      }

      try {
        if (!isValidEmail(effectiveEmail)) {
          results.push({
            index: row.index,
            email: effectiveEmail,
            status: "error",
            message: "Format email tidak valid (periksa akhiran seperti .id / .com)",
          });
          continue;
        }

        // Find existing user in public.users (by email, then NISN, then NIK)
        let existingUser: any = null;

        const { data: byEmail } = await adminClient
          .from("users")
          .select("id, email, role, is_active")
          .ilike("email", effectiveEmail)
          .maybeSingle();

        if (byEmail) {
          existingUser = byEmail;
        } else if (role === "siswa") {
          const cleanNisn = String(row.extra || "").replace(/\D/g, "");
          if (cleanNisn.length >= 4) {
            const { data: sMatch } = await adminClient
              .from("students")
              .select("profile_id, user_profiles!inner(user_id)")
              .eq("nisn", cleanNisn)
              .maybeSingle();
            const matchedUserId = (sMatch as any)?.user_profiles?.user_id;
            if (matchedUserId) {
              const { data: uMatch } = await adminClient
                .from("users")
                .select("id, email, role, is_active")
                .eq("id", matchedUserId)
                .maybeSingle();
              if (uMatch) existingUser = uMatch;
            }
          }
        } else if (role === "guru") {
          const cleanNik = String(row.nik || "").replace(/\D/g, "");
          if (cleanNik.length >= 6) {
            const { data: tMatch } = await adminClient
              .from("teachers")
              .select("profile_id, user_profiles!inner(user_id)")
              .eq("nik", cleanNik)
              .maybeSingle();
            const matchedUserId = (tMatch as any)?.user_profiles?.user_id;
            if (matchedUserId) {
              const { data: uMatch } = await adminClient
                .from("users")
                .select("id, email, role, is_active")
                .eq("id", matchedUserId)
                .maybeSingle();
              if (uMatch) existingUser = uMatch;
            }
          }
        }

        if (existingUser) {
          if (mode === "skip") {
            results.push({
              index: row.index,
              email: existingUser.email || effectiveEmail,
              status: "skipped",
              message: "Dilewati (sudah terdaftar)",
              userId: existingUser.id,
            });
            continue;
          }

          let passwordResetNote = "";
          if (overwritePassword && row.password && row.password.trim().length >= 6) {
            const { error: pwErr } = await adminClient.auth.admin.updateUserById(existingUser.id, {
              password: row.password.trim(),
            });
            if (pwErr) throw pwErr;
            passwordResetNote = " + Password direset";
          }

          const syncRes = await syncProfileAndRoleTables(existingUser.id, existingUser, row, mode);
          const didChange = syncRes.updated || Boolean(passwordResetNote);

          results.push({
            index: row.index,
            email: existingUser.email || effectiveEmail,
            status: didChange ? "updated" : "skipped",
            message: didChange ? `${syncRes.message}${passwordResetNote}` : syncRes.message,
            userId: existingUser.id,
          });
          continue;
        }

        // Brand-new account -> create via Auth Admin API (ZERO rate limit & auto email_confirm!)
        const cleanPassword = String(row.password || "").trim();
        if (cleanPassword.length < 6) {
          results.push({
            index: row.index,
            email: effectiveEmail,
            status: "error",
            message: "Password wajib min. 6 karakter untuk akun baru",
          });
          continue;
        }

        const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
          email: effectiveEmail,
          password: cleanPassword,
          email_confirm: true,
          user_metadata: { full_name: (row.full_name || "").trim() },
        });

        if (createErr) {
          const errStr = String(createErr.message || "");
          const isDupAuth = /already\s+(been\s+)?registered|already\s+exists|duplicate/i.test(errStr);

          if (!isDupAuth) {
            throw createErr;
          }

          // Recover orphan Auth user (exists in auth.users, not yet in public.users)
          if (mode === "skip") {
            results.push({
              index: row.index,
              email: effectiveEmail,
              status: "skipped",
              message: "Dilewati (sudah ada di Auth)",
            });
            continue;
          }

          const orphanAuthId = await findAuthUserIdByEmail(effectiveEmail);
          if (!orphanAuthId) {
            throw createErr;
          }

          if (overwritePassword && cleanPassword.length >= 6) {
            await adminClient.auth.admin.updateUserById(orphanAuthId, { password: cleanPassword });
          }

          const { error: uUpsertErr } = await adminClient.from("users").upsert({
            id: orphanAuthId,
            email: effectiveEmail,
            role,
            is_active: true,
          });
          if (uUpsertErr) throw uUpsertErr;

          await syncProfileAndRoleTables(
            orphanAuthId,
            { id: orphanAuthId, email: effectiveEmail, role, is_active: true },
            row,
            mode
          );

          results.push({
            index: row.index,
            email: effectiveEmail,
            status: "updated",
            message: "Akun dipulihkan & diperbarui",
            userId: orphanAuthId,
          });
          continue;
        }

        const newUserId = createdAuth.user?.id;
        if (!newUserId) {
          throw new Error("Gagal mendapatkan ID akun baru dari Supabase Auth.");
        }

        await syncProfileAndRoleTables(
          newUserId,
          { id: newUserId, email: effectiveEmail, role, is_active: true },
          row,
          "create"
        );

        results.push({
          index: row.index,
          email: effectiveEmail,
          status: "success",
          message: "Akun baru berhasil dibuat",
          userId: newUserId,
        });
      } catch (rowErr: any) {
        results.push({
          index: row.index,
          email: effectiveEmail,
          status: "error",
          message: friendlyDbError(rowErr),
        });
      }
    }

    return jsonResponse({ results }, 200);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || "Terjadi kesalahan internal server." }, 500);
  }
});
