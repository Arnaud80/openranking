begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
-- Complément local uniquement : profils de démonstration complets, sans données réelles.
update public.users
set sexe = case when right(id::text, 1) in ('1', '3', '5', '7', '9') then 'F' else 'M' end,
    club = null, club_id = null, ancre_geo = 'domicile',
    code_postal = '75004', commune = 'Paris', latitude = 48.8566, longitude = 2.3522
where id::text like 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa%';

commit;
