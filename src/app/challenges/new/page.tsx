import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { createChallenge, getChallengeSlotsInfo } from "@/lib/challenges";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { MESSAGE_PROFIL_INCOMPLET, raisonProfilIncomplet } from "@/lib/profil-complet";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { avecDistances } from "@/lib/distances";
import { fenetreClassement, getClassement, getProximite, lireRangClassement, type LigneClassement } from "@/lib/classement";
import { ChallengeOpponentForm } from "@/components/challenge-opponent-form";
import type { SearchableJoueur } from "@/components/player-search-picker";
import { suggererFiltreClassement, suggererJoueursClassement } from "@/lib/filtre-classement";
import { chargerClub } from "@/lib/clubs";
import { rayonKm } from "@/lib/geo";
import {
  hrefClassement,
  lireClubId,
  lireJoueurId,
  lirePage,
  lireVille,
  nbPages,
  offsetCentre,
  offsetDansListe,
  TAILLE_PAGE_ACCUEIL,
  titreListeClassement,
} from "@/lib/classement-page";

async function suggererFiltre(prefixe: string) {
  "use server";
  return suggererFiltreClassement(prefixe, true);
}

async function suggererJoueur(prefixe: string) {
  "use server";
  return suggererJoueursClassement(prefixe, true);
}

function hrefDefiErreur(formData: FormData, erreur: string): string {
  const rayon = rayonKm(String(formData.get("filtre_rayon") ?? ""));
  const ville = lireVille(String(formData.get("filtre_ville") ?? ""));
  const club = lireClubId(String(formData.get("filtre_club") ?? ""));
  const joueur = lireJoueurId(String(formData.get("filtre_joueur") ?? ""));
  const pageBrute = String(formData.get("filtre_page") ?? "");
  const page = lirePage(pageBrute === "" ? undefined : pageBrute);
  const autour = rayon != null && joueur == null;
  const centre = !autour && ville == null && club == null && joueur == null;
  const href = hrefClassement("/challenges/new", page ?? 1, rayon, {
    ville,
    club,
    joueur,
    pageUneExplicite: page != null && (centre || autour),
  });
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}erreur=${encodeURIComponent(erreur)}`;
}

async function envoyerDefi(formData: FormData) {
  "use server";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const opponentId = String(formData.get("opponent_id") ?? "");
  const inviteEmail = String(formData.get("invite_email") ?? "");
  const canal = String(formData.get("canal") ?? "");
  const message = String(formData.get("message") ?? "");
  try {
    await createChallenge({
      challengerId: user.id,
      opponentId: opponentId || null,
      invitedEmail: inviteEmail || null,
      asLink: canal === "lien",
      sport: "tennis",
      message,
    });
  } catch (error) {
    const libelle = error instanceof Error ? error.message : "Impossible d'envoyer le défi.";
    redirect(hrefDefiErreur(formData, libelle));
  }
  redirect("/challenges");
}

export const metadata = { robots: { index: false, follow: false } };

export default async function NewChallengePage(props: {
  searchParams: Promise<{ erreur?: string; rayon?: string; page?: string; ville?: string; club?: string; joueur?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const joueurId = lireJoueurId(searchParams.joueur);
  const rayon = rayonKm(searchParams.rayon);
  const ville = lireVille(searchParams.ville);
  const clubId = lireClubId(searchParams.club);
  if (joueurId && (rayon || ville || clubId)) {
    redirect(hrefClassement("/challenges/new", 1, null, { joueur: joueurId }));
  }
  const autour = rayon != null;
  const lieu = ville != null || clubId != null;
  const centre = !autour && !lieu && joueurId == null;
  const page = lirePage(searchParams.page);
  const pageLieu = page ?? 1;
  const lienFiltres = { ville, club: clubId, joueur: joueurId };
  const ici = hrefClassement("/challenges/new", page ?? 1, rayon, {
    ville,
    club: clubId,
    joueur: joueurId,
    pageUneExplicite: page != null && (centre || autour),
  });
  if (!user) redirect(`/login?next=${encodeURIComponent(ici)}`);
  const moiId = user.id;

  const { max: maxDefis, count: defisEnAttente } = await getChallengeSlotsInfo(user.id);
  const limiteAtteinte = defisEnAttente >= maxDefis;

  const rangPromise = limiteAtteinte ? Promise.resolve(null) : lireRangClassement(user.id, true);
  const fenetrePromise =
    !limiteAtteinte && centre
      ? rangPromise.then((rang) => fenetreClassement({ rang, page, taille: TAILLE_PAGE_ACCUEIL, adversaires: true }))
      : Promise.resolve(null);
  const filtreEloPromise =
    !limiteAtteinte && !autour && lieu
      ? getClassement((pageLieu - 1) * TAILLE_PAGE_ACCUEIL, TAILLE_PAGE_ACCUEIL, { commune: ville, clubId }, true)
      : Promise.resolve(null);
  const filtreJoueurPromise =
    !limiteAtteinte && joueurId
      ? getClassement((pageLieu - 1) * TAILLE_PAGE_ACCUEIL, TAILLE_PAGE_ACCUEIL, { userId: joueurId }, true)
      : Promise.resolve(null);
  const proximitePromise =
    !limiteAtteinte && rayon
      ? getProximite(rayon, { commune: ville, clubId }, "classement", true)
      : Promise.resolve(null);
  const clubPromise = !limiteAtteinte && clubId ? chargerClub(clubId) : Promise.resolve(null);
  const topPromise = limiteAtteinte
    ? Promise.resolve({ data: [] as { user_id: string; elo_rating: number }[] })
    : supabase
        .from("sport_profiles")
        .select("user_id, elo_rating")
        .eq("sport", "tennis")
        .neq("user_id", user.id)
        .order("elo_rating", { ascending: false })
        .limit(30);
  const prochesNomPromise = limiteAtteinte
    ? Promise.resolve({ ok: true as const, lignes: [] as LigneClassement[], hasHistory: false })
    : getProximite(100, undefined, "distance", true);
  const engagementsPromise = limiteAtteinte
    ? Promise.resolve([
        { data: [] as { challenger_id: string; opponent_id: string | null }[] },
        { data: [] as { joueur1_id: string; joueur2_id: string }[] },
      ] as const)
    : Promise.all([
        supabase
          .from("challenges")
          .select("challenger_id, opponent_id")
          .eq("statut", "pending")
          .or(`challenger_id.eq.${user.id},opponent_id.eq.${user.id}`),
        supabase
          .from("matches")
          .select("joueur1_id, joueur2_id")
          .is("tournament_id", null)
          .in("statut", ["en_attente", "contre_proposition", "litige"])
          .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`),
      ]);

  const [monRang, classement, filtreElo, filtreJoueur, proximite, club, joueursQuery, prochesNom, engagements] = await Promise.all([
    rangPromise,
    fenetrePromise,
    filtreEloPromise,
    filtreJoueurPromise,
    proximitePromise,
    clubPromise,
    topPromise,
    prochesNomPromise,
    engagementsPromise,
  ]);

  if (classement && page != null && page > nbPages(classement.total, TAILLE_PAGE_ACCUEIL)) {
    redirect(
      hrefClassement("/challenges/new", nbPages(classement.total, TAILLE_PAGE_ACCUEIL), null, {
        pageUneExplicite: monRang != null,
      })
    );
  }
  if (filtreElo && pageLieu > nbPages(filtreElo.total, TAILLE_PAGE_ACCUEIL)) {
    redirect(hrefClassement("/challenges/new", nbPages(filtreElo.total, TAILLE_PAGE_ACCUEIL), null, lienFiltres));
  }
  if (filtreJoueur && pageLieu > nbPages(filtreJoueur.total, TAILLE_PAGE_ACCUEIL)) {
    redirect(hrefClassement("/challenges/new", nbPages(filtreJoueur.total, TAILLE_PAGE_ACCUEIL), null, { joueur: joueurId }));
  }
  const listeElo = classement ?? filtreElo ?? filtreJoueur;
  const lignesNationales = listeElo?.lignes ?? [];
  const hasHistoryNational = listeElo?.hasHistory ?? false;
  const lignesProximite = proximite?.ok ? proximite.lignes : [];
  const indexMoi = lignesProximite.findIndex((l) => l.userId === user.id);
  const offsetCentreRayon =
    indexMoi >= 0 ? offsetCentre(indexMoi + 1, TAILLE_PAGE_ACCUEIL, lignesProximite.length) : 0;
  const offsetRayon = offsetDansListe(indexMoi, page, TAILLE_PAGE_ACCUEIL, lignesProximite.length);
  if (autour && proximite?.ok && page != null && page > nbPages(lignesProximite.length, TAILLE_PAGE_ACCUEIL)) {
    redirect(
      hrefClassement("/challenges/new", nbPages(lignesProximite.length, TAILLE_PAGE_ACCUEIL), rayon, lienFiltres)
    );
  }
  const lignesRayon = lignesProximite.slice(offsetRayon, offsetRayon + TAILLE_PAGE_ACCUEIL);
  const offsetCentreJoueur =
    monRang != null && classement ? offsetCentre(monRang, TAILLE_PAGE_ACCUEIL, classement.total) : null;
  const clubNom = club?.nom ?? null;
  let joueurNom: string | null = null;
  if (joueurId) {
    joueurNom = filtreJoueur?.lignes.find((ligne) => ligne.userId === joueurId)?.nom ?? null;
    if (!joueurNom && filtreJoueur) {
      const nom = nomAffiche((await getPublicProfiles([joueurId])).get(joueurId));
      joueurNom = nom === "Joueur" || nom === "Joueur supprimé" ? null : nom;
    }
    if (!joueurNom) joueurNom = "ce joueur";
  }
  const titre = titreListeClassement({
    rayon,
    ville,
    clubNom: clubNom ?? (clubId ? "ce club" : null),
    joueurNom,
  });
  const listeVide = autour
    ? proximite?.ok === true && proximite.lignes.length === 0
    : (lieu || joueurId != null) && (listeElo?.lignes.length ?? 0) === 0;
  const lignes = autour ? lignesRayon : lignesNationales;
  const hasHistory = autour ? (proximite?.ok ? proximite.hasHistory : false) : hasHistoryNational;
  const afficherTable = autour ? proximite?.ok === true && lignesRayon.length > 0 : !listeVide;
  const offset = autour ? offsetRayon : centre ? (listeElo?.offset ?? 0) : (pageLieu - 1) * TAILLE_PAGE_ACCUEIL;
  const total = autour ? lignesProximite.length : (listeElo?.total ?? 0);
  const pageUneExplicite = autour ? indexMoi >= 0 : centre && monRang != null;
  const retourPosition = autour
    ? indexMoi >= 0 && offsetRayon !== offsetCentreRayon
      ? hrefClassement("/challenges/new", 1, rayon, lienFiltres)
      : null
    : centre && offsetCentreJoueur != null && listeElo != null && listeElo.offset !== offsetCentreJoueur
      ? "/challenges/new"
      : null;

  const [{ data: defisEnCours }, { data: matchsActifs }] = engagements;
  const adversairesDejaEngages = new Set([
    ...(defisEnCours ?? [])
      .map((c) => (c.challenger_id === user.id ? c.opponent_id : c.challenger_id))
      .filter((id): id is string => Boolean(id)),
    ...(matchsActifs ?? []).map((m) => (m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id)),
  ]);

  const lignesProchesNom = prochesNom.ok ? prochesNom.lignes : [];
  const profils = await getPublicProfiles([
    ...(joueursQuery.data ?? []).map((j) => j.user_id),
    ...lignesProchesNom.map((l) => l.userId),
    ...lignes.map((l) => l.userId),
    user.id,
  ]);
  const moiCompat = {
    sexe: profils.get(user.id)?.sexe ?? null,
    preferenceMixite: profils.get(user.id)?.preference_mixite ?? "peu_importe",
  };
  function raisonNonDefiable(userId: string): string | null {
    if (userId === moiId) return "Vous ne pouvez pas vous défier vous-même.";
    const profil = profils.get(userId);
    if (!profil || profil.is_deleted) return "Ce compte a été supprimé.";
    if (adversairesDejaEngages.has(userId)) {
      return "Vous avez déjà un défi ou un match en cours avec ce joueur.";
    }
    return verifierCompatibiliteDefi(moiCompat, {
      sexe: profil.sexe,
      preferenceMixite: profil.preference_mixite,
    });
  }
  const versJoueur = (userId: string, elo: number, distanceKm: number | null): SearchableJoueur => ({
    userId,
    nom: nomAffiche(profils.get(userId)),
    elo,
    classementFederal: profils.get(userId)?.classement_federal ?? null,
    sexe: profils.get(userId)?.sexe ?? null,
    avatarUrl: profils.get(userId)?.avatar_url ?? null,
    distanceKm,
  });
  const parRecherche = new Map<string, SearchableJoueur>();
  for (const joueur of await avecDistances(
    (joueursQuery.data ?? [])
      .filter((j) => raisonNonDefiable(j.user_id) === null)
      .map((j) => versJoueur(j.user_id, Number(j.elo_rating), null))
  )) {
    parRecherche.set(joueur.userId, joueur);
  }
  for (const ligne of lignesProchesNom) {
    if (raisonNonDefiable(ligne.userId) !== null || parRecherche.has(ligne.userId)) continue;
    parRecherche.set(ligne.userId, versJoueur(ligne.userId, ligne.elo, ligne.distanceKm));
  }

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Lancer un défi</h1>
        <Link href="/challenges" className="pill pill--outline pill--sm">
          ← Défis
        </Link>
      </div>
      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}
      <div className="card wizard-card">
        {raisonProfilIncomplet(profils.get(user.id)) ? (
          <p className="text-note">
            {MESSAGE_PROFIL_INCOMPLET}{" "}
            <Link href={`/profile?next=${encodeURIComponent(ici)}`}>Compléter mon profil</Link>
          </p>
        ) : limiteAtteinte ? (
          <p className="text-note">
            Vous avez déjà {maxDefis} défis en attente. Attendez une réponse (ou annulez-en un
            depuis la page Défis) avant d&apos;en envoyer un nouveau.
          </p>
        ) : (
          <ChallengeOpponentForm
            joueurs={[...parRecherche.values()]}
            lignes={lignes}
            hasHistory={hasHistory}
            meUserId={user.id}
            afficherTable={afficherTable}
            ancreManquante={autour && proximite != null && !proximite.ok && proximite.ancreManquante}
            distanceIndisponible={autour && proximite != null && !proximite.ok && !proximite.ancreManquante}
            listeVide={listeVide}
            autour={autour}
            lieu={lieu}
            titre={titre}
            rayon={rayon}
            ville={ville}
            clubId={clubId}
            clubNom={clubNom}
            joueurId={joueurId}
            joueurNom={joueurNom}
            page={searchParams.page ?? ""}
            suggerer={suggererFiltre}
            suggererJoueur={suggererJoueur}
            offset={offset}
            total={total}
            taille={TAILLE_PAGE_ACCUEIL}
            pageUneExplicite={pageUneExplicite}
            retourPosition={retourPosition}
            indisponibles={lignes.flatMap((ligne) => {
              const raison = raisonNonDefiable(ligne.userId);
              return raison ? [{ userId: ligne.userId, raison }] : [];
            })}
            envoyerDefi={envoyerDefi}
          />
        )}
      </div>
    </div>
  );
}
