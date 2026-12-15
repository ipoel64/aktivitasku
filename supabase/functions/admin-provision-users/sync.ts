import {
  VALID_ROLES,
  UserRole,
  ImportRowInput,
  isPlaceholder,
  isSmpClassName,
  parseTeacherClassesFromRow,
  parseInputTeacherClasses,
  parseJsonNotes,
} from "./types.ts";

export async function syncProfileAndRoleTables(
  adminClient: any,
  userId: string,
  existingUser: { id: string; email: string; role: string; is_active?: boolean },
  row: ImportRowInput,
  syncMode: "overwrite" | "fill_empty" | "create"
): Promise<{ updated: boolean; message: string }> {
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
          ...(row.phone ? { phone: row.phone.trim() } : {}),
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

    const existingNotes = parseJsonNotes(sRow?.notes);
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
      nextKelas = rowKelas || curKelas || (inferredSmp ? "Kelas VIIa" : "XI Bisnis Digital");
      nextJenjang = rowJenjang || curJenjang || (inferredSmp ? "SMP Budi Utomo" : "SMK Budi Utomo");
      nextJurusan = rowJurusan || curJurusan || (inferredSmp ? "Umum (SMP)" : "Bisnis Digital");
      nextNisn = rowNisn || curNisn || null;
    } else {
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
  } else if (targetRole === "ortu" && profileId) {
    if (row.phone && (syncMode === "create" || syncMode === "overwrite")) {
      await adminClient
        .from("user_profiles")
        .update({ phone: row.phone.trim() })
        .eq("id", profileId);
    }

    const { data: pRow } = await adminClient
      .from("parents")
      .select("id, relation, occupation, notes")
      .eq("profile_id", profileId)
      .maybeSingle();

    const rawChildNisn = String(row.childNisn || row.extra || "").replace(/\D/g, "");
    const relationVal = ["Ayah", "Ibu", "Wali"].includes(String(row.relation || ""))
      ? String(row.relation)
      : (pRow?.relation || "Wali");
    const occupationVal = (row.occupation || "").trim() || pRow?.occupation || null;

    const existingNotes = parseJsonNotes(pRow?.notes);
    const nextNotesObj = {
      ...existingNotes,
      ...(rawChildNisn ? { child_nisn: rawChildNisn } : {}),
      ...(row.kelas ? { child_kelas: row.kelas.trim() } : {}),
      updated_at: new Date().toISOString(),
    };

    let parentId = pRow?.id as string | undefined;
    if (!parentId) {
      const { data: insertedParent, error: parentInsErr } = await adminClient
        .from("parents")
        .insert({
          profile_id: profileId,
          relation: relationVal,
          occupation: occupationVal,
          notes: JSON.stringify(nextNotesObj),
        })
        .select("id")
        .single();
      if (parentInsErr) throw parentInsErr;
      parentId = insertedParent.id;
      changed = true;
    } else if (syncMode === "create" || syncMode === "overwrite") {
      const { error: parentUpdErr } = await adminClient
        .from("parents")
        .update({
          relation: relationVal,
          occupation: occupationVal,
          notes: JSON.stringify(nextNotesObj),
        })
        .eq("id", parentId);
      if (parentUpdErr) throw parentUpdErr;
      changed = true;
    }

    if (parentId && rawChildNisn.length >= 4) {
      const { data: childRow } = await adminClient
        .from("students")
        .select("id")
        .eq("nisn", rawChildNisn)
        .maybeSingle();

      if (childRow?.id) {
        const { data: existingLink } = await adminClient
          .from("parent_student")
          .select("id")
          .eq("parent_id", parentId)
          .eq("student_id", childRow.id)
          .maybeSingle();

        if (!existingLink?.id) {
          const { error: linkErr } = await adminClient
            .from("parent_student")
            .insert({ parent_id: parentId, student_id: childRow.id });
          if (linkErr) throw linkErr;
          changed = true;
        }
      }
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
}
