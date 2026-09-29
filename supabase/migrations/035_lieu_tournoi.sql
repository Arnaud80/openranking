-- Lieu de rattachement d'un tournoi : un club du catalogue, ou une ville.
-- Public (nom, commune, code postal). Pas de latitude : tournaments est
-- lisible par tout le monde, on ne publie pas de point. Les colonnes ne
-- s'écrivent qu'en service-role, après géocodage côté application.
-- Les tournois déjà créés restent sans lieu.

alter table public.tournaments
  add column lieu_ancre text check (lieu_ancre is null or lieu_ancre in ('club', 'commune')),
  add column club_id uuid references public.clubs(id),
  add column lieu_club text,
  add column commune text,
  add column code_postal text;

alter table public.tournaments
  add constraint tournaments_lieu_coherent check (
    (
      lieu_ancre is null
      and club_id is null
      and lieu_club is null
      and commune is null
      and code_postal is null
    )
    or (
      lieu_ancre = 'club'
      and club_id is not null
      and lieu_club is not null
      and btrim(lieu_club) <> ''
      and commune is not null
      and btrim(commune) <> ''
      and code_postal ~ '^[0-9]{5}$'
    )
    or (
      lieu_ancre = 'commune'
      and club_id is null
      and lieu_club is null
      and commune is not null
      and btrim(commune) <> ''
      and code_postal ~ '^[0-9]{5}$'
    )
  );

create index tournaments_club_id_idx on public.tournaments (club_id) where club_id is not null;

create or replace function public.protege_lieu_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.lieu_ancre is not null
       or new.club_id is not null
       or new.lieu_club is not null
       or new.commune is not null
       or new.code_postal is not null then
      raise exception 'Le lieu du tournoi est enregistré par le serveur';
    end if;
    return new;
  end if;
  if new.lieu_ancre is distinct from old.lieu_ancre
     or new.club_id is distinct from old.club_id
     or new.lieu_club is distinct from old.lieu_club
     or new.commune is distinct from old.commune
     or new.code_postal is distinct from old.code_postal then
    raise exception 'Le lieu du tournoi est enregistré par le serveur';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_lieu_tournoi on public.tournaments;
create trigger trg_protege_lieu_tournoi
  before insert or update on public.tournaments
  for each row execute function public.protege_lieu_tournoi();

revoke execute on function public.protege_lieu_tournoi() from anon, authenticated, public;
