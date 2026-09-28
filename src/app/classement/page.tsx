import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getClassement, getProximite } from "@/lib/classement";
import { RankingTable } from "@/components/ranking-table";
import { absoluteUrl, canonique } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { RAYONS_KM, RAYON_KM_DEFAUT, rayonKm } from "@/lib/geo";

export const metadata = {
  ...canonique("/classement"),
  title: "Classement ELO tennis",
  description:
    "Le classement ELO public des joueurs de tennis amateur Openranking : ELO, K-factor, nombre de matchs et progression, mis à jour après chaque match validé.",
};

export default async function ClassementPage({ searchParams }: { searchParams: { rayon?: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const rayon = rayonKm(searchParams.rayon);
  const autour = rayon != null;
  const { lignes, hasHistory } = autour ? { lignes: [], hasHistory: false } : await getClassement(50);
  const proximite = autour && user ? await getProximite(rayon) : null;

  return (
    <div className="page page--wide">
      <div className="page-head">
        <h1 className="page-title">Classement</h1>
        <div className="page-head-meta">
          Saison {new Date().getFullYear()} · Tennis
          {autour ? ` · ${rayon} km` : " · Top 50"}
        </div>
      </div>
      {!autour && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: "Classement ELO tennis Openranking",
            numberOfItems: lignes.length,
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

      <div className="pill-toggle" style={{ marginBottom: 16 }}>
        <Link href="/classement" className={`pill pill--sm ${autour ? "pill--outline" : "pill--primary"}`}>
          Classement ELO
        </Link>
        {user ? (
          RAYONS_KM.map((r) => (
            <Link
              key={r}
              href={`/classement?rayon=${r}`}
              className={`pill pill--sm ${rayon === r ? "pill--primary" : "pill--outline"}`}
            >
              {r} km
            </Link>
          ))
        ) : (
          <Link
            href={`/login?next=${encodeURIComponent(`/classement?rayon=${RAYON_KM_DEFAUT}`)}`}
            className="pill pill--sm pill--outline"
          >
            Autour de moi
          </Link>
        )}
      </div>

      <section className="card ranking-card">
        <div className="ranking-head">
          <h2 className="section-title">{autour ? `Joueurs dans un rayon de ${rayon} km` : "Classement public"}</h2>
        </div>
        {autour && !user && (
          <p className="text-note">
            <Link href={`/login?next=${encodeURIComponent(`/classement?rayon=${rayon}`)}`}>Connectez-vous</Link> pour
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
        {autour && user && proximite?.ok && proximite.lignes.length > 0 && (
          <RankingTable lignes={proximite.lignes} meUserId={user.id} hasHistory={false} />
        )}
        {!autour && <RankingTable lignes={lignes} meUserId={user?.id} hasHistory={hasHistory} />}
      </section>
    </div>
  );
}
