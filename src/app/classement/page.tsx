import { createClient } from "@/lib/supabase/server";
import { getClassement } from "@/lib/classement";
import { RankingTable } from "@/components/ranking-table";
import { canonique } from "@/lib/seo";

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
      <section className="card ranking-card">
        <div className="ranking-head">
          <h2 className="section-title">Classement public</h2>
        </div>
        <RankingTable lignes={lignes} meUserId={user?.id} hasHistory={hasHistory} />
      </section>
    </div>
  );
}
