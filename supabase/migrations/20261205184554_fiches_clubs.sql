-- Fiches collaboratives : les tables restent privées, exposées par le serveur.
grant execute on function public.email_confirme(uuid) to service_role;
alter table public.clubs
  add column adresse jsonb,
  add column informations jsonb not null default '{"terrains":[],"bureau":[]}'::jsonb,
  add column updated_at timestamptz not null default now(),
  add column updated_by uuid references public.users(id) on delete set null,
  add column revision integer not null default 0,
  add column archived boolean not null default false,
  add column edition_suspendue boolean not null default false,
  add constraint clubs_adresse_objet check (adresse is null or jsonb_typeof(adresse) = 'object'),
  add constraint clubs_informations_objet check (jsonb_typeof(informations) = 'object');

create table public.club_revisions (
  id uuid primary key default uuid_generate_v4(),
  club_id uuid not null references public.clubs(id),
  auteur_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  avant jsonb,
  apres jsonb not null,
  motif text not null default 'contribution'
);
create index club_revisions_club_date_idx on public.club_revisions(club_id, created_at desc);
create index club_revisions_date_idx on public.club_revisions(created_at);

-- Le compteur survit à la purge des révisions et sérialise les contributions.
create table public.club_quotas (
  user_id uuid not null references public.users(id) on delete cascade,
  jour date not null,
  nombre integer not null check (nombre between 0 and 10),
  primary key(user_id, jour)
);
create table public.club_restrictions (
  user_id uuid primary key references public.users(id) on delete cascade,
  motif text not null,
  created_at timestamptz not null default now()
);
create table public.club_signalements (
  id uuid primary key default uuid_generate_v4(),
  club_id uuid not null references public.clubs(id),
  auteur_id uuid references public.users(id) on delete set null,
  motif text not null check (char_length(btrim(motif)) between 10 and 2000),
  created_at timestamptz not null default now(),
  traite_at timestamptz,
  email_envoye_at timestamptz
);
create index club_signalements_auteur_date_idx on public.club_signalements(auteur_id, created_at);
create index club_signalements_a_traiter_idx on public.club_signalements(created_at) where traite_at is null;

alter table public.club_revisions enable row level security;
alter table public.club_quotas enable row level security;
alter table public.club_restrictions enable row level security;
alter table public.club_signalements enable row level security;
revoke all on public.club_revisions, public.club_quotas, public.club_restrictions, public.club_signalements from public, anon, authenticated;
grant all on public.club_revisions, public.club_quotas, public.club_restrictions, public.club_signalements to service_role;

-- SECURITY INVOKER, service-role uniquement. p_auteur est issu de getUser()
-- dans la Server Action, jamais d'un identifiant transmis par le navigateur.
create function public.enregistrer_fiche_club(p_auteur uuid, p_id uuid, p_revision integer, p_fiche jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_avant jsonb;
  v_apres jsonb;
  v_club public.clubs%rowtype;
  v_id uuid;
  v_jour date := (now() at time zone 'Europe/Paris')::date;
  v_nombre integer;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if not exists (
    select 1 from public.users u
    where u.id=p_auteur and not u.is_deleted and not u.is_blocked
      and nullif(btrim(u.prenom),'') is not null and nullif(btrim(u.nom),'') is not null
      and public.email_confirme(u.id)
  ) then raise exception 'Compte confirmé, prénom et nom requis'; end if;
  if exists(select 1 from public.club_restrictions where user_id=p_auteur) then
    raise exception 'Votre droit de contribution aux clubs est suspendu';
  end if;
  insert into public.club_quotas values(p_auteur,v_jour,0) on conflict do nothing;
  select nombre into v_nombre from public.club_quotas where user_id=p_auteur and jour=v_jour for update;
  if v_nombre >= 10 then raise exception 'Limite de 10 contributions par jour atteinte'; end if;
  if p_id is not null then
    select * into v_club from public.clubs where id=p_id for update;
    if not found or v_club.archived then raise exception 'Club introuvable'; end if;
    if v_club.edition_suspendue then raise exception 'Les modifications de cette fiche sont suspendues'; end if;
    if v_club.revision <> p_revision then raise exception 'La fiche a été modifiée. Rechargez-la avant de réessayer'; end if;
    v_avant := to_jsonb(v_club);
  end if;
  if p_fiche->'adresse' is null or jsonb_typeof(p_fiche->'adresse') <> 'object' then
    raise exception 'Sélectionnez une adresse';
  end if;
  if p_id is null then
    insert into public.clubs(nom,nom_normalise,code_postal,commune,code_commune,latitude,longitude,adresse,informations,updated_by,revision)
    values(p_fiche->>'nom',p_fiche->>'nom_normalise',p_fiche->>'code_postal',p_fiche->>'commune',p_fiche->>'code_commune',
      (p_fiche->>'latitude')::double precision,(p_fiche->>'longitude')::double precision,p_fiche->'adresse',p_fiche->'informations',p_auteur,1)
    returning id,to_jsonb(clubs.*) into v_id,v_apres;
  else
    update public.clubs set nom=p_fiche->>'nom',nom_normalise=p_fiche->>'nom_normalise',
      code_postal=p_fiche->>'code_postal',commune=p_fiche->>'commune',code_commune=p_fiche->>'code_commune',
      latitude=(p_fiche->>'latitude')::double precision,longitude=(p_fiche->>'longitude')::double precision,
      adresse=p_fiche->'adresse',informations=p_fiche->'informations',updated_by=p_auteur,updated_at=now(),revision=revision+1
    where id=p_id returning id,to_jsonb(clubs.*) into v_id,v_apres;
  end if;
  insert into public.club_revisions(club_id,auteur_id,avant,apres) values(v_id,p_auteur,v_avant,v_apres);
  update public.club_quotas set nombre=nombre+1 where user_id=p_auteur and jour=v_jour;
  return v_id;
end $$;
revoke all on function public.enregistrer_fiche_club(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.enregistrer_fiche_club(uuid,uuid,integer,jsonb) to service_role;

create function public.signaler_fiche_club(p_auteur uuid,p_club uuid,p_motif text)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  perform 1 from public.users u
    where u.id=p_auteur and not u.is_deleted and not u.is_blocked and public.email_confirme(u.id) for update of u;
  if not found then raise exception 'Connectez-vous avec un compte confirmé'; end if;
  if (select count(*) from public.club_signalements where auteur_id=p_auteur and created_at > now()-interval '24 hours') >= 5 then
    raise exception 'Limite de 5 signalements sur 24 heures atteinte';
  end if;
  if not exists(select 1 from public.clubs where id=p_club and not archived) then raise exception 'Club introuvable'; end if;
  insert into public.club_signalements(club_id,auteur_id,motif) values(p_club,p_auteur,btrim(p_motif)) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.signaler_fiche_club(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.signaler_fiche_club(uuid,uuid,text) to service_role;

-- Administration hors navigateur, réservée aux opérateurs possédant le secret serveur.
create function public.moderer_fiche_club(p_id uuid,p_action text,p_motif text,p_revision uuid default null)
returns void language plpgsql set search_path = '' as $$
declare v_club public.clubs%rowtype; v_source jsonb; v_apres jsonb;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if char_length(btrim(p_motif)) not between 3 and 1000 then raise exception 'Motif requis'; end if;
  select * into v_club from public.clubs where id=p_id for update;
  if not found then raise exception 'Club introuvable'; end if;
  if p_action='restaurer' then
    select apres into v_source from public.club_revisions where id=p_revision and club_id=p_id and created_at>=now()-interval '12 months';
    if v_source is null then raise exception 'Révision introuvable ou expirée'; end if;
    update public.clubs set nom=v_source->>'nom',nom_normalise=v_source->>'nom_normalise',code_postal=v_source->>'code_postal',
      commune=v_source->>'commune',code_commune=v_source->>'code_commune',latitude=(v_source->>'latitude')::double precision,
      longitude=(v_source->>'longitude')::double precision,adresse=v_source->'adresse',informations=v_source->'informations'
      where id=p_id;
  elsif p_action in ('archiver','reactiver','suspendre','reprendre') then
    update public.clubs set archived=case when p_action='archiver' then true when p_action='reactiver' then false else archived end,
      edition_suspendue=case when p_action='suspendre' then true when p_action='reprendre' then false else edition_suspendue end where id=p_id;
  else raise exception 'Action inconnue'; end if;
  update public.clubs set revision=revision+1,updated_at=now(),updated_by=null where id=p_id returning to_jsonb(clubs.*) into v_apres;
  insert into public.club_revisions(club_id,avant,apres,motif) values(p_id,to_jsonb(v_club),v_apres,p_action||' : '||p_motif);
end $$;
revoke all on function public.moderer_fiche_club(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.moderer_fiche_club(uuid,text,text,uuid) to service_role;

-- L'anonymisation d'un compte retire aussi les identités associées au bureau,
-- y compris des anciennes révisions qui pourraient être restaurées.
create function public.retirer_membre_club_json(p_document jsonb,p_user uuid)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p_document is null then null else jsonb_set(p_document,'{informations,bureau}',
    coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(p_document#>'{informations,bureau}','[]'::jsonb)) m
      where m->>'userId' is distinct from p_user::text),'[]'::jsonb),true) end
$$;
revoke all on function public.retirer_membre_club_json(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.retirer_membre_club_json(jsonb,uuid) to service_role;
create function public.anonymiser_membre_clubs()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_deleted and not old.is_deleted then
    update public.clubs set informations=public.retirer_membre_club_json(jsonb_build_object('informations',informations),new.id)->'informations'
      where informations->'bureau' @> jsonb_build_array(jsonb_build_object('userId',new.id::text));
    update public.club_revisions set avant=public.retirer_membre_club_json(avant,new.id),apres=public.retirer_membre_club_json(apres,new.id)
      where avant#>'{informations,bureau}' @> jsonb_build_array(jsonb_build_object('userId',new.id::text))
         or apres#>'{informations,bureau}' @> jsonb_build_array(jsonb_build_object('userId',new.id::text));
  end if;
  return new;
end $$;
revoke all on function public.anonymiser_membre_clubs() from public,anon,authenticated;
grant execute on function public.anonymiser_membre_clubs() to service_role;
create trigger trg_anonymiser_membre_clubs after update of is_deleted on public.users
  for each row execute function public.anonymiser_membre_clubs();

-- Les parcours historiques (inscription/profil/tournoi) créent encore un club
-- sans adresse de rue. Ils partagent le quota et la traçabilité, sans casser
-- ces parcours. Une modification depuis l'annuaire exigera l'adresse IGN.
create function public.assurer_club_joueur(p_auteur uuid,p_fiche jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid; v_avant public.clubs%rowtype; v_apres jsonb;
  v_jour date := (now() at time zone 'Europe/Paris')::date; v_nombre integer;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  select * into v_avant from public.clubs where nom_normalise=p_fiche->>'nom_normalise'
    and code_postal=p_fiche->>'code_postal' and commune=p_fiche->>'commune';
  if found then
    if v_avant.archived then raise exception 'Ce club est archivé'; end if;
    return v_avant.id;
  end if;
  if not exists(select 1 from public.users u  where u.id=p_auteur
    and not u.is_deleted and not u.is_blocked and public.email_confirme(u.id)
    and nullif(btrim(u.prenom),'') is not null and nullif(btrim(u.nom),'') is not null) then
    raise exception 'Compte confirmé, prénom et nom requis';
  end if;
  if exists(select 1 from public.club_restrictions where user_id=p_auteur) then raise exception 'Votre droit de contribution aux clubs est suspendu'; end if;
  insert into public.club_quotas values(p_auteur,v_jour,0) on conflict do nothing;
  select nombre into v_nombre from public.club_quotas where user_id=p_auteur and jour=v_jour for update;
  if v_nombre>=10 then raise exception 'Limite de 10 contributions par jour atteinte'; end if;
  insert into public.clubs(nom,nom_normalise,code_postal,commune,code_commune,latitude,longitude,updated_by,revision)
    values(p_fiche->>'nom',p_fiche->>'nom_normalise',p_fiche->>'code_postal',p_fiche->>'commune',p_fiche->>'code_commune',
      (p_fiche->>'latitude')::double precision,(p_fiche->>'longitude')::double precision,p_auteur,1)
    on conflict(nom_normalise,code_postal,commune) do nothing returning id,to_jsonb(clubs.*) into v_id,v_apres;
  if v_id is null then
    select id into v_id from public.clubs where nom_normalise=p_fiche->>'nom_normalise'
      and code_postal=p_fiche->>'code_postal' and commune=p_fiche->>'commune' and not archived;
    if v_id is null then raise exception 'Ce club est archivé'; end if;
    return v_id;
  end if;
  insert into public.club_revisions(club_id,auteur_id,apres,motif) values(v_id,p_auteur,v_apres,'création depuis le lieu de jeu');
  update public.club_quotas set nombre=nombre+1 where user_id=p_auteur and jour=v_jour;
  return v_id;
end $$;
revoke all on function public.assurer_club_joueur(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.assurer_club_joueur(uuid,jsonb) to service_role;
