create table if not exists localities (
  locality_id text primary key,
  name text not null,
  name_zh text,
  country text,
  types text[] not null default '{}',
  island text,
  region text,
  iata text,
  legacy_short text,
  source_last_updated text,
  updated_at timestamptz not null default now()
);

create table if not exists places (
  place_id text primary key,
  locality_place_id text references localities(locality_id) on delete set null,
  name text not null,
  name_zh text,
  types text[] not null default '{}',
  country text,
  description_zh text,
  is_supplier boolean not null default false,
  tags text[] not null default '{}',
  source_last_updated text,
  updated_at timestamptz not null default now()
);

create index if not exists places_locality_idx on places(locality_place_id);
create index if not exists places_types_idx on places using gin (types);
create index if not exists places_name_zh_idx on places (lower(name_zh));

alter table localities enable row level security;
alter table places enable row level security;

create policy "public read localities" on localities
  for select using (true);

create policy "public read places" on places
  for select using (true);