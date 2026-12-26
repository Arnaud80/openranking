/**
 * Conversion du score saisi à l'invitation d'un non-inscrit (sentinelle
 * `ADVERSAIRE_INVITE_ID`) vers l'ordre de stockage A = joueur1, le même que
 * `matches.score_propose`. Module pur, sans import serveur : ScoreEntryForm
 * et les tests l'utilisent sans tirer next/headers.
 */
import {
  FORMAT_JEU_PAR_DEFAUT,
  scoreDuPointDeVue,
  scoreErreur,
  scoreErreurAbandon,
  vainqueurAbandon,
  vainqueurScore,
  type FormatJeu,
} from "@/lib/score";

/** Identifiant fictif de l'adversaire pas encore inscrit, utilisé comme
 * `joueur2.id` dans ScoreEntryForm (toggle « Qui a gagné ? ») — ce n'est
 * pas un uuid, `vainqueurScore` ne compare que des identifiants. */
export const ADVERSAIRE_INVITE_ID = "invite";

export type AbandonInvite = "auteur" | "invite";

export type ScoreInviteStocke = {
  scoreStocke: string;
  vainqueurEstAuteur: boolean;
  abandonPar: AbandonInvite | null;
};

export function estFormatJeu(valeur: string | null | undefined): valeur is FormatJeu {
  return valeur === "deux_sets_gagnants" || valeur === "deux_sets_gagnants_super_tie_break";
}

/**
 * Valide le score saisi (vainqueur-perdant, comme ScoreEntryForm) et le
 * convertit en stockage A = joueur1. `vainqueurDeclare` / `abandonParId`
 * valent l'`auteurId` réel ou `ADVERSAIRE_INVITE_ID`.
 */
export function normaliserScoreInvite(params: {
  auteurId: string;
  score: string;
  vainqueurDeclare: string | null;
  abandonParId?: string | null;
  formatJeu?: FormatJeu | null;
}): ScoreInviteStocke {
  const formatJeu = params.formatJeu ?? FORMAT_JEU_PAR_DEFAUT;
  const inviteId = ADVERSAIRE_INVITE_ID;
  const { auteurId, score } = params;

  if (params.abandonParId) {
    const erreurAbandon = scoreErreurAbandon(score, formatJeu);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(score, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    if (params.abandonParId !== auteurId && params.abandonParId !== inviteId) {
      throw new Error("Précisez qui a abandonné.");
    }
    const vainqueurId = vainqueurAbandon(params.abandonParId, auteurId, inviteId);
    const vainqueurEstAuteur = vainqueurId === auteurId;
    return {
      scoreStocke: scoreDuPointDeVue(score, vainqueurEstAuteur),
      vainqueurEstAuteur,
      abandonPar: params.abandonParId === auteurId ? "auteur" : "invite",
    };
  }

  const erreur = scoreErreur(score, formatJeu);
  if (erreur) throw new Error(erreur);
  if (!params.vainqueurDeclare || (params.vainqueurDeclare !== auteurId && params.vainqueurDeclare !== inviteId)) {
    throw new Error("Le vainqueur du match doit être précisé.");
  }
  const perdantDeclare = params.vainqueurDeclare === auteurId ? inviteId : auteurId;
  if (vainqueurScore(score, params.vainqueurDeclare, perdantDeclare, formatJeu) !== params.vainqueurDeclare) {
    throw new Error("Le score saisi ne correspond pas à une victoire du joueur désigné comme vainqueur.");
  }
  const vainqueurEstAuteur = params.vainqueurDeclare === auteurId;
  return {
    scoreStocke: scoreDuPointDeVue(score, vainqueurEstAuteur),
    vainqueurEstAuteur,
    abandonPar: null,
  };
}

/** Stockage A = joueur1 → affichage vainqueur-perdant. */
export function scoreInviteAffiche(scoreStocke: string, vainqueurEstAuteur: boolean): string {
  return scoreDuPointDeVue(scoreStocke, vainqueurEstAuteur);
}

/** Remap sentinelle → vrai id une fois B connu (email déjà inscrit). */
export function idInviteOuAuteur(valeur: string | null | undefined, auteurId: string, adversaireId: string): string | null {
  if (!valeur) return null;
  if (valeur === ADVERSAIRE_INVITE_ID) return adversaireId;
  if (valeur === auteurId) return auteurId;
  return null;
}
