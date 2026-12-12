-- Issue 265 : une faute dans le nom du club n'élimine plus sa ville.
-- Le repli demande le nom complet de la commune, entre limites de mots,
-- pour ne pas assimiler « Eu » à « bleu », ni « Saint » à toutes les villes Saint-*.
create or replace function public.rechercher_clubs_lieu(p_texte text)
returns table(id uuid,nom text,commune text,code_postal text,code_commune text,rue text)
language sql stable set search_path = '' as $$
  with q as(select public.cle_recherche_club(p_texte) as texte),
  candidats as(select c.*,public.cle_recherche_club(c.nom) as cle_nom,
    public.cle_recherche_club(c.commune) as cle_commune from public.clubs c where not c.archived),
  pertinence as(select c.*,q.texte,
    not exists(select 1 from regexp_split_to_table(q.texte,' +') as mots(mot)
      where position(mots.mot in c.cle_nom || ' ' || c.cle_commune || ' ' || public.texte_sans_accent(c.nom || ' ' || c.commune))=0) as tous_les_mots,
    position(' ' || c.cle_commune || ' ' in ' ' || q.texte || ' ')>0 as ville_reconnue
    from candidats c cross join q
    where char_length(btrim(p_texte)) between 2 and 60 and char_length(q.texte)>=2)
  select c.id,c.nom,c.commune,c.code_postal,c.code_commune,c.adresse->>'rue' from pertinence c
  where c.tous_les_mots or c.ville_reconnue
  order by case when not c.tous_les_mots then 5
    when c.cle_nom=c.texte then 0
    when starts_with(c.cle_nom,c.texte) then 1
    when c.cle_commune=c.texte then 2
    when starts_with(c.cle_commune,c.texte) then 3 else 4 end,
    c.nom_normalise,c.commune,c.id limit 6;
$$;
revoke all on function public.rechercher_clubs_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_clubs_lieu(text) to service_role;
