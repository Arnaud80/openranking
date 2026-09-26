-- Dates affichées sur la fiche publique /players/[id].
-- Inscription = public.users.created_at.
-- Dernière connexion = la plus récente entre auth.users.last_sign_in_at
-- et auth.sessions.updated_at (session encore utilisée). max() ignore
-- les nulls, là où la fonction greatest renverrait null si l'une des
-- deux dates manque. Un compte supprimé ne renvoie aucune ligne.
--
-- Lecture publique, même posture que get_public_profiles : la fiche est
-- consultable sans compte. anon reste autorisé — ce n'est pas une
-- fonction d'écriture.

create or replace function public.get_joueur_activite(p_user_id uuid)
returns table (
  inscrit_le timestamptz,
  derniere_connexion timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    u.created_at,
    (
      select max(candidat)
      from unnest(array[
        a.last_sign_in_at,
        (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)
      ]) as candidat
    )
  from public.users u
  left join auth.users a on a.id = u.id
  where u.id = p_user_id
    and u.is_deleted = false;
$$;

grant execute on function public.get_joueur_activite(uuid) to anon, authenticated, service_role;
