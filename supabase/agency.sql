create table if not exists salah.agency_plans(month text primary key check (month ~ '^\d{4}-\d{2}$'), data jsonb not null, updated_at timestamptz not null default now());
create table if not exists salah.agency_ad_days(campaign_key text not null, campaign_name text not null, day text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'), spend numeric not null default 0 check (spend>=0), chats int not null default 0 check (chats>=0), fb_orders int not null default 0 check (fb_orders>=0), updated_at timestamptz not null default now(), primary key(campaign_key,day));
create table if not exists salah.agency_funds(id bigint generated always as identity primary key, kind text not null check (kind in ('own','loan','repay')), amount numeric not null check (amount>0), day text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'), done boolean not null default true, loan_id bigint references salah.agency_funds(id) on delete cascade, notes text not null default '', created_at timestamptz not null default now());
create table if not exists salah.agency_items(id bigint generated always as identity primary key, kind text not null check (kind in ('decision','problem','task')), title text not null, details text not null default '', status text not null default 'open' check (status in ('open','approved','rejected','done')), created_at timestamptz not null default now(), decided_at timestamptz);
alter table salah.agency_plans enable row level security;
alter table salah.agency_ad_days enable row level security;
alter table salah.agency_funds enable row level security;
alter table salah.agency_items enable row level security;
revoke all on salah.agency_plans, salah.agency_ad_days, salah.agency_funds, salah.agency_items from public, anon, authenticated;
