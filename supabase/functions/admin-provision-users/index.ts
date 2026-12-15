import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  UserRole,
  ImportMode,
  ImportRowInput,
  RowResult,
  corsHeaders,
  VALID_ROLES,
  jsonResponse,
  isValidEmail,
  friendlyDbError,
} from "./types.ts";
import { syncProfileAndRoleTables } from "./sync.ts";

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

    const isCallerAdmin = callerProfile?.role === "admin";
    const isCallerGuru = callerProfile?.role === "guru";
    if (roleErr || !callerProfile || (!isCallerAdmin && !isCallerGuru) || callerProfile.is_active === false) {
      return jsonResponse(
        { error: "Akses ditolak. Hanya Administrator atau Guru aktif yang diizinkan mengelola akun." },
        403
      );
    }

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

    if (isCallerGuru) {
      const hasForbiddenRole = rows.some((r) => {
        const normalizedRole = VALID_ROLES.has(r.role) ? r.role : "siswa";
        return normalizedRole !== "siswa" && normalizedRole !== "ortu";
      });
      if (hasForbiddenRole) {
        return jsonResponse(
          { error: "Akses ditolak. Guru hanya diizinkan mengelola akun Siswa dan Orang Tua." },
          403
        );
      }
    }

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
        } else if (role === "ortu") {
          const cleanChildNisn = String(row.childNisn || row.extra || "").replace(/\D/g, "");
          const cleanName = String(row.full_name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
          effectiveEmail = cleanChildNisn
            ? `ortu.${cleanChildNisn}@ortu.budiutomo.id`
            : `${cleanName || "ortu"}${Math.floor(Math.random() * 10000)}@ortu.budiutomo.id`;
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

          const syncRes = await syncProfileAndRoleTables(adminClient, existingUser.id, existingUser, row, mode);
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
          user_metadata: { full_name: (row.full_name || "").trim(), role },
        });

        if (createErr) {
          const errStr = String(createErr.message || "");
          const isDupAuth = /already\s+(been\s+)?registered|already\s+exists|duplicate/i.test(errStr);
          if (!isDupAuth) throw createErr;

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
          if (!orphanAuthId) throw createErr;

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
            adminClient,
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
          adminClient,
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
