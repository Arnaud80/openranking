import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { acceptChallenge } from "@/lib/challenges";
import { contreProposer, mettreEnLitige, validerScore } from "@/lib/matches";
import { formatElo, heuresRestantes, initiales, nomAffiche } from "@/lib/format";

async function accepter(formData: FormData) {
  "use server";
  const challengeId = String(formData.get("challenge_id"));
  await acceptChallenge(challengeId);
  revalidatePath("/challenges");
}

async function refuser(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await supabase
    .from("challenges")
    .update({ statut: "refused" })
    .eq("id", String(formData.get("challenge_id")))
    .eq("opponent_id", user.id);
  revalidatePath("/challenges");
}

async function valider(formData: FormData) {
  "use server";
  await validerScore(String(formData.get("match_id")), String(formData.get("vainqueur_id")));
  revalidatePath("/challenges");
}

async function contreProposerAction(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const score = String(formData.get("score") ?? "").trim();
  if (!score) return;
  await contreProposer(String(formData.get("match_id")), user.id, score);
  revalidatePath("/challenges");
}

async function litige(formData: FormData) {
  "use server";
  await mettreEnLitige(String(formData.get("match_id")));
  revalidatePath("/challenges");
}

function eloDe(joueur: any): number | null {
  const profils = joueur?.sport_profiles;
  const profil = Array.isArray(profils)
    ? profils.find((p: any) => p.sport === "tennis") ?? profils[0]
    : profils;
  return profil ? Number(profil.elo_rating) : null;
}

export default async function ChallengesPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: recus } = await supabase
    .from("challenges")
    .select(
      "id, expires_at, distance_km, challenger:challenger_id(pseudo, prenom, nom, club, sport_profiles(elo_rating, sport))"
    )
    .eq("opponent_id", user.id)
    .eq("statut", "pending")
    .order("expires_at", { ascending: true });

  const { data: envoyes } = await supabase
    .from("challenges")
    .select(
      "id, statut, expires_at, opponent:opponent_id(pseudo, prenom, nom, sport_profiles(elo_rating, sport))"
    )
    .eq("challenger_id", user.id)
    .in("statut", ["pending", "accepted"])
    .order("created_at", { ascending: false });

  const { data: aValider } = await supabase
    .from("matches")
    .select(
      "id, score_propose, nb_rappels_envoyes, propose_par_id, joueur1_id, joueur2_id, proposant:propose_par_id(pseudo, prenom, nom)"
    )
    .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
    .in("statut", ["en_attente", "contre_proposition"])
    .not("score_propose", "is", null)
    .neq("propose_par_id", user.id);

  const envoyesEnAttente = (envoyes ?? []).filter((c: any) => c.statut === "pending").length;

  return (
    <div className="page page--narrow">
      <div className="page-head page-head--tight">
        <h1 className="page-title">Défis</h1>
        <div className="slots-label">
          Défis envoyés
          <span className="slots">
            {[0, 1, 2].map((i) => (
              <span key={i} className={i < envoyesEnAttente ? "used" : undefined} />
            ))}
          </span>
          {envoyesEnAttente}/3
          <Link href="/challenges/new" className="pill pill--accent pill--sm">
            + Lancer un défi
          </Link>
        </div>
      </div>
      <p className="page-intro">
        3 défis simultanés maximum — le premier accepté annule les autres. Sans réponse sous 72 h,
        le défi est refusé automatiquement.
      </p>

      <h2 className="list-heading">{(recus ?? []).length > 1 ? "Défis reçus" : "Défi reçu"}</h2>
      <div className="section-gap">
        {(recus ?? []).length === 0 && <p className="text-note">Aucun défi reçu pour le moment.</p>}
        {(recus ?? []).map((c: any) => {
          const nom = nomAffiche(c.challenger);
          const elo = eloDe(c.challenger);
          const sub = [
            elo !== null ? `ELO ${formatElo(elo)}` : null,
            c.challenger?.club ?? null,
            c.distance_km != null ? `${Math.round(c.distance_km)} km` : null,
          ].filter(Boolean);
          return (
            <div key={c.id} className="card challenge-received">
              <span className="avatar avatar--44">{initiales(nom)}</span>
              <div className="cr-body">
                <div className="cr-name">
                  {nom}
                  {sub.length > 0 && <span className="sub"> · {sub.join(" · ")}</span>}
                </div>
                <div className="countdown">⏱ Expire dans {heuresRestantes(c.expires_at)} h</div>
              </div>
              <div className="actions">
                <form action={accepter} className="form-inline">
                  <input type="hidden" name="challenge_id" value={c.id} />
                  <button className="pill pill--primary" type="submit">
                    Accepter
                  </button>
                </form>
                <form action={refuser} className="form-inline">
                  <input type="hidden" name="challenge_id" value={c.id} />
                  <button className="pill pill--outline" type="submit">
                    Refuser
                  </button>
                </form>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="list-heading">Défis envoyés</h2>
      <div className="sent-grid section-gap">
        {(envoyes ?? []).length === 0 && <p className="text-note">Aucun défi envoyé en cours.</p>}
        {(envoyes ?? []).map((c: any) => {
          const elo = eloDe(c.opponent);
          const accepte = c.statut === "accepted";
          const meta = [
            elo !== null ? `ELO ${formatElo(elo)}` : null,
            accepte ? "Match à planifier" : `Réponse attendue sous ${heuresRestantes(c.expires_at)} h`,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <div key={c.id} className="card sent-card">
              <div className="card-head-row">
                <div className="sent-name">{nomAffiche(c.opponent)}</div>
                <span className={`badge ${accepte ? "badge--accent" : "badge--gray"}`}>
                  {accepte ? "Accepté" : "En attente"}
                </span>
              </div>
              <div className="sent-meta">{meta}</div>
            </div>
          );
        })}
      </div>

      <h2 className="list-heading">Score à valider</h2>
      {(aValider ?? []).length === 0 && <p className="text-note">Aucun score en attente de validation.</p>}
      {(aValider ?? []).map((m: any) => (
        <div key={m.id} className="card card--primary score-card">
          <div className="score-row">
            <div>
              <div className="score-title">{nomAffiche(m.proposant)} a saisi un score</div>
              <div className="score-value">
                {m.score_propose} <span className="sub">en sa faveur</span>
              </div>
              <div className="score-note">
                {m.nb_rappels_envoyes > 0
                  ? `Rappel ${m.nb_rappels_envoyes}/3 envoyé — sans réaction après 3 rappels, le score sera validé automatiquement.`
                  : "Sans réaction après 3 rappels, le score sera validé automatiquement."}
              </div>
            </div>
            <div className="actions">
              <form action={valider} className="form-inline">
                <input type="hidden" name="match_id" value={m.id} />
                <input type="hidden" name="vainqueur_id" value={m.propose_par_id} />
                <button className="pill pill--accent" type="submit">
                  Valider
                </button>
              </form>
              <details className="counter">
                <summary className="pill pill--glass">Contre-proposer</summary>
                <form action={contreProposerAction}>
                  <input type="hidden" name="match_id" value={m.id} />
                  <input
                    className="score-input"
                    name="score"
                    placeholder="ex. 6-4 3-6 7-5"
                    required
                  />
                  <button className="pill pill--glass" type="submit">
                    Envoyer
                  </button>
                </form>
              </details>
              <form action={litige} className="form-inline">
                <input type="hidden" name="match_id" value={m.id} />
                <button className="btn-link-light" type="submit">
                  Mettre en litige
                </button>
              </form>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
