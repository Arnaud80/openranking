import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { utilisateurCourant } from "@/lib/supabase/server";
import { fenetreClassement, getProximite, lireRangClassement } from "@/lib/classement";
import { hrefClassement, lirePage, nbPages, offsetCentre, TAILLE_PAGE_CLASSEMENT, tranche } from "@/lib/classement-page";
import { RankingTable } from "@/components/ranking-table";
import { PaginationClassement } from "@/components/pagination-classement";
import { absoluteUrl, canonique } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { rayonKm } from "@/lib/geo";
import { FiltresRayon } from "@/components/filtres-rayon";

const DESCRIPTION =
  "Le classement ELO public des joueurs de tennis amateur Openranking : ELO, K-factor, nombre de matchs et progression, mis à jour après chaque match validé.";

export async function generateMetadata(props: {
  searchParams: Promise<{ rayon?: string; page?: string }>;
}): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const rayon = rayonKm(searchParams.rayon);
  const page = lirePage(searchParams.page) ?? 1;
  const chemin = rayon || page <= 1 ? "/classement" : `/classement?page=${page}`;
  return {
    ...canonique(chemin),
    title: "Classement ELO tennis",
    description: DESCRIPTION,
  };
}

export default async function ClassementPage(props: {
  searchParams: Promise<{ rayon?: string; page?: string }>;
}) {
  const searchParams = await props.searchParams;
  const user = await utilisateurCourant();

  const rayon = rayonKm(searchParams.rayon);
  const autour = rayon != null;
  const page = lirePage(searchParams.page);
  const pageRayon = page ?? 1;
  const rang = user && !autour ? await lireRangClassement(user.id) : null;
  const classement = autour
    ? null
    : await fenetreClassement({ rang, page, taille: TAILLE_PAGE_CLASSEMENT });
  if (classement && page != null && page > nbPages(classement.total, TAILLE_PAGE_CLASSEMENT)) {
    redirect(
      hrefClassement("/classement", nbPages(classement.total, TAILLE_PAGE_CLASSEMENT), null, {
        pageUneExplicite: rang != null,
      })
    );
  }
  const lignes = classement?.lignes ?? [];
  const hasHistory = classement?.hasHistory ?? false;
  const total = classement?.total ?? 0;
  const offsetCentreJoueur = rang != null && classement ? offsetCentre(rang, TAILLE_PAGE_CLASSEMENT, total) : null;
  const proximite = autour && user ? await getProximite(rayon) : null;
  const lignesProximite = proximite?.ok ? proximite.lignes : [];
  if (autour && proximite?.ok && pageRayon > nbPages(lignesProximite.length, TAILLE_PAGE_CLASSEMENT)) {
    redirect(hrefClassement("/classement", nbPages(lignesProximite.length, TAILLE_PAGE_CLASSEMENT), rayon));
  }
  const lignesRayon = tranche(lignesProximite, pageRayon, TAILLE_PAGE_CLASSEMENT);

  return (
    <div className="page page--wide">
      <div className="page-head">
        <h1 className="page-title">Classement</h1>
        <div className="page-head-meta">
          Saison {new Date().getFullYear()} · Tennis
          {autour ? ` · ${rayon} km` : total > 0 ? ` · ${total} joueur${total > 1 ? "s" : ""}` : ""}
        </div>
      </div>
      {!autour && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: "Classement ELO tennis Openranking",
            numberOfItems: total,
            itemListOrder: "https://schema.org/ItemListOrderDescending",
            itemListElement: lignes.map((l) => ({
              "@type": "ListItem",
              position: l.rang,
              url: absoluteUrl(`/players/${l.userId}`),
              name: l.nom,
            })),
          }}
        />
      )}
      <p className="page-intro">
        Le classement ELO d&apos;Openranking est recalculé après chaque match validé par les deux
        joueurs. Chaque victoire rapporte d&apos;autant plus de points que l&apos;adversaire était
        mieux classé ; le K-factor, affiché ici pour chaque joueur, vaut 32 tant qu&apos;on a joué
        moins de 20 matchs puis 16 ensuite, pour stabiliser les classements confirmés. Tous les
        joueurs figurent dans le même classement, sans catégories séparées. La distance, quand elle
        est affichée, est approximative, à vol d&apos;oiseau.{" "}
        <Link href="/aide#classement-elo">Comment le classement est calculé →</Link>
      </p>

      <FiltresRayon base="/classement" rayon={rayon} connecte={!!user} className="filtres-rayon" />

      <section className="card ranking-card">
        <div className="ranking-head">
          <h2 className="section-title">{autour ? `Joueurs dans un rayon de ${rayon} km` : "Classement public"}</h2>
        </div>
        {autour && !user && (
          <p className="text-note">
            <Link href={`/signup?next=${encodeURIComponent(`/classement?rayon=${rayon}`)}`}>Créez un compte</Link> pour
            voir les joueurs autour de vous.
          </p>
        )}
        {autour && user && proximite && !proximite.ok && proximite.ancreManquante && (
          <p className="text-note">
            Indiquez votre club ou votre code postal dans{" "}
            <Link href="/profile">votre profil</Link> pour voir les joueurs autour de vous.
          </p>
        )}
        {autour && user && proximite && !proximite.ok && !proximite.ancreManquante && (
          <p className="text-note">Impossible de charger les joueurs autour de vous pour le moment.</p>
        )}
        {autour && user && proximite?.ok && proximite.lignes.length === 0 && (
          <p className="text-note">
            Aucun joueur avec un lieu de jeu dans ce rayon. Élargissez la distance, ou attendez que d&apos;autres
            joueurs renseignent le leur.
          </p>
        )}
        {autour && user && proximite?.ok && lignesRayon.length > 0 && (
          <RankingTable lignes={lignesRayon} meUserId={user.id} hasHistory={proximite.hasHistory} />
        )}
        {autour && user && proximite?.ok && (
          <PaginationClassement
            offset={(pageRayon - 1) * TAILLE_PAGE_CLASSEMENT}
            total={lignesProximite.length}
            taille={TAILLE_PAGE_CLASSEMENT}
            base="/classement"
            rayon={rayon}
          />
        )}
        {!autour && <RankingTable lignes={lignes} meUserId={user?.id} hasHistory={hasHistory} />}
        {!autour && classement && (
          <PaginationClassement
            offset={classement.offset}
            total={total}
            taille={TAILLE_PAGE_CLASSEMENT}
            base="/classement"
            rayon={null}
            pageUneExplicite={rang != null}
            retourPosition={offsetCentreJoueur != null && classement.offset !== offsetCentreJoueur ? "/classement" : null}
          />
        )}
      </section>
    </div>
  );
}
