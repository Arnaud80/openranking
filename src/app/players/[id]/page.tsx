import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getPlayerProfile, getPlayerRecentMatches } from "@/lib/player-profile";
import { getPublicProfiles } from "@/lib/public-profiles";
import { createChallenge, getChallengeSlotsInfo } from "@/lib/challenges";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";
import { formatDate, formatElo, lienContact, nomAffiche, resultatBadge } from "@/lib/format";
import { CopyButton } from "@/components/copy-button";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { Avatar } from "@/components/avatar";
import { absoluteUrl, canonique } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function defier(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const opponentId = String(formData.get("opponent_id"));
  // Revalidé ici avant d'interpoler la valeur dans l'URL de redirection —
  // createChallenge la revérifie aussi, mais un id non-UUID ne doit jamais
  // finir tel quel dans un chemin.
  if (!UUID_RE.test(opponentId)) return;
  const message = String(formData.get("message") ?? "");
  try {
    await createChallenge({ challengerId: user.id, opponentId, sport: "tennis", message });
  } catch (error) {
    // Erreur métier attendue (limite atteinte, défi déjà en cours…) :
    // réaffichée sur le profil plutôt que de laisser planter le rendu —
    // même pattern que envoyerDefi sur /challenges/new.
    const libelle = error instanceof Error ? error.message : "Impossible d'envoyer le défi.";
    redirect(`/players/${opponentId}?erreur=${encodeURIComponent(libelle)}`);
  }
  redirect("/challenges");
}

const LIBELLES: Record<"email" | "telephone" | "whatsapp" | "facebook", { icone: string; libelle: string }> = {
  email: { icone: "✉️", libelle: "Email" },
  telephone: { icone: "📞", libelle: "Téléphone" },
  whatsapp: { icone: "💬", libelle: "WhatsApp" },
  facebook: { icone: "👤", libelle: "Facebook" },
};

export async function generateMetadata({ params }: { params: { id: string } }) {
  const data = UUID_RE.test(params.id) ? await getPlayerProfile(params.id) : null;
  if (!data) return { title: "Joueur introuvable", robots: { index: false, follow: false } };

  const nom = nomAffiche(data.profile);
  // Un compte supprimé est anonymisé en "Joueur supprimé" : rien à indexer.
  if (data.profile.is_deleted) return { title: nom, robots: { index: false, follow: false } };

  const details = [
    data.stats ? `ELO ${data.stats.elo}` : null,
    data.stats ? `${data.stats.nbMatchsJoues} match${data.stats.nbMatchsJoues > 1 ? "s" : ""} joué${data.stats.nbMatchsJoues > 1 ? "s" : ""}` : null,
    data.stats ? `${data.stats.victoires} victoire${data.stats.victoires > 1 ? "s" : ""} / ${data.stats.defaites} défaite${data.stats.defaites > 1 ? "s" : ""}` : null,
    data.profile.club,
  ].filter(Boolean);

  const description = details.length
    ? `${nom} — ${details.join(", ")}. Classement ELO tennis et derniers matchs sur Openranking.`
    : `${nom} — profil et classement ELO tennis sur Openranking.`;

  return {
    ...canonique(`/players/${params.id}`),
    title: nom,
    description,
    openGraph: { title: nom, description, type: "profile" },
  };
}

export default async function PlayerProfilePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { erreur?: string };
}) {
  const data = UUID_RE.test(params.id) ? await getPlayerProfile(params.id) : null;

  if (!data) {
    return (
      <div className="page page--narrow">
        <div className="card">
          <div className="list-heading">Joueur introuvable</div>
          <p className="text-note">Ce profil n&apos;existe pas ou plus.</p>
          <Link href="/classement" className="pill pill--outline pill--sm" style={{ marginTop: 12, display: "inline-flex" }}>
            ← Classement
          </Link>
        </div>
      </div>
    );
  }

  const { profile, stats, viewerAuthenticated } = data;
  const nom = nomAffiche(profile);

  if (profile.is_deleted) {
    return (
      <div className="page page--narrow">
        <div className="page-head">
          <div className="player-profile-head">
            <Avatar url={profile.avatar_url} nom={nom} size={44} />
            <h1 className="player-profile-name">{nom}</h1>
          </div>
          <Link href="/classement" className="pill pill--outline pill--sm">
            ← Classement
          </Link>
        </div>
      </div>
    );
  }

  // « Défier ce joueur » : mêmes vérifications proactives que /challenges/new
  // (plafond de défis en attente, défi/match déjà en cours avec ce joueur,
  // compatibilité de mixité) pour expliquer pourquoi le défi est indisponible
  // plutôt que de laisser l'utilisateur tomber sur l'erreur après coup —
  // createChallenge revérifie tout côté serveur au moment de l'envoi.
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let defiPossible = false;
  let defiIndisponible: string | null = null;
  if (user && user.id !== params.id) {
    const [slots, { count: defiEnCours }, { count: matchActif }, profilsCompat] = await Promise.all([
      getChallengeSlotsInfo(user.id),
      supabase
        .from("challenges")
        .select("id", { count: "exact", head: true })
        .eq("statut", "pending")
        .or(
          `and(challenger_id.eq.${user.id},opponent_id.eq.${params.id}),and(challenger_id.eq.${params.id},opponent_id.eq.${user.id})`
        ),
      supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .not("challenge_id", "is", null)
        .in("statut", ["en_attente", "contre_proposition", "litige"])
        .or(
          `and(joueur1_id.eq.${user.id},joueur2_id.eq.${params.id}),and(joueur1_id.eq.${params.id},joueur2_id.eq.${user.id})`
        ),
      getPublicProfiles([user.id]),
    ]);
    const moi = profilsCompat.get(user.id);
    const erreurCompat = verifierCompatibiliteDefi(
      { sexe: moi?.sexe ?? null, preferenceMixite: moi?.preference_mixite ?? "peu_importe" },
      { sexe: profile.sexe ?? null, preferenceMixite: profile.preference_mixite ?? "peu_importe" }
    );
    if ((defiEnCours ?? 0) > 0 || (matchActif ?? 0) > 0) {
      defiIndisponible = "Vous avez déjà un défi ou un match en cours avec ce joueur.";
    } else if (slots.count >= slots.max) {
      defiIndisponible = `Vous avez déjà ${slots.max} défis en attente de réponse. Attendez une réponse (ou annulez-en un depuis la page Défis) avant d'en envoyer un nouveau.`;
    } else if (erreurCompat) {
      defiIndisponible = erreurCompat;
    } else {
      defiPossible = true;
    }
  }

  const contactRows = (["email", "telephone", "whatsapp", "facebook"] as const)
    .filter((type) => profile[type])
    .map((type) => ({ type, valeur: profile[type] as string, ...LIBELLES[type] }));

  const derniersMatchs = stats ? await getPlayerRecentMatches(params.id, 10) : [];
  const adversaires = await getPublicProfiles(derniersMatchs.map((m) => m.adversaireId));

  return (
    <div className="page page--narrow">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ProfilePage",
          url: absoluteUrl(`/players/${params.id}`),
          mainEntity: {
            "@type": "Person",
            name: nom,
            ...(profile.avatar_url ? { image: profile.avatar_url } : {}),
            ...(profile.club ? { memberOf: { "@type": "SportsOrganization", name: profile.club } } : {}),
            ...(stats ? { description: `Joueur de tennis amateur — ELO ${stats.elo}, ${stats.nbMatchsJoues} matchs joués.` } : {}),
          },
        }}
      />
      <div className="page-head">
        <div className="player-profile-head">
          <Avatar url={profile.avatar_url} nom={nom} size={44} />
          <div>
            {/* Le genre et le club sortent du <h1> : ils ne font pas partie du
                titre de la page tel qu'un moteur doit le lire. */}
            <h1 className="player-profile-name">{nom}</h1>
            {(profile.sexe || profile.club) && (
              <div className="player-profile-club">
                {[profile.sexe ? (profile.sexe === "F" ? "Féminin" : "Masculin") : null, profile.club]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
          </div>
        </div>
        <Link href="/classement" className="pill pill--outline pill--sm">
          ← Classement
        </Link>
      </div>

      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}

      {/* Le défi vit dans sa propre carte plutôt qu'en bouton d'en-tête : le
          message personnel facultatif a besoin de place, et les trois états
          (possible / indisponible / visiteur non connecté) se lisent au même
          endroit. */}
      {(defiPossible || defiIndisponible || !user) && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h2 className="list-heading">Défier ce joueur</h2>
          {defiPossible && (
            <form action={defier} className="stack-col" style={{ marginTop: 12 }}>
              <input type="hidden" name="opponent_id" value={params.id} />
              <label className="field">
                <span>Message personnel (optionnel)</span>
                <textarea
                  name="message"
                  rows={2}
                  maxLength={MESSAGE_DEFI_MAX}
                  placeholder="Dispo samedi matin au club ?"
                />
                <span className="text-note" style={{ fontWeight: 500 }}>
                  Joint à l&apos;email de notification et affiché avec le défi.
                </span>
              </label>
              <button className="pill pill--primary pill--sm" type="submit" style={{ alignSelf: "flex-start" }}>
                ⚔️ Défier {nom}
              </button>
            </form>
          )}
          {!user && (
            <p className="text-note" style={{ marginTop: 8 }}>
              <Link href={`/login?next=${encodeURIComponent(`/players/${params.id}`)}`}>Connectez-vous</Link> pour
              défier {nom}.
            </p>
          )}
          {defiIndisponible && (
            <p className="text-note" style={{ marginTop: 8 }}>
              {defiIndisponible}
            </p>
          )}
        </div>
      )}

      <div className="card">
        <h2 className="list-heading">ELO tennis</h2>
        {stats ? (
          <div className="player-profile-stats">
            <div className="stat-tile">
              <div
                className="stat-value"
                title={profile.classement_federal ? `Classement fédéral : ${profile.classement_federal}` : undefined}
              >
                {formatElo(stats.elo)}
              </div>
              <div className="eyebrow stat-label">ELO</div>
            </div>
            <div className="stat-tile">
              <div className="stat-value">{stats.nbMatchsJoues}</div>
              <div className="eyebrow stat-label">Matchs joués</div>
            </div>
            <div className="stat-tile">
              <div className="stat-value">
                {stats.victoires}/{stats.defaites}
              </div>
              <div className="eyebrow stat-label">Victoires/défaites</div>
            </div>
            <div className="stat-tile">
              <div className="stat-value">{stats.k}</div>
              <div className="eyebrow stat-label">K-factor</div>
            </div>
          </div>
        ) : (
          <p className="text-note">Ce joueur n&apos;a pas encore d&apos;ELO (profil pas encore complété).</p>
        )}
      </div>

      <div className="card" style={{ marginTop: 20 }}>
        <h2 className="list-heading">Contact</h2>
        {contactRows.length > 0 ? (
          <div className="player-profile-contacts">
            {contactRows.map((row) => {
              const lien = lienContact(row.type, row.valeur);
              return (
                <div key={row.type} className="player-profile-contact-row">
                  <span>
                    {row.icone} {row.libelle}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {lien ? (
                      <a href={lien} target={row.type === "facebook" ? "_blank" : undefined} rel="noreferrer">
                        {row.valeur}
                      </a>
                    ) : (
                      row.valeur
                    )}
                    <CopyButton value={row.valeur} label={`Copier : ${row.libelle}`} />
                  </span>
                </div>
              );
            })}
          </div>
        ) : viewerAuthenticated ? (
          <p className="text-note">Ce joueur n&apos;a déclaré aucune coordonnée de contact.</p>
        ) : (
          <p className="text-note">
            <Link href={`/login?next=${encodeURIComponent(`/players/${params.id}`)}`}>Connectez-vous</Link> pour voir les
            coordonnées de contact.
          </p>
        )}
      </div>

      {stats && (
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="list-heading">Derniers matchs</h2>
          <div className="section-gap">
            {derniersMatchs.length === 0 && <p className="text-note">Aucun match terminé pour le moment.</p>}
            {derniersMatchs.map((m) => (
              <div key={m.id} className="card recent-match-card">
                <div className="card-head-row">
                  <div className="sent-name">
                    vs <PlayerHoverCard userId={m.adversaireId}>{nomAffiche(adversaires.get(m.adversaireId))}</PlayerHoverCard>
                  </div>
                  <span
                    className={`badge ${m.victoire ? "badge--accent" : "badge--gray"}`}
                    title={`${m.victoire ? "Victoire" : "Défaite"}${m.abandon ? " par abandon" : ""}`}
                  >
                    {resultatBadge(m.victoire, m.abandon)}
                  </span>
                </div>
                <div className="sent-meta">
                  {m.score} · {formatDate(m.updatedAt)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
