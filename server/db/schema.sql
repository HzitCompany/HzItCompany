-- HZ IT Company lead capture schema (Postgres)

-- Spec-required tables
do $$
begin
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'contact_messages'
      and c.relkind = 'v'
  ) then
    execute 'drop view if exists public.contact_messages';
  end if;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'hire_requests'
      and c.relkind = 'v'
  ) then
    execute 'drop view if exists public.hire_requests';
  end if;
end $$;

create table if not exists contact_messages (
  id serial primary key,
  name text,
  email text,
  phone text,
  message text,
  created_at timestamp default now()
);

create table if not exists hire_requests (
  id serial primary key,
  name text,
  email text,
  service text,
  budget text,
  details text,
  created_at timestamp default now()
);

create table if not exists contact_submissions (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  name text not null,
  email text not null,
  phone text null,
  subject text not null,
  message text not null,

  ip inet null,
  user_agent text null,
  referer text null
);

create table if not exists hire_us_submissions (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  name text not null,
  email text not null,
  phone text not null,
  company text null,

  services text[] not null,
  project_name text not null,
  project_description text not null,
  budget text not null,
  timeline text not null,
  reference_url text null,
  additional_notes text null,

  ip inet null,
  user_agent text null,
  referer text null
);

create index if not exists idx_contact_created_at on contact_submissions (created_at desc);
create index if not exists idx_hire_created_at on hire_us_submissions (created_at desc);

-- Pricing
create table if not exists services_pricing (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  service_key text not null,
  service_name text not null,
  plan_key text not null,
  plan_name text not null,
  price_inr integer not null check (price_inr > 0),

  is_active boolean not null default true,
  sort_order integer not null default 0,

  unique (service_key, plan_key)
);

create index if not exists idx_services_pricing_active on services_pricing (is_active, sort_order, service_key);

-- Users (email + phone)
create table if not exists users (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  name text null,
  email text null,
  phone text null,

  is_verified boolean not null default false,
  password_hash text null
);

-- Allow nullable emails while keeping uniqueness for non-null emails.
do $$
begin
  -- If the legacy unique constraint exists, drop it and replace with a partial unique index.
  if exists (
    select 1
    from pg_constraint
    where conname = 'users_email_key'
  ) then
    alter table users drop constraint users_email_key;
  end if;
exception
  when undefined_table then
    -- ignore
end $$;

create unique index if not exists idx_users_email_unique_not_null on users (email) where email is not null;

create unique index if not exists idx_users_phone_unique on users (phone) where phone is not null;

-- Sessions (hashed JWT) for OTP-authenticated flows.
create table if not exists sessions (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  user_id bigint not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz null
);

create index if not exists idx_sessions_user_expires on sessions (user_id, expires_at desc);
create index if not exists idx_sessions_expires on sessions (expires_at desc);

-- Unified submissions
create table if not exists submissions (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  -- user_id is NULL for anonymous (non-logged-in) contact/hire submissions.
  user_id bigint null references users(id) on delete cascade,
  -- Supabase auth UUID stored directly for reliable per-user filtering.
  supabase_uid text null,
  type text not null check (type in ('contact','hire','career')),
  data jsonb not null
);

-- Migration: make user_id nullable if table already exists with NOT NULL constraint.
do $$ begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name   = 'submissions'
      and column_name  = 'user_id'
      and is_nullable  = 'NO'
  ) then
    alter table submissions alter column user_id drop not null;
  end if;
end $$;

-- Migration: add supabase_uid if it doesn't already exist.
do $$ begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name   = 'submissions'
      and column_name  = 'supabase_uid'
  ) then
    alter table submissions add column supabase_uid text null;
  end if;
end $$;

create index if not exists idx_submissions_user_created_at on submissions (user_id, created_at desc);
create index if not exists idx_submissions_type_created_at on submissions (type, created_at desc);
create index if not exists idx_submissions_supabase_uid on submissions (supabase_uid, created_at desc);

-- Custom Career Forms (Admin Part 1 Form Builder)
create table if not exists career_forms (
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
);

alter table career_forms add column if not exists roles jsonb not null default '[]'::jsonb;

create index if not exists idx_career_forms_live on career_forms (is_live, created_at desc);

-- Career applications (private resume/cv storage paths or written text)
create table if not exists career_applications (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  user_id bigint not null references users(id) on delete cascade,
  supabase_uid text null,
  submission_id bigint null references submissions(id) on delete set null,
  form_id bigint null references career_forms(id) on delete set null,
  form_title text null,

  full_name text not null,
  email text not null,
  phone text not null,
  position text not null,
  message text null,

  resume_path text null,
  cv_path text null,
  resume_text text null,
  cv_text text null,

  status text not null default 'new' check (status in ('new','reviewing','shortlisted','rejected','hired')),
  metadata jsonb not null default '{}'::jsonb,
  answers jsonb not null default '{}'::jsonb
);

alter table career_applications add column if not exists form_id bigint null references career_forms(id) on delete set null;
alter table career_applications add column if not exists form_title text null;
alter table career_applications add column if not exists supabase_uid text null;
alter table career_applications add column if not exists resume_text text null;
alter table career_applications add column if not exists cv_text text null;
alter table career_applications add column if not exists answers jsonb not null default '{}'::jsonb;

create index if not exists idx_career_applications_created on career_applications (created_at desc);
create index if not exists idx_career_applications_status_created on career_applications (status, created_at desc);
create index if not exists idx_career_applications_user_created on career_applications (user_id, created_at desc);
create index if not exists idx_career_applications_form_status on career_applications (form_id, status, created_at desc);
create index if not exists idx_career_applications_supabase_uid on career_applications (supabase_uid, created_at desc);

-- Notifications (live forms, published shortlists without PII, company announcements)
create table if not exists notifications (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  type text not null check (type in ('career_form','shortlist','announcement')),
  title text not null,
  message text not null,
  form_id bigint null references career_forms(id) on delete cascade,
  is_published boolean not null default true,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_notifications_published_created on notifications (is_published, created_at desc);

-- Legacy/simple careers table (requested by some deployments)
create table if not exists careers (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  name text,
  email text,
  phone text,
  qualification text,
  position text,
  resume_url text
);

-- OTP codes
create table if not exists otp_codes (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  user_id bigint not null references users(id) on delete cascade,
  channel text not null default 'sms' check (channel in ('sms','email')),
  destination text null,
  otp_hash text not null,
  otp_salt text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz null
);

create index if not exists idx_otp_user_expires on otp_codes (user_id, expires_at desc);
create index if not exists idx_otp_user_channel_expires on otp_codes (user_id, channel, expires_at desc);

-- Clients
create table if not exists clients (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  name text not null,
  email text not null unique,
  password_hash text not null
);

-- Admin users
create table if not exists admin_users (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  email text not null unique,
  name text null,
  is_active boolean not null default true
);

-- Orders
create table if not exists orders (
  id bigserial primary key,
  created_at timestamptz not null default now(),

  name text not null,
  email text not null,
  service_key text not null,
  service_name text not null,
  plan_key text not null,
  plan_name text not null,
  price_inr integer not null check (price_inr > 0),

  payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed','refunded')),
  razorpay_order_id text null,
  razorpay_payment_id text null,
  razorpay_signature text null,

  project_status text not null default 'received' check (project_status in ('received','in_progress','blocked','delivered','closed'))
);

create index if not exists idx_orders_created_at on orders (created_at desc);
create index if not exists idx_orders_email on orders (email);
create unique index if not exists idx_orders_razorpay_payment_id on orders (razorpay_payment_id) where razorpay_payment_id is not null;

-- Invoices
create table if not exists invoices (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  order_id bigint not null references orders(id) on delete cascade,
  invoice_number text not null unique,
  issued_at timestamptz not null default now()
);

create unique index if not exists idx_invoices_order_id on invoices (order_id);

-- Site content (simple CMS)
create table if not exists site_content (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  key text not null unique,
  value jsonb not null
);
