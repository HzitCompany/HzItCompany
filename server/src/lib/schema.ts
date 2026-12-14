import fs from "node:fs/promises";
import path from "node:path";

import { env } from "./env.js";
import { pool } from "./db.js";
import { logger } from "./logger.js";
import {
  OFFICIAL_2026_DESCRIPTION,
  OFFICIAL_2026_FIELDS,
  OFFICIAL_2026_ROLES,
} from "./officialJobFormSeed.js";

async function fileExists(filePath: string) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function locateSchemaSqlPath() {
  const candidates = [
    path.resolve(process.cwd(), "db", "schema.sql"),
    path.resolve(process.cwd(), "server", "db", "schema.sql")
  ];

  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate;
  }

  throw new Error(
    `Could not find schema.sql. Looked in: ${candidates.join(", ")}. ` +
      "Run the SQL in server/db/schema.sql manually, or start the server with cwd=server."
  );
}

async function isCoreSchemaPresent() {
  const result = await pool.query<Record<string, string | null>>(
    [
      "select",
      "to_regclass('public.users') as users,",
      "to_regclass('public.otp_codes') as otp_codes,",
      "to_regclass('public.sessions') as sessions,",
      "to_regclass('public.submissions') as submissions,",
      "to_regclass('public.admin_users') as admin_users,",
      "to_regclass('public.contact_submissions') as contact_submissions,",
      "to_regclass('public.hire_us_submissions') as hire_us_submissions,",
      "to_regclass('public.career_applications') as career_applications,",
      "to_regclass('public.site_content') as site_content,",
      "to_regclass('public.services_pricing') as services_pricing"
    ].join("\n")
  );

  const row = result.rows[0] ?? {};

  const requiredKeys = ["users", "sessions", "submissions", "admin_users"] as const;
  const optionalKeys = [
    "otp_codes",
    "contact_submissions",
    "hire_us_submissions",
    "career_applications",
    "site_content",
    "services_pricing"
  ] as const;

  const missingRequired = requiredKeys.filter((key) => !row[key]);
  const missingOptional = optionalKeys.filter((key) => !row[key]);

  return {
    ok: missingRequired.length === 0,
    missingRequired: [...missingRequired],
    missingOptional: [...missingOptional]
  };
}

export async function getSchemaStatus() {
  return isCoreSchemaPresent();
}

export async function ensureCareerFeaturesSchema() {
  const ddl = [
    `create table if not exists career_forms (
      id bigserial primary key,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      title text not null,
      slug text not null unique,
      department text null,
      employment_type text null,
      location text null,
      description text null,
      is_live boolean not null default true,
      deadline timestamptz null,
      roles jsonb not null default '[]'::jsonb,
      fields jsonb not null default '[]'::jsonb
    )`,
    `alter table career_forms add column if not exists roles jsonb not null default '[]'::jsonb`,
    `create index if not exists idx_career_forms_live on career_forms (is_live, created_at desc)`,
    `create table if not exists notifications (
      id bigserial primary key,
      created_at timestamptz not null default now(),
      type text not null check (type in ('career_form','shortlist','announcement')),
      title text not null,
      message text not null,
      form_id bigint null references career_forms(id) on delete cascade,
      is_published boolean not null default true,
      metadata jsonb not null default '{}'::jsonb
    )`,
    `create index if not exists idx_notifications_published_created on notifications (is_published, created_at desc)`,
    `create table if not exists career_form_drafts (
      id bigserial primary key,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      expires_at timestamptz not null default (now() + interval '7 days'),
      supabase_uid text not null,
      user_id bigint null references users(id) on delete set null,
      form_id bigint not null references career_forms(id) on delete cascade,
      form_title text not null,
      form_slug text null,
      draft_data jsonb not null default '{}'::jsonb,
      unique (supabase_uid, form_id)
    )`,
    `create index if not exists idx_career_form_drafts_uid_updated on career_form_drafts (supabase_uid, updated_at desc)`,
    `do $$ begin
      if to_regclass('public.career_applications') is not null then
        alter table career_applications add column if not exists form_id bigint null references career_forms(id) on delete set null;
        alter table career_applications add column if not exists form_title text null;
        alter table career_applications add column if not exists supabase_uid text null;
        alter table career_applications add column if not exists resume_text text null;
        alter table career_applications add column if not exists cv_text text null;
        alter table career_applications add column if not exists answers jsonb not null default '{}'::jsonb;
        create index if not exists idx_career_applications_form_status on career_applications (form_id, status, created_at desc);
        create index if not exists idx_career_applications_supabase_uid on career_applications (supabase_uid, created_at desc);
      end if;
    end $$`
  ];

  for (const statement of ddl) {
    await pool.query(statement);
  }

  // Seed or upgrade the official 2026-27 8-section form so /careers always has the live official form when no other live form exists.
  const existingOfficial = await pool.query<{ id: number; field_count: number; is_live: boolean; app_count: string }>(
    `select cf.id,
            coalesce(jsonb_array_length(coalesce(cf.fields, '[]'::jsonb)), 0)::int as field_count,
            cf.is_live,
            (select count(*)::text from career_applications ca where ca.form_id = cf.id) as app_count
     from career_forms cf
     where cf.slug = 'gharcare-project-recruitment-2026'
     limit 1`
  );
  const liveFormsRow = await pool.query<{ n: string }>(
    "select count(*)::text as n from career_forms where is_live = true"
  );
  const liveCount = Number(liveFormsRow.rows[0]?.n ?? 0);

  if (existingOfficial.rows.length === 0) {
    if (liveCount === 0) {
      const insertedForm = await pool.query<{ id: number; title: string }>(
        `insert into career_forms (
          title, slug, department, employment_type, location, description, is_live, roles, fields
        ) values ($1,$2,$3,$4,$5,$6,true,$7,$8)
        on conflict (slug) do nothing
        returning id, title`,
        [
          "HZ IT Company — Job Application Form (2026–27)",
          "gharcare-project-recruitment-2026",
          "All 4 Departments (20 Openings)",
          "Full-Time / Part-Time / Internship",
          "India / Work From Office, Remote & Hybrid",
          OFFICIAL_2026_DESCRIPTION,
          JSON.stringify(OFFICIAL_2026_ROLES),
          JSON.stringify(OFFICIAL_2026_FIELDS),
        ]
      );

      const seeded = insertedForm.rows[0];
      if (seeded?.id) {
        await pool.query(
          `insert into notifications (type, title, message, form_id, is_published, metadata)
           values ('career_form', $1, $2, $3, true, $4)`,
          [
            "HZ IT Company Recruitment (2026–27): 20 Open Positions Live!",
            "Apply for Available Positions across 4 departments (Technology & Development, Customer Support, Marketing & Growth, Operations & Sales). Click to fill out the official application form.",
            seeded.id,
            JSON.stringify({ formTitle: seeded.title, rolesCount: 20 }),
          ]
        );
      }
    }
  } else {
    const off = existingOfficial.rows[0];
    // If no submissions exist yet and fields were minimal (< 10), upgrade to the 8-section 2026-27 form.
    // Also ensure it is live when there are currently zero live forms.
    if (Number(off.app_count ?? 0) === 0 && (off.field_count < 10 || liveCount === 0)) {
      await pool.query(
        `update career_forms
         set title = $1,
             department = $2,
             employment_type = $3,
             location = $4,
             description = $5,
             is_live = case when $8 = 0 then true else is_live end,
             roles = case when jsonb_array_length(coalesce(fields, '[]'::jsonb)) < 10 then $6::jsonb else roles end,
             fields = case when jsonb_array_length(coalesce(fields, '[]'::jsonb)) < 10 then $7::jsonb else fields end,
             updated_at = now()
         where id = $9`,
        [
          "HZ IT Company — Job Application Form (2026–27)",
          "All 4 Departments (20 Openings)",
          "Full-Time / Part-Time / Internship",
          "India / Work From Office, Remote & Hybrid",
          OFFICIAL_2026_DESCRIPTION,
          JSON.stringify(OFFICIAL_2026_ROLES),
          JSON.stringify(OFFICIAL_2026_FIELDS),
          liveCount,
          off.id,
        ]
      );
    }
  }
}

export async function ensureSchemaOrThrow() {
  const state = await isCoreSchemaPresent();
  if (state.ok) {
    await ensureCareerFeaturesSchema();
    return;
  }

  if (!env.DB_AUTO_SCHEMA) {
    throw new Error(
      [
        "Database schema is missing or out of date.",
        state.missingRequired.length ? `Missing: ${state.missingRequired.join(", ")}` : "",
        "Apply server/db/schema.sql to your Postgres/Supabase database, or set DB_AUTO_SCHEMA=true and restart the server."
      ]
        .filter(Boolean)
        .join(" ")
    );
  }

  const schemaPath = await locateSchemaSqlPath();
  logger.warn({ schemaPath }, "Database schema missing; applying schema.sql");

  const sql = await fs.readFile(schemaPath, "utf8");
  await pool.query(sql);

  const after = await isCoreSchemaPresent();
  if (!after.ok) {
    throw new Error(
      `Schema apply finished, but required tables are still missing: ${after.missingRequired.join(", ")}`
    );
  }

  logger.info("Database schema applied successfully");
}

// ── Incremental migrations ────────────────────────────────────────────────────
// These run on every startup and are fully idempotent (safe to re-run).
// Add new migrations here instead of modifying schema.sql when altering
// existing live tables.
const MIGRATIONS: { name: string; sql: string }[] = [
  {
    name: "make_submissions_user_id_nullable",
    sql: `
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name   = 'submissions'
            AND column_name  = 'user_id'
            AND is_nullable  = 'NO'
        ) THEN
          ALTER TABLE submissions ALTER COLUMN user_id DROP NOT NULL;
        END IF;
      END $$;
    `
  },
  {
    name: "remove_feb2026_legacy_career_apps",
    sql: `
      DO $$ BEGIN
        IF to_regclass('public.career_applications') IS NOT NULL THEN
          DELETE FROM career_applications
          WHERE form_id IS NULL AND created_at < '2026-03-01T00:00:00Z';
        END IF;
        IF to_regclass('public.submissions') IS NOT NULL THEN
          DELETE FROM submissions
          WHERE type = 'career' AND (data->>'formId') IS NULL AND created_at < '2026-03-01T00:00:00Z';
        END IF;
        IF to_regclass('public.careers') IS NOT NULL THEN
          DELETE FROM careers WHERE created_at < '2026-03-01T00:00:00Z';
        END IF;
      END $$;
    `
  }
];

export async function runMigrations() {
  for (const migration of MIGRATIONS) {
    try {
      await pool.query(migration.sql);
      logger.info({ migration: migration.name }, "Migration applied");
    } catch (err) {
      // Log but don't crash — a failed migration should not prevent the server
      // from starting. The affected feature will surface its own error.
      logger.error({ migration: migration.name, err }, "Migration failed (non-fatal)");
    }
  }
}
