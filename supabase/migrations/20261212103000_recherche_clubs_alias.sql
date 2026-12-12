-- Issue 265 : équivalence de recherche TC / T.C. / Tennis Club.
-- La graphie publique et la clé d'identité des clubs ne sont pas modifiées.
create or replace function public.cle_recherche_club(p_texte text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(
    btrim(regexp_replace(public.texte_sans_accent(p_texte),'[^[:alnum:]]+',' ','g')),
    '\mtennis +club\M|\mt +c\M','tc','g');
$$;
revoke all on function public.cle_recherche_club(text) from public,anon,authenticated;
grant execute on function public.cle_recherche_club(text) to service_role;

create or replace function public.rechercher_clubs_lieu(p_texte text)
returns table(id uuid,nom text,commune text,code_postal text,code_commune text,rue text)
language sql stable set search_path = '' as $$
  with q as(select public.cle_recherche_club(p_texte) as texte),
  candidats as(select c.*,public.cle_recherche_club(c.nom) as cle_nom,
    public.cle_recherche_club(c.commune) as cle_commune from public.clubs c where not c.archived)
  select c.id,c.nom,c.commune,c.code_postal,c.code_commune,c.adresse->>'rue' from candidats c cross join q
  where char_length(btrim(p_texte)) between 2 and 60 and char_length(q.texte)>=2
    and not exists(select 1 from regexp_split_to_table(q.texte,' +') as mots(mot)
      where position(mots.mot in c.cle_nom || ' ' || c.cle_commune || ' ' || public.texte_sans_accent(c.nom || ' ' || c.commune))=0)
  order by case when c.cle_nom=q.texte then 0
    when starts_with(c.cle_nom,q.texte) then 1
    when c.cle_commune=q.texte then 2
    when starts_with(c.cle_commune,q.texte) then 3 else 4 end,
    c.nom_normalise,c.commune,c.id limit 6;
$$;
revoke all on function public.rechercher_clubs_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_clubs_lieu(text) to service_role;
