-- Openranking — Migration incrémentale : champs de contact facultatifs +
-- support de la suppression de compte (anonymisation, pas de hard-delete).
--
-- nom/prenom/email/telephone existent déjà sur public.users mais n'avaient
-- aucune UI d'édition sur /profile — rien à ALTER pour eux, uniquement de
-- l'UI + Server Actions.
--
-- whatsapp/facebook/contact_prefere sont nouveaux : moyens de contact
-- facultatifs pour que des partenaires de jeu joignent un joueur, avec un
-- unique moyen préféré parmi les quatre (email/telephone/whatsapp/facebook)
-- — pas de préférence par champ façon `visibilite` jsonb (scaffold existant,
-- jamais utilisé côté code, laissé tel quel).
--
-- is_deleted/deleted_at supportent deleteAccount() (src/lib/account.ts) :
-- joueur1_id/joueur2_id (matches), challenger_id/opponent_id (challenges),
-- organisateur_id (tournaments) référencent tous public.users(id) ON DELETE
-- CASCADE — un vrai hard-delete de la ligne (ou de auth.users via
-- auth.admin.deleteUser) effacerait l'historique des AUTRES joueurs. On
-- anonymise la ligne en place et on bannit le compte auth à la place.

begin;

alter table public.users
  add column whatsapp text,
  add column facebook text,
  add column contact_prefere text
    check (contact_prefere is null or contact_prefere in ('email', 'telephone', 'whatsapp', 'facebook')),
  add column is_deleted boolean not null default false,
  add column deleted_at timestamptz;

commit;
