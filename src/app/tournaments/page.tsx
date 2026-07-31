import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { formatDate, formatPeriode, initiales, nomAffiche, resultatBadge } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { scoreDuPointDeVue } from "@/lib/score";

async function rejoindre(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("tournament_participants").upsert({
    tournament_id: String(formData.get("tournament_id")),
    user_id: user.id,
  });
  revalidatePath("/tournaments");
}

export default async function TournamentsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Un tournoi privé n'est visible que pour son organisateur ou un
  // participant (inscrit ou invité) — même règle que l'écran d'accueil
  // (src/app/page.tsx).
  let tournoisQuery = supabase
    .from("tournaments")
    .select("*, tournament_participants(user_id, statut)")
    .eq("sport", "tennis")
    .order("created_at", { ascending: false });

  if (user) {
    const { data: mesParticipations } = await supabase
      .from("tournament_participants")
      .select("tournament_id")
      .eq("user_id", user.id)
      .neq("statut", "retire");
    const mesTournoiIds = (mesParticipations ?? []).map((p) => p.tournament_id);
    tournoisQuery = tournoisQuery.or(
      `type.eq.ouvert,organisateur_id.eq.${user.id}${
        mesTournoiIds.length ? `,id.in.(${mesTournoiIds.join(",")})` : ""
      }`
    );
  } else {
    tournoisQuery = tournoisQuery.eq("type", "ouvert");
  }

  const { data: tournois } = await tournoisQuery;

  let mesMatchs: any[] = [];
  if (user) {
    const { data } = await supabase
      .from("matches")
      .select("id, tournament_id, statut, score_propose, vainqueur_id, abandon_par_id, joueur1_id, joueur2_id")
      .not("tournament_id", "is", null)
      .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`);
    mesMatchs = data ?? [];
  }

  // Lecture publique du pseudo/nom (organisateurs, participants, adversaires)
  // via get_public_profiles : une jointure imbriquée classique sur
  // public.users renvoie null pour quiconque n'est pas soi-même (RLS
  // self-only), cf. supabase/schema.sql.
  const profileIds = [
    ...(tournois ?? []).flatMap((t: any) => [
      t.organisateur_id,
      ...(t.tournament_participants ?? []).map((p: any) => p.user_id),
    ]),
    ...mesMatchs.flatMap((m) => [m.joueur1_id, m.joueur2_id]),
  ];
  const profils = await getPublicProfiles(profileIds);

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Tournois</h1>
        <Link href="/tournaments/new" className="pill pill--accent">
          + Créer un tournoi
        </Link>
      </div>

      <div className="tournament-grid">
        {(tournois ?? []).length === 0 && (
          <p className="text-note">Aucun tournoi pour le moment — créez le premier !</p>
        )}
        {(tournois ?? []).map((t: any) => {
          const participants = (t.tournament_participants ?? []).filter(
            (p: any) => p.statut !== "retire"
          );
          const inscrit = user != null && participants.some((p: any) => p.user_id === user.id);
          const ouvert = t.type === "ouvert";
          const meta = [
            t.format === "poule" ? "Poule" : "Élimination directe",
            ouvert ? "Ouvert" : "Privé",
            formatPeriode(t.date_debut, t.date_fin),
            `organisé par ${nomAffiche(profils.get(t.organisateur_id))}`,
            `créé le ${formatDate(t.created_at)}`,
          ]
            .filter(Boolean)
            .join(" · ");
          const visibles = participants.slice(0, 3);
          const reste = participants.length - visibles.length;
          const matchsPoule = mesMatchs.filter((m) => m.tournament_id === t.id);

          return (
            <div key={t.id} className="card tournament-card">
              <div className="card-head-row">
                <div className="tournament-name">
                  <Link href={`/tournaments/${t.id}`}>{t.nom}</Link>
                </div>
                <span className={`badge ${inscrit ? "badge--accent" : "badge--gray"}`}>
                  {inscrit ? "Inscrit" : ouvert ? "Ouvert" : "Privé"}
                </span>
              </div>
              <div className="sent-meta">{meta}</div>

              <div className="enroll-row">
                <div className="stack">
                  {visibles.map((p: any) => (
                    <span key={p.user_id} className="avatar">
                      {initiales(nomAffiche(profils.get(p.user_id)))}
                    </span>
                  ))}
                  {reste > 0 && <span className="avatar avatar--more">+{reste}</span>}
                </div>
                <span className="enroll-count">
                  {t.max_participants
                    ? `${participants.length}/${t.max_participants} inscrits`
                    : `${participants.length} inscrit${participants.length > 1 ? "s" : ""}`}
                </span>
              </div>

              {inscrit && matchsPoule.length > 0 && (
                <div className="pool">
                  <div className="pool-title">Mes matchs</div>
                  <div className="pool-rows">
                    {matchsPoule.map((m: any) => {
                      const adversaireId = m.joueur1_id === user!.id ? m.joueur2_id : m.joueur1_id;
                      const adversaire = profils.get(adversaireId);
                      const joue = m.statut === "valide" || m.statut === "valide_auto";
                      const victoire = m.vainqueur_id === user!.id;
                      // Toujours affiché du point de vue du vainqueur (cf.
                      // CLAUDE.md, convention 2026-07-30) ; le badge V/D(+a)
                      // porte le résultat individuel.
                      const scoreAffiche = joue
                        ? scoreDuPointDeVue(m.score_propose, m.joueur1_id === m.vainqueur_id)
                        : null;
                      return (
                        <div key={m.id} className={`pool-row${joue ? "" : " pool-row--tbd"}`}>
                          <span>vs {nomAffiche(adversaire)}</span>
                          <span className="when">
                            {joue ? `${scoreAffiche} (${resultatBadge(victoire, Boolean(m.abandon_par_id))})` : "à planifier"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {!inscrit &&
                ouvert &&
                t.inscriptions_ouvertes &&
                (user ? (
                  <form action={rejoindre} className="mt-auto" style={{ paddingTop: 16 }}>
                    <input type="hidden" name="tournament_id" value={t.id} />
                    <button className="cta cta--primary" type="submit">
                      Rejoindre le tournoi
                    </button>
                  </form>
                ) : (
                  <Link href="/login" className="cta cta--primary mt-auto">
                    Se connecter pour rejoindre
                  </Link>
                ))}
            </div>
          );
        })}
      </div>

      <div className="create-hint">
        Créez un tournoi en 2 minutes : nom, privé ou ouvert, dates, nombre max d&apos;inscrits —
        invitation par lien partageable.
      </div>
    </div>
  );
}
