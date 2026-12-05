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
