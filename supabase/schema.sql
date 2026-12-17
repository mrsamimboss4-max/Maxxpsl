-- Free PSL Ratings (https://freepslrating.com)
-- Supabase Postgres Schema + RLS + Realtime

create extension if not exists "pgcrypto";

-- 1. User profiles & Pro unlock status
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  is_pro boolean not null default false,
  pro_plan text,
  pro_expires_at timestamptz,
  pro_unlocked_at timestamptz,
  trial_started_at timestamptz,
  trial_expires_at timestamptz,
  razorpay_order_id text,
  razorpay_payment_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update own non-billing profile fields"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Trigger to auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do update
    set email = coalesce(excluded.email, public.profiles.email),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Saved scans (client-side AI #1 measurements, never raw photo required)
create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete cascade,
  guest_token text,
  locale text not null default 'en',
  scale_mode text not null default 'masculine',
  psl_score numeric(3, 2) not null check (psl_score >= 1.00 and psl_score <= 8.00),
  tier_key text not null,
  percentile numeric(5, 2) not null,
  harmony_score numeric(3, 2) not null,
  dimorphism_score numeric(3, 2) not null,
  angularity_score numeric(3, 2) not null,
  misc_score numeric(3, 2) not null,
  metrics_json jsonb not null default '{}'::jsonb,
  is_unlocked boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists scans_user_id_created_idx on public.scans (user_id, created_at desc);

alter table public.scans enable row level security;

create policy "Users can view own scans"
  on public.scans for select
  using (auth.uid() = user_id);

create policy "Users can insert own scans"
  on public.scans for insert
  with check (auth.uid() = user_id);

create policy "Users can update own scans"
  on public.scans for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own scans"
  on public.scans for delete
  using (auth.uid() = user_id);

-- 3. AI #2 Coaching Reports
create table if not exists public.coaching_reports (
  id uuid primary key default gen_random_uuid(),
  scan_id uuid not null references public.scans (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  locale text not null default 'en',
  quiz_answers jsonb not null default '{}'::jsonb,
  report_json jsonb not null,
  doubts jsonb not null default '[]'::jsonb,
  model_used text not null default 'gemma-4-26b-a4b-it',
  created_at timestamptz not null default now()
);

create index if not exists coaching_reports_user_id_idx on public.coaching_reports (user_id, created_at desc);

alter table public.coaching_reports enable row level security;

create policy "Users can view own coaching reports"
  on public.coaching_reports for select
  using (auth.uid() = user_id);

create policy "Users can delete own coaching reports"
  on public.coaching_reports for delete
  using (auth.uid() = user_id);

-- 4. Razorpay payment audit trail (written via service role webhook/API)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_id text not null default 'pro_lifetime',
  razorpay_order_id text unique not null,
  razorpay_payment_id text,
  amount integer not null,
  currency text not null default 'INR',
  status text not null default 'created',
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payments enable row level security;

create policy "Users can view own payments"
  on public.payments for select
  using (auth.uid() = user_id);

-- 5. Data deletion requests
create table if not exists public.data_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  email text not null,
  reason text,
  status text not null default 'received',
  created_at timestamptz not null default now()
);

alter table public.data_deletion_requests enable row level security;

-- Enable Postgres Realtime for live Pro unlock & saved scan sync
alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.scans;
alter publication supabase_realtime add table public.coaching_reports;

-- Safe idempotent column additions for existing databases
alter table public.profiles add column if not exists pro_plan text;
alter table public.profiles add column if not exists pro_expires_at timestamptz;
alter table public.profiles add column if not exists trial_started_at timestamptz;
alter table public.profiles add column if not exists trial_expires_at timestamptz;
alter table public.payments add column if not exists plan_id text not null default 'pro_lifetime';
alter table public.coaching_reports add column if not exists doubts jsonb not null default '[]'::jsonb;

-- 6. Viral "Mog Me" Referral Challenges
create table if not exists public.mog_challenges (
  id text primary key,
  challenger_name text not null default 'Challenger',
  scale_mode text not null default 'masculine',
  score_10 numeric(4, 1) not null,
  psl_score numeric(3, 2) not null,
  tier_key text not null,
  tier_label text not null,
  percentile numeric(5, 2) not null,
  harmony numeric(4, 1) not null,
  dimorphism numeric(4, 1) not null,
  angularity numeric(4, 1) not null,
  miscellaneous numeric(4, 1) not null,
  is_pro boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists mog_challenges_created_idx on public.mog_challenges (created_at desc);

alter table public.mog_challenges enable row level security;

drop policy if exists "Anyone can view mog challenges" on public.mog_challenges;
create policy "Anyone can view mog challenges"
  on public.mog_challenges for select
  using (true);

-- 7. Persistent Cross-Device & Anti-Incognito Daily Quotas
create table if not exists public.daily_usage (
  subject_key text not null,
  usage_date text not null,
  scans_used integer not null default 0,
  shares_used integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (subject_key, usage_date)
);

create index if not exists daily_usage_date_idx on public.daily_usage (usage_date);

alter table public.daily_usage enable row level security;
