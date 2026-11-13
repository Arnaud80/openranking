-- Copie locale du référentiel public des communes (code INSEE, codes
-- postaux, centroïde). Remplie par scripts/importer-communes-geo.mjs, une
-- fois par environnement, pas pendant l'inscription. Tant que
-- communes_geo_etat.prete est faux, un code postal passe encore par
-- geo.api.gouv.fr. La table n'est pas lisible via l'API : aucune policy,
-- et les rôles anon / authenticated n'ont aucun droit.

create or replace function public.codes_postaux_valides(codes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select codes is not null
    and cardinality(codes) >= 1
    and not exists (
      select 1
      from unnest(codes) as cp
      where cp !~ '^[0-9]{5}$'
    );
$$;

revoke all on function public.codes_postaux_valides(text[]) from public, anon, authenticated;
grant execute on function public.codes_postaux_valides(text[]) to service_role;

create table public.communes_geo (
  code text primary key,
  nom text not null,
  codes_postaux text[] not null,
  latitude double precision not null,
  longitude double precision not null,
  constraint communes_geo_code check (code ~ '^[0-9][0-9ABab][0-9]{3}$'),
  constraint communes_geo_nom check (char_length(btrim(nom)) between 1 and 200),
  constraint communes_geo_codes_postaux check (public.codes_postaux_valides(codes_postaux)),
  constraint communes_geo_coordonnees check (
    latitude between -25 and 52
    and longitude between -65 and 56
    and not (latitude = 0 and longitude = 0)
  )
);

create index communes_geo_codes_postaux_idx on public.communes_geo using gin (codes_postaux);

create table public.communes_geo_etat (
  id integer primary key check (id = 1),
  prete boolean not null default false
);

insert into public.communes_geo_etat (id, prete) values (1, false);

alter table public.communes_geo enable row level security;
alter table public.communes_geo force row level security;
revoke all on table public.communes_geo from anon, authenticated, public;
grant all on table public.communes_geo to service_role;

alter table public.communes_geo_etat enable row level security;
alter table public.communes_geo_etat force row level security;
revoke all on table public.communes_geo_etat from anon, authenticated, public;
grant all on table public.communes_geo_etat to service_role;
