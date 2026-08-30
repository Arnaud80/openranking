import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getClassement } from "@/lib/classement";
import { RankingTable } from "@/components/ranking-table";
import { absoluteUrl, canonique } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";

export const metadata = {
  ...canonique("/classement"),
  title: "Classement ELO tennis",
  description:
    "Le classement ELO public des joueurs de tennis amateur Openranking : ELO, K-factor, nombre de matchs et progression, mis à jour après chaque match validé.",
};

export default async function ClassementPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { lignes, hasHistory } = await getClassement(50);

  return (
    <div className="page page--wide">
      <div className="page-head">
        <h1 className="page-title">Classement</h1>
        <div className="page-head-meta">Saison {new Date().getFullYear()} · Tennis · Top 50</div>
      </div>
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
      <p className="page-intro">
        Le classement ELO d&apos;Openranking est recalculé après chaque match validé par les deux
        joueurs. Chaque victoire rapporte d&apos;autant plus de points que l&apos;adversaire était
        mieux classé ; le K-factor, affiché ici pour chaque joueur, vaut 32 tant qu&apos;on a joué
        moins de 20 matchs puis 16 ensuite, pour stabiliser les classements confirmés. Tous les
        joueurs figurent dans le même classement, sans catégories séparées.{" "}
        <Link href="/aide#classement-elo">Comment le classement est calculé →</Link>
      </p>

      <section className="card ranking-card">
        <div className="ranking-head">
          <h2 className="section-title">Classement public</h2>
        </div>
        <RankingTable lignes={lignes} meUserId={user?.id} hasHistory={hasHistory} />
      </section>
    </div>
  );
}
