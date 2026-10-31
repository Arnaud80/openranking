-- Openranking — Migration 042 : phase finale modifiable.
--
-- L'organisateur d'un tournoi en poules peut changer `phase_finale` tant que
-- les poules ne sont pas terminées. Le défaut des nouvelles lignes est
-- l'élimination directe. Les tournois déjà créés gardent la valeur stockée
-- (la colonne était née à false en migration 040).
--
-- Poules terminées : il existe au moins une poule, et chacune a au moins un
-- match, tous au statut valide, valide_auto ou annule. Un match de tableau
-- (round renseigné) verrouille aussi le choix. Le service-role passe.
-- Même règle que phaseFinaleModifiable dans src/lib/phase-finale.ts.

begin;

alter table public.tournaments
  alter column phase_finale set default true;

comment on column public.tournaments.phase_finale is
  'Tournoi en poules : après le classement des poules, les qualifiés jouent un tableau à élimination directe. Défaut des nouveaux tournois. L''organisateur peut le changer tant que les poules ne sont pas terminées.';

create or replace function public.protege_phase_finale_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_poules_presentes boolean;
  v_poules_ouvertes boolean;
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.phase_finale is distinct from old.phase_finale then
    if auth.uid() is distinct from old.organisateur_id then
      raise exception 'Seul l''organisateur peut modifier la phase finale';
    end if;
    if old.format <> 'poule' then
      raise exception 'La phase finale ne concerne que les tournois en poules';
    end if;
    if exists (
      select 1 from public.matches m
      where m.tournament_id = old.id
        and m.round is not null
    ) then
      raise exception 'La phase finale a déjà commencé';
    end if;

    select exists (
      select 1 from public.tournament_pools p
      where p.tournament_id = old.id
    ) into v_poules_presentes;

    select exists (
      select 1
      from public.tournament_pools p
      where p.tournament_id = old.id
        and (
          not exists (
            select 1 from public.matches m
            where m.pool_id = p.id
          )
          or exists (
            select 1 from public.matches m
            where m.pool_id = p.id
              and m.statut not in ('valide', 'valide_auto', 'annule')
          )
        )
    ) into v_poules_ouvertes;

    if v_poules_presentes and not v_poules_ouvertes then
      raise exception 'Les poules sont terminées : la phase finale ne peut plus être modifiée';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.protege_phase_finale_tournoi() from anon, authenticated, public;

commit;
