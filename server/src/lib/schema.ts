import fs from "node:fs/promises";
import path from "node:path";

import { env } from "./env.js";
import { pool } from "./db.js";
import { logger } from "./logger.js";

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

  // Seed GharCare Project – Recruitment Positions (20 roles across 4 departments) once if no forms exist yet.
  const existingForms = await pool.query<{ n: string }>("select count(*)::text as n from career_forms");
  if (Number(existingForms.rows[0]?.n ?? 0) === 0) {
    const gharcareRoles = [
      { id: "role_1", title: "Technical Lead / CTO", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_2", title: "Android App Developer", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_3", title: "Backend Developer", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_4", title: "Frontend Web Developer", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_5", title: "Full-Stack Developer", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_6", title: "UI/UX Designer", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_7", title: "QA / Software Tester", department: "Technology & Development", vacancies: 1, isActive: true },
      { id: "role_8", title: "Customer Support Team Leader", department: "Customer Support", vacancies: 1, isActive: true },
      { id: "role_9", title: "Inbound Calling Executive", department: "Customer Support", vacancies: 1, isActive: true },
      { id: "role_10", title: "Outbound Calling Executive", department: "Customer Support", vacancies: 1, isActive: true },
      { id: "role_11", title: "Email & Chat Support Executive", department: "Customer Support", vacancies: 1, isActive: true },
      { id: "role_12", title: "Complaint & Booking Coordinator", department: "Customer Support", vacancies: 1, isActive: true },
      { id: "role_13", title: "Digital Marketing Manager", department: "Marketing & Growth", vacancies: 1, isActive: true },
      { id: "role_14", title: "Social Media Manager", department: "Marketing & Growth", vacancies: 1, isActive: true },
      { id: "role_15", title: "Graphic Designer & Video Editor", department: "Marketing & Growth", vacancies: 1, isActive: true },
      { id: "role_16", title: "Performance Marketing Specialist (Meta & Google Ads)", department: "Marketing & Growth", vacancies: 1, isActive: true },
      { id: "role_17", title: "Operations Manager", department: "Operations & Sales", vacancies: 1, isActive: true },
      { id: "role_18", title: "Vendor / Technician Onboarding Executive", department: "Operations & Sales", vacancies: 1, isActive: true },
      { id: "role_19", title: "Verification & Training Executive", department: "Operations & Sales", vacancies: 1, isActive: true },
      { id: "role_20", title: "Business Development Executive", department: "Operations & Sales", vacancies: 1, isActive: true },
    ];

    const gharcareFields = [
      {
        id: "q_experience",
        label: "Total Relevant Experience",
        type: "select",
        required: true,
        options: ["Fresher / 0-1 Year", "1-2 Years", "2-4 Years", "4+ Years"],
      },
      {
        id: "q_city",
        label: "Current City & State",
        type: "text",
        required: true,
        placeholder: "e.g. Patna, Bihar",
      },
      {
        id: "q_linkedin",
        label: "LinkedIn / Portfolio / GitHub URL",
        type: "url",
        required: false,
        placeholder: "https://www.linkedin.com/in/...",
      },
      {
        id: "q_joining",
        label: "How soon can you join?",
        type: "radio",
        required: true,
        options: ["Immediately", "Within 15 Days", "Within 30 Days", "Notice Period > 30 Days"],
      },
      {
        id: "q_why_hire",
        label: "Why should we hire you for this GharCare role?",
        type: "textarea",
        required: true,
        placeholder: "Briefly describe your relevant experience and key achievements…",
      },
    ];

    const insertedForm = await pool.query<{ id: number; title: string }>(
      `insert into career_forms (
        title, slug, department, employment_type, location, description, is_live, roles, fields
      ) values ($1,$2,$3,$4,$5,$6,true,$7,$8)
      on conflict (slug) do nothing
      returning id, title`,
      [
        "GharCare Project – Recruitment Positions",
        "gharcare-project-recruitment-2026",
        "All 4 Departments (20 Openings)",
        "Full-time",
        "India / Hybrid & On-site",
        "Select your preferred role from the 20 openings across Technology & Development, Customer Support, Marketing & Growth, and Operations & Sales. Note: These are HZ IT Company internal team roles.",
        JSON.stringify(gharcareRoles),
        JSON.stringify(gharcareFields),
      ]
    );

    const seeded = insertedForm.rows[0];
    if (seeded?.id) {
      await pool.query(
        `insert into notifications (type, title, message, form_id, is_published, metadata)
         values ('career_form', $1, $2, $3, true, $4)`,
        [
          "GharCare Project Hiring: 20 Open Positions Live!",
          "HZ IT Company is hiring across 4 departments (Technology & Development, Customer Support, Marketing & Growth, Operations & Sales). Click to select your role from the dropdown and apply.",
          seeded.id,
          JSON.stringify({ formTitle: seeded.title, rolesCount: 20 }),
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
