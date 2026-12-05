-- EdgeLog Complete Database Setup (All 3 Migrations — Run once in Supabase SQL Editor)
create extension if not exists "pgcrypto";

create type market_type as enum ('stocks', 'forex', 'crypto', 'futures', 'options', 'other');
create type trade_side as enum ('long', 'short');
create type trade_status as enum ('open', 'closed');
create type plan_type as enum ('free', 'pro');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  base_currency text not null default 'USD',
  timezone text not null default 'UTC',
  starting_balance numeric(18, 2) not null default 0,
  plan plan_type not null default 'free',
  stripe_customer_id text unique,
  stripe_subscription_id text,
  subscription_status text,
  current_period_end timestamptz,
  onboarding_completed boolean not null default false,
  weekly_report_email_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  name text not null,
  kind text not null check (kind in ('strategy', 'emotion', 'mistake')),
  color text,
  unique (user_id, name, kind)
);

create table trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  market market_type not null,
  symbol text not null,
  side trade_side not null,
  status trade_status not null default 'closed',
  quantity numeric(24, 8) not null,
  entry_price numeric(24, 8) not null,
  exit_price numeric(24, 8),
  stop_loss numeric(24, 8),
  take_profit numeric(24, 8),
  fees numeric(18, 4) not null default 0,
  pnl numeric(18, 2),
  r_multiple numeric(10, 2),
  opened_at timestamptz not null,
  closed_at timestamptz,
  notes text,
  lessons text,
  rating smallint check (rating between 1 and 5),
  external_id text,
  source text not null default 'manual',
  ai_review jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, external_id)
);

create index trades_user_closed_at_idx on trades (user_id, closed_at desc);
create index trades_user_symbol_idx on trades (user_id, symbol);

create table trade_tags (
  trade_id uuid references trades on delete cascade,
  tag_id uuid references tags on delete cascade,
  primary key (trade_id, tag_id)
);

create table trade_images (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid not null references trades on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  storage_path text not null,
  caption text,
  created_at timestamptz not null default now()
);

create table ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create table ai_usage (
  user_id uuid references profiles on delete cascade,
  period text not null,
  reviews_used int not null default 0,
  chat_used int not null default 0,
  patterns_used int not null default 0,
  primary key (user_id, period)
);

create table weekly_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  week_start date not null,
  metrics jsonb not null,
  summary_md text not null,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);

alter table profiles enable row level security;
alter table tags enable row level security;
alter table trades enable row level security;
alter table trade_tags enable row level security;
alter table trade_images enable row level security;
alter table ai_messages enable row level security;
alter table ai_usage enable row level security;
alter table weekly_reports enable row level security;

create policy "Users can view own profile" on profiles for select using (auth.uid() = id);
create policy "Users can update own profile" on profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users can insert own profile" on profiles for insert with check (auth.uid() = id);

create policy "Users can view own tags" on tags for select using (auth.uid() = user_id);
create policy "Users can insert own tags" on tags for insert with check (auth.uid() = user_id);
create policy "Users can update own tags" on tags for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own tags" on tags for delete using (auth.uid() = user_id);

create policy "Users can view own trades" on trades for select using (auth.uid() = user_id);
create policy "Users can insert own trades" on trades for insert with check (auth.uid() = user_id);
create policy "Users can update own trades" on trades for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own trades" on trades for delete using (auth.uid() = user_id);

create policy "Users can view own trade_tags" on trade_tags for select
  using (exists (select 1 from trades where trades.id = trade_tags.trade_id and trades.user_id = auth.uid()));
create policy "Users can insert own trade_tags" on trade_tags for insert
  with check (
    exists (select 1 from trades where trades.id = trade_tags.trade_id and trades.user_id = auth.uid())
    and exists (select 1 from tags where tags.id = trade_tags.tag_id and tags.user_id = auth.uid())
  );
create policy "Users can delete own trade_tags" on trade_tags for delete
  using (exists (select 1 from trades where trades.id = trade_tags.trade_id and trades.user_id = auth.uid()));

create policy "Users can view own trade_images" on trade_images for select using (auth.uid() = user_id);
create policy "Users can insert own trade_images" on trade_images for insert with check (auth.uid() = user_id);
create policy "Users can update own trade_images" on trade_images for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own trade_images" on trade_images for delete using (auth.uid() = user_id);

create policy "Users can view own ai_messages" on ai_messages for select using (auth.uid() = user_id);
create policy "Users can insert own ai_messages" on ai_messages for insert with check (auth.uid() = user_id);
create policy "Users can delete own ai_messages" on ai_messages for delete using (auth.uid() = user_id);

create policy "Users can view own ai_usage" on ai_usage for select using (auth.uid() = user_id);
create policy "Users can insert own ai_usage" on ai_usage for insert with check (auth.uid() = user_id);
create policy "Users can update own ai_usage" on ai_usage for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users can view own weekly_reports" on weekly_reports for select using (auth.uid() = user_id);
create policy "Users can insert own weekly_reports" on weekly_reports for insert with check (auth.uid() = user_id);
create policy "Users can delete own weekly_reports" on weekly_reports for delete using (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1))
  );

  insert into public.tags (user_id, name, kind, color)
  values
    (new.id, 'Breakout', 'strategy', '#4F8CFF'),
    (new.id, 'Pullback', 'strategy', '#38BDF8'),
    (new.id, 'Trend Continuation', 'strategy', '#22C58B'),
    (new.id, 'Mean Reversion', 'strategy', '#A78BFA'),
    (new.id, 'Calm', 'emotion', '#22C58B'),
    (new.id, 'Confident', 'emotion', '#4F8CFF'),
    (new.id, 'FOMO', 'emotion', '#F5B946'),
    (new.id, 'Revenge', 'emotion', '#F0566A'),
    (new.id, 'Fear', 'emotion', '#FB923C'),
    (new.id, 'Moved Stop', 'mistake', '#F0566A'),
    (new.id, 'Oversized', 'mistake', '#EF4444'),
    (new.id, 'Early Exit', 'mistake', '#F5B946'),
    (new.id, 'Chased Entry', 'mistake', '#FB923C');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trade-images',
  'trade-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create policy "Users can view own trade images" on storage.objects for select
  using (bucket_id = 'trade-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can upload own trade images" on storage.objects for insert
  with check (bucket_id = 'trade-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can update own trade images" on storage.objects for update
  using (bucket_id = 'trade-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can delete own trade images" on storage.objects for delete
  using (bucket_id = 'trade-images' and (storage.foldername(name))[1] = auth.uid()::text);


-- =====================================================================
-- Migration 2: Broker, Prop Firm & Platform Connections
-- =====================================================================
-- Universal Broker, Prop Firm & Platform Connections with Mandatory RLS

create type broker_platform as enum (
  'mt5',
  'mt4',
  'ctrader',
  'tradelocker',
  'matchtrader',
  'dxtrade',
  'tradovate',
  'rithmic',
  'ibkr',
  'alpaca',
  'oanda',
  'binance',
  'bybit',
  'coinbase',
  'tradingview',
  'custom_webhook'
);

create type broker_auth_mode as enum (
  'investor_password',
  'credentials',
  'api_key',
  'oauth',
  'ea_webhook'
);

create type connection_status as enum (
  'connected',
  'syncing',
  'error',
  'disconnected'
);

create table broker_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  label text not null,
  platform broker_platform not null,
  firm_name text not null,
  account_login text not null,
  server_name text,
  auth_mode broker_auth_mode not null default 'investor_password',
  encrypted_secret text,
  external_account_id text,
  webhook_token text unique not null default encode(gen_random_bytes(24), 'hex'),
  status connection_status not null default 'connected',
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (user_id, platform, account_login, server_name)
);

create index broker_connections_user_idx on broker_connections (user_id, created_at desc);

alter table trades
  add column if not exists connection_id uuid references broker_connections on delete set null;

alter table broker_connections enable row level security;

create policy "Users can view own broker_connections"
  on broker_connections for select
  using (auth.uid() = user_id);

create policy "Users can insert own broker_connections"
  on broker_connections for insert
  with check (auth.uid() = user_id);

create policy "Users can update own broker_connections"
  on broker_connections for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own broker_connections"
  on broker_connections for delete
  using (auth.uid() = user_id);


-- =====================================================================
-- Migration 3: Trading Notebook & Progress Tracker
-- =====================================================================
-- Trading Notebook & Progress Tracker Rules with Mandatory RLS

create table notebook_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  folder text not null default 'My notes',
  title text not null,
  content text not null default '',
  is_favorite boolean not null default false,
  is_trashed boolean not null default false,
  trade_id uuid references trades on delete set null,
  note_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index notebook_notes_user_idx on notebook_notes (user_id, updated_at desc);

create table trading_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  name text not null,
  rule_type text not null check (rule_type in ('start_day_by', 'link_playbook', 'require_stop_loss', 'max_loss_trade', 'max_loss_day', 'custom')),
  condition_value text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table rule_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  checkin_date date not null,
  started_at timestamptz,
  completed_rule_ids uuid[] not null default '{}',
  score_pct numeric(5, 2) not null default 0,
  unique (user_id, checkin_date)
);

alter table notebook_notes enable row level security;
alter table trading_rules enable row level security;
alter table rule_checkins enable row level security;

create policy "Users can view own notebook_notes" on notebook_notes for select using (auth.uid() = user_id);
create policy "Users can insert own notebook_notes" on notebook_notes for insert with check (auth.uid() = user_id);
create policy "Users can update own notebook_notes" on notebook_notes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own notebook_notes" on notebook_notes for delete using (auth.uid() = user_id);

create policy "Users can view own trading_rules" on trading_rules for select using (auth.uid() = user_id);
create policy "Users can insert own trading_rules" on trading_rules for insert with check (auth.uid() = user_id);
create policy "Users can update own trading_rules" on trading_rules for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own trading_rules" on trading_rules for delete using (auth.uid() = user_id);

create policy "Users can view own rule_checkins" on rule_checkins for select using (auth.uid() = user_id);
create policy "Users can insert own rule_checkins" on rule_checkins for insert with check (auth.uid() = user_id);
create policy "Users can update own rule_checkins" on rule_checkins for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own rule_checkins" on rule_checkins for delete using (auth.uid() = user_id);

