create table pages(id text primary key, owner_key text not null, name text not null,
  questions jsonb not null, unlocked boolean not null default false,
  claim text,
  created_at timestamptz default now());
create table answers(id bigint generated always as identity primary key,
  page_id text references pages(id) on delete cascade, answers jsonb not null,
  created_at timestamptz default now());
alter table pages enable row level security;
alter table answers enable row level security;
