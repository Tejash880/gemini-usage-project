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
