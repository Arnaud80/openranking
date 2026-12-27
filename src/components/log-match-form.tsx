"use client";

import { useId, useState } from "react";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";
import { ScoreEntryForm, type ScoreEntryPlayer } from "@/components/score-entry-form";
import { ADVERSAIRE_INVITE_ID } from "@/lib/match-invite";
import { EMAIL_INVITE_MAX, emailInviteErreur } from "@/lib/invite-email";

/** Identifiant d'affichage tant qu'aucun joueur inscrit n'est choisi — jamais
 * envoyé : l'envoi est bloqué tant que la sélection (ou l'email) manque. */
const ADVERSAIRE_NON_CHOISI = "non-choisi";

/**
 * Déclaration d'un match déjà joué : même écran qu'il s'agisse d'un adversaire
 * déjà inscrit ou non. Le sélecteur « Pas encore inscrit » remplace la
 * recherche par un email ; le format, le vainqueur, le score, la date et le
 * message restent en dessous dans les deux cas.
 */
export function LogMatchForm({
  joueurs,
  auteur,
  enregistrerMatch,
}: {
  joueurs: SearchableJoueur[];
  auteur: ScoreEntryPlayer;
  enregistrerMatch: (formData: FormData) => void;
}) {
  const [pasInscrit, setPasInscrit] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const adversaireInputId = useId();

  const adversaire = joueurs.find((j) => j.userId === selected[0]);
  const emailPropre = email.trim();
  const erreurAdversaire = pasInscrit
    ? emailInviteErreur(emailPropre)
    : selected.length === 0
      ? "Choisissez l'adversaire."
      : null;

  const joueur2: ScoreEntryPlayer = pasInscrit
    ? { id: ADVERSAIRE_INVITE_ID, nom: "Adversaire" }
    : adversaire
      ? { id: adversaire.userId, nom: adversaire.nom }
      : { id: ADVERSAIRE_NON_CHOISI, nom: "Adversaire" };

  return (
    <div className="stack-col">
      <div className="opponent-switch">
        <div className="field">
          <label htmlFor={adversaireInputId}>{pasInscrit ? "Email de l'adversaire" : "Adversaire"}</label>
          {pasInscrit ? (
            <input
              id={adversaireInputId}
              type="email"
              value={email}
              maxLength={EMAIL_INVITE_MAX}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="joueur@example.com"
              autoComplete="off"
            />
          ) : (
            <PlayerSearchPicker
              joueurs={joueurs}
              selected={selected}
              onChange={setSelected}
              inputId={adversaireInputId}
              single
            />
          )}
        </div>
        <label className="field opponent-switch-mode">
          <span>Sur Openranking</span>
          <select
            value={pasInscrit ? "invite" : "inscrit"}
            onChange={(e) => setPasInscrit(e.target.value === "invite")}
            aria-label="Indiquer si l'adversaire est déjà inscrit"
          >
            <option value="inscrit">Déjà inscrit</option>
            <option value="invite">Pas encore inscrit</option>
          </select>
        </label>
      </div>
      {pasInscrit ? (
        <p className="text-note">
          Openranking lui envoie le score et un lien pour créer son compte. S&apos;il est déjà
          inscrit, le match lui est proposé directement à valider.
        </p>
      ) : joueurs.length === 0 ? (
        <p className="text-note">
          Aucun joueur inscrit n&apos;est disponible. Choisissez « Pas encore inscrit » pour saisir
          son email.
        </p>
      ) : null}
      <ScoreEntryForm
        action={enregistrerMatch}
        joueur1={auteur}
        joueur2={joueur2}
        submitLabel="Enregistrer le match"
        buttonClassName="cta cta--primary"
        formatJeuModifiable
        erreurPrealable={erreurAdversaire}
        hiddenFields={
          pasInscrit
            ? { canal: "invite", invite_email: emailPropre }
            : { canal: "inscrit", opponent_id: selected[0] ?? "" }
        }
      />
    </div>
  );
}
