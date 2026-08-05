-- Openranking — Migration incrémentale : ELO de départ par défaut à 1100
-- (≈ "30/4") quand le classement fédéral n'est pas communiqué/reconnu, et
-- création automatique du sport_profiles (tennis) dès l'inscription.
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Avant cette migration, seul un passage par /profile (édition du classement
-- fédéral, cf. modifierClassementFederal dans src/app/profile/page.tsx)
-- créait la ligne sport_profiles d'un joueur. Un compte OAuth (Google/
-- Facebook/X) qui n'y allait jamais restait sans ELO ("non initialisé" côté
-- UI), et le premier match qu'il tentait de faire valider plantait dans
-- applyEloAndClose ("Profils sportifs introuvables"). handle_new_user crée
-- désormais ce profil pour TOUT nouveau compte, quel que soit le moyen
-- d'inscription — email/mot de passe ou OAuth.
--
-- `classement_federal` est lu depuis `raw_user_meta_data` si fourni (nouveau
-- sélecteur de classement fédéral sur /signup, cf. src/components/signup-form.tsx) ;
-- OAuth ne fournissant jamais cette donnée, ces comptes reçoivent toujours le
-- défaut 1100. À tenir synchronisée avec ELO_INITIAL_PAR_DEFAUT (src/lib/elo.ts).

begin;

alter table public.sport_profiles alter column elo_rating set default 1100;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo text;
  v_classement_federal text;
  v_elo_initial numeric;
begin
  if new.raw_user_meta_data->>'user_name' is not null then
    v_pseudo := new.raw_user_meta_data->>'user_name';
  else
    v_pseudo := split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 6);
  end if;

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

  insert into public.users (id, pseudo, email, classement_federal)
  values (new.id, v_pseudo, new.email, v_classement_federal)
  on conflict (id) do nothing;

  select elo_initial into v_elo_initial
  from public.federal_ranking_elo_mapping
  where classement_federal = v_classement_federal;

  insert into public.sport_profiles (user_id, sport, elo_rating)
  values (new.id, 'tennis', coalesce(v_elo_initial, 1100))
  on conflict (user_id, sport) do nothing;

  return new;
end;
$$;

commit;
