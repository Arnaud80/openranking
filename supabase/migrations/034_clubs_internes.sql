-- Catalogue de clubs tenu par les joueurs (plus de répertoire externe).
-- Une fiche survit à la suppression du compte qui l'a créée : users.club_id
-- passe à null, la ligne clubs reste. La première graphie gagne : un second
-- joueur qui saisit le même nom normalisé, le même code postal et la même
-- commune ne renomme pas la fiche. Coordonnées = centroïde de commune, posé
-- par le service-role. La table n'est pas lisible via l'API : aucune policy,
-- et les rôles anon / authenticated n'ont aucun droit.

create table public.clubs (
  id uuid primary key default uuid_generate_v4(),
  nom text not null,
  nom_normalise text not null,
  code_postal text not null,
  commune text not null,
  code_commune text,
  latitude double precision not null,
  longitude double precision not null,
  created_at timestamptz not null default now(),
  constraint clubs_nom_non_vide check (char_length(btrim(nom)) between 1 and 80),
  constraint clubs_nom_normalise_non_vide check (
    char_length(nom_normalise) between 1 and 80
    and nom_normalise = lower(nom_normalise)
    and nom_normalise = btrim(nom_normalise)
  ),
  constraint clubs_code_postal check (code_postal ~ '^[0-9]{5}$'),
  constraint clubs_commune_non_vide check (char_length(btrim(commune)) between 1 and 120),
  constraint clubs_code_commune check (
    code_commune is null or code_commune ~ '^[0-9][0-9ABab][0-9]{3}$'
  ),
  constraint clubs_coordonnees check (
    latitude between -25 and 52
    and longitude between -65 and 56
    and not (latitude = 0 and longitude = 0)
  ),
  constraint clubs_identite unique (nom_normalise, code_postal, commune)
);

-- L'unicité indexe déjà nom_normalise en première colonne (égalité et
-- préfixe). Une recherche « contient » reste un parcours : le catalogue
-- est petit, et les jokers saisis sont retirés avant l'ilike.

alter table public.clubs enable row level security;
alter table public.clubs force row level security;
revoke all on table public.clubs from anon, authenticated, public;
grant all on table public.clubs to service_role;

alter table public.users
  add column club_id uuid references public.clubs(id) on delete set null;

create index users_club_id_idx on public.users (club_id);

-- Reprend les ancres club déjà posées (migration 033) avant de retirer
-- geo_source et installation_id. Sans ligne, l'insert ne fait rien.
insert into public.clubs (nom, nom_normalise, code_postal, commune, latitude, longitude)
select distinct on (norm, code_postal, commune)
  btrim(regexp_replace(club, '\s+', ' ', 'g')),
  norm,
  code_postal,
  btrim(commune),
  latitude,
  longitude
from (
  select
    club,
    code_postal,
    btrim(commune) as commune,
    latitude,
    longitude,
    lower(translate(
      btrim(regexp_replace(club, '\s+', ' ', 'g')),
      'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝŸàáâãäåæçèéêëìíîïðñòóôõöøùúûüýÿ',
      'AAAAAAACEEEEIIIIDNOOOOOOUUUUYYaaaaaaaceeeeiiiidnoooooouuuuyy'
    )) as norm
  from public.users
  where ancre_geo = 'club'
    and club is not null
    and code_postal ~ '^[0-9]{5}$'
    and latitude is not null
    and longitude is not null
) source
order by norm, code_postal, commune;

update public.users u
set club_id = c.id
from public.clubs c
where u.ancre_geo = 'club'
  and u.club_id is null
  and c.code_postal = u.code_postal
  and c.commune = btrim(u.commune)
  and c.nom_normalise = lower(translate(
    btrim(regexp_replace(u.club, '\s+', ' ', 'g')),
    'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝŸàáâãäåæçèéêëìíîïðñòóôõöøùúûüýÿ',
    'AAAAAAACEEEEIIIIDNOOOOOOUUUUYYaaaaaaaceeeeiiiidnoooooouuuuyy'
  ));

do $$
begin
  if exists (
    select 1 from public.users where ancre_geo = 'club' and club_id is null
  ) then
    raise exception 'ancre club sans fiche dans le catalogue';
  end if;
end $$;

alter table public.users drop constraint users_ancre_geo_coherente;
alter table public.users drop column geo_source;
alter table public.users drop column installation_id;

alter table public.users
  add constraint users_ancre_geo_coherente check (
    (
      ancre_geo is null
      and code_postal is null
      and commune is null
      and latitude is null
      and longitude is null
      and club_id is null
    )
    or (
      ancre_geo = 'club'
      and club is not null
      and btrim(club) <> ''
      and club_id is not null
      and code_postal ~ '^[0-9]{5}$'
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
    )
    or (
      ancre_geo = 'domicile'
      and club is null
      and club_id is null
      and code_postal ~ '^[0-9]{5}$'
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
    )
  );

create or replace function public.protege_colonnes_sensibles_user()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception 'id non modifiable';
  end if;
  if new.is_deleted is distinct from old.is_deleted
     or new.deleted_at is distinct from old.deleted_at then
    raise exception 'Le statut de suppression du compte est géré par le serveur';
  end if;
  if new.is_blocked is distinct from old.is_blocked
     or new.blocked_message is distinct from old.blocked_message then
    raise exception 'Le statut de blocage est réservé à la modération';
  end if;
  if new.classement_sortie_notifiee_at is distinct from old.classement_sortie_notifiee_at then
    raise exception 'La notification de sortie du classement est gérée par le serveur';
  end if;
  if new.latitude is distinct from old.latitude
     or new.longitude is distinct from old.longitude then
    raise exception 'Les coordonnées sont calculées par le serveur';
  end if;
  if new.ancre_geo is distinct from old.ancre_geo
     or new.code_postal is distinct from old.code_postal
     or new.commune is distinct from old.commune
     or new.club is distinct from old.club
     or new.club_id is distinct from old.club_id then
    raise exception 'Le lieu de jeu est enregistré par le serveur';
  end if;
  return new;
end;
$$;
