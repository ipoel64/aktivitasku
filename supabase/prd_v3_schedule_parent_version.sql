-- Migration v3: Force Update Version Config, Class Lesson Schedules & Daily Prep, Parent Portal Access
-- Target Project: zshxtebkopkvhdthavhb

-- 1. App Version Config (Force Update Play Store)
CREATE TABLE IF NOT EXISTS public.app_version_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  latest_version text NOT NULL DEFAULT '1.2.0',
  min_required_version text NOT NULL DEFAULT '1.2.0',
  force_update boolean NOT NULL DEFAULT true,
  play_store_url text NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=com.budiutomo.aktivitasku',
  release_notes text DEFAULT 'Pembaruan wajib AKTIVITAS.KU v1.2.0: perbaikan tampilan kelas, sinkronisasi master data, jadwal mata pelajaran & notifikasi persiapan sekolah, serta portal orang tua.',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_version_config (id, latest_version, min_required_version, force_update, play_store_url, release_notes)
VALUES (
  1,
  '1.2.0',
  '1.2.0',
  true,
  'https://play.google.com/store/apps/details?id=com.budiutomo.aktivitasku',
  'Pembaruan wajib AKTIVITAS.KU v1.2.0: perbaikan data kelas, jadwal mata pelajaran, dan portal orang tua.'
)
ON CONFLICT (id) DO UPDATE SET
  latest_version = EXCLUDED.latest_version,
  min_required_version = EXCLUDED.min_required_version,
  force_update = EXCLUDED.force_update,
  play_store_url = EXCLUDED.play_store_url,
  release_notes = EXCLUDED.release_notes,
  updated_at = now();

-- 2. Class Lesson Schedules Table (Per-Class Weekly Timetable)
CREATE TABLE IF NOT EXISTS public.class_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_name text NOT NULL,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  period_order integer NOT NULL DEFAULT 1,
  start_time text NOT NULL,
  end_time text NOT NULL,
  subject_name text NOT NULL,
  teacher_name text DEFAULT '',
  room_name text DEFAULT '',
  books_required text DEFAULT '',
  notes text DEFAULT '',
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_class_schedules_lookup
  ON public.class_schedules (class_name, day_of_week, period_order, start_time);

-- 3. Class Daily Preparations (Uniform, Extra Items, Reminder Times)
CREATE TABLE IF NOT EXISTS public.class_daily_preparations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_name text NOT NULL,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  uniform_name text DEFAULT '',
  books_summary text DEFAULT '',
  extra_items text DEFAULT '',
  evening_reminder_time text NOT NULL DEFAULT '19:30',
  morning_reminder_time text NOT NULL DEFAULT '05:45',
  reminder_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_name, day_of_week)
);

-- 4. Disable RLS & Grant Open Access matching App Security Pattern
ALTER TABLE public.app_version_config DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_schedules DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_daily_preparations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.parents DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_student DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_version_config TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.class_schedules TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.class_daily_preparations TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parents TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parent_student TO anon, authenticated;

-- 5. Enable Realtime for Schedule & Version Tables
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.class_schedules;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.class_daily_preparations;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.app_version_config;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 6. Update Auth Trigger to respect metadata role (including 'ortu') safely
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_role_text text;
  v_role public.user_role;
  v_full_name text;
BEGIN
  v_role_text := COALESCE(NULLIF(trim(new.raw_user_meta_data->>'role'), ''), 'siswa');
  IF v_role_text IN ('siswa', 'guru', 'admin', 'kepsek', 'yayasan', 'ortu') THEN
    v_role := v_role_text::public.user_role;
  ELSE
    v_role := 'siswa'::public.user_role;
  END IF;

  v_full_name := COALESCE(NULLIF(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1));

  INSERT INTO public.users (id, email, role, language)
  VALUES (new.id, new.email, v_role, 'id')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (user_id, full_name)
  VALUES (new.id, v_full_name)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$function$;
