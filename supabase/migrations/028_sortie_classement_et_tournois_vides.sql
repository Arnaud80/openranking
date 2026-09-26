-- Joueurs sans match : sortie du classement public au bout de N mois
-- (admin_settings.delai_sans_match_mois, défaut 3), avec une notification
-- une seule fois (users.classement_sortie_notifiee_at). Un match validé
-- (nb_matchs_joues > 0) les fait réapparaître, sans nouvelle colonne d'état.
--
-- Tournois publics ou privés : si date_fin + N mois est atteinte et qu'aucun
-- match n'a été joué, le batch quotidien les supprime (delete_tournament) et
-- prévient l'organisateur et les inscrits. La liste elle-même est une RPC
-- réservée au service_role ; l'écriture reste dans le batch (dry-run).

begin;

alter table public.users
  add column if not exists classement_sortie_notifiee_at timestamptz;

comment on column public.users.classement_sortie_notifiee_at is
  'Horodatage de l''email « vous n''apparaissez plus dans le classement ». Null tant que l''email n''est pas parti. N''empêche pas le retour au classement dès qu''un match est validé.';

insert into public.admin_settings (cle, valeur, description) values
  ('delai_sans_match_mois', '3'::jsonb, 'Mois sans match validé avant de sortir du classement public, et mois après la date de fin d''un tournoi sans match joué avant sa suppression.')
on conflict (cle) do nothing;

-- Le délai est relu dans chaque fonction (défaut 3, même valeur que
-- DELAI_SANS_MATCH_MOIS_DEFAUT). Pas de fonction helper : get_classement_tennis
-- est appelée par le rôle anon, et un helper révoqué à anon casserait l'appel
-- interne fait avec les droits du propriétaire.

create or replace function public.get_classement_tennis(p_limit integer)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer
)
language sql
security definer
set search_path = public
stable
as $$
  select sp.id, sp.user_id, sp.elo_rating, sp.elo_k_factor, sp.nb_matchs_joues
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  where sp.sport = 'tennis'
    and u.is_deleted = false
    and (
      sp.nb_matchs_joues > 0
      or u.created_at + make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) > now()
    )
  order by sp.elo_rating desc
  limit least(coalesce(p_limit, 50), 500);
$$;

-- Comptes à prévenir : 0 match, échéance dépassée, email pas encore envoyé.
-- security definer car public.users n'est pas lisible par un tiers. Réservé
-- au batch (service_role) : la fonction renvoie des emails.
create or replace function public.lister_joueurs_sortie_classement()
returns table (user_id uuid, email text)
language sql
security definer
set search_path = public
stable
as $$
  select u.id, u.email
  from public.users u
  join public.sport_profiles sp on sp.user_id = u.id and sp.sport = 'tennis'
  where u.is_deleted = false
    and u.classement_sortie_notifiee_at is null
    and sp.nb_matchs_joues = 0
    and u.created_at + make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) <= now();
$$;

-- Tournois (ouverts ou privés) dont la date de fin + N mois est passée et
-- où aucun match n'a été joué. « Joué » = score saisi, ou statut de résultat
-- — même liste que matchCompteCommeJoue (src/lib/inactivite.ts).
create or replace function public.lister_tournois_vides_expires()
returns table (
  id uuid,
  nom text,
  date_fin date,
  organisateur_id uuid
)
language sql
security definer
set search_path = public
stable
as $$
  select t.id, t.nom, t.date_fin, t.organisateur_id
  from public.tournaments t
  where t.date_fin is not null
    and (t.date_fin + make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )))::date <= current_date
    and not exists (
      select 1
      from public.matches m
      where m.tournament_id = t.id
        and (
          m.score_propose is not null
          or m.statut in ('valide', 'valide_auto', 'litige', 'contre_proposition')
        )
    );
$$;

-- La colonne de notification n'est pas modifiable par le joueur (sinon il
-- peut effacer le tampon et recevoir l'email chaque nuit).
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
  return new;
end;
$$;

revoke execute on function public.lister_joueurs_sortie_classement() from anon, authenticated, public;
revoke execute on function public.lister_tournois_vides_expires() from anon, authenticated, public;
revoke execute on function public.protege_colonnes_sensibles_user() from anon, authenticated, public;

grant execute on function public.lister_joueurs_sortie_classement() to service_role;
grant execute on function public.lister_tournois_vides_expires() to service_role;

commit;
