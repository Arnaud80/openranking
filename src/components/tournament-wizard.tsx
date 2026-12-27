"use client";

import { useId, useState } from "react";
import { LieuTournoiChamps } from "@/components/lieu-tournoi-champs";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";
import {
  clubIdDuLieu,
  codeCommuneDuLieu,
  libelleLieuTournoi,
  nomClubDuLieu,
  PHRASE_LIEU_MATCHS_TOURNOI,
  type LieuTournoiChoisi,
} from "@/lib/lieu-tournoi";
import { libelleChoixPhaseFinale, notePhaseFinale } from "@/lib/phase-finale";
import { FORMAT_JEU_PAR_DEFAUT, libelleFormatJeu, type FormatJeu } from "@/lib/score";
import { verifierCompatibiliteTournoi } from "@/lib/matching-preferences";
import type { ClubConnu } from "@/lib/geo";

type StepKey = "infos" | "format" | "invitations" | "recap";

const STEP_LABELS: Record<StepKey, string> = {
  infos: "Infos",
  format: "Format",
  invitations: "Invitations",
  recap: "Récapitulatif",
};

function isEmailValide(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function TournamentWizard({
  action,
  joueurs,
  rechercherClubs,
  verifierLieu,
}: {
  action: (formData: FormData) => void;
  joueurs: SearchableJoueur[];
  rechercherClubs: (texte: string) => Promise<{ ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string }>;
  verifierLieu: (saisie: {
    ancre: "club" | "commune";
    nom: string;
    codePostal: string;
    codeCommune: string;
  }) => Promise<
    | {
        ok: true;
        lieu: {
          ancre: "club" | "commune";
          nom: string | null;
          commune: string;
          codePostal: string;
          codeCommune: string;
        };
      }
    | { ok: false; erreur: string; communes?: { code: string; nom: string }[] }
  >;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [nom, setNom] = useState("");
  const [type, setType] = useState<"prive" | "ouvert">("prive");
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [dateLimiteInscription, setDateLimiteInscription] = useState("");
  const [maxParticipants, setMaxParticipants] = useState("");
  const [format, setFormat] = useState<"poule" | "elimination_directe">("poule");
  const [poolSize, setPoolSize] = useState(4);
  const [phaseFinale, setPhaseFinale] = useState(true);
  const [mixite, setMixite] = useState<"mixte" | "masculin" | "feminin">("mixte");
  const [formatJeu, setFormatJeu] = useState<FormatJeu>(FORMAT_JEU_PAR_DEFAUT);
  const [selectedPlayers, setSelectedPlayers] = useState<string[]>([]);
  const [emails, setEmails] = useState<string[]>([]);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [lienToken, setLienToken] = useState<string | null>(null);
  const [lieu, setLieu] = useState<LieuTournoiChoisi | null>(null);
  const [infosTentees, setInfosTentees] = useState(false);
  const rechercheJoueursId = useId();

  const joueursCompatibles = joueurs.filter(
    (j) =>
      !verifierCompatibiliteTournoi(mixite, j.sexe ?? null, j.preferenceMixite ?? "peu_importe")
  );

  const isPrivate = type === "prive";
  const steps: StepKey[] = isPrivate ? ["infos", "format", "invitations", "recap"] : ["infos", "format", "recap"];
  const currentStep = steps[Math.min(stepIndex, steps.length - 1)];
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const invitationLink = lienToken ? `${origin}/tournaments/join/${lienToken}` : null;

  function goNext() {
    if (currentStep === "infos" && (nom.trim() === "" || !lieu)) {
      setInfosTentees(true);
      return;
    }
    setInfosTentees(false);
    if (currentStep === "format" && isPrivate && lienToken === null) {
      setLienToken(crypto.randomUUID());
    }
    setStepIndex((i) => Math.min(i + 1, steps.length - 1));
  }

  function goBack() {
    setStepIndex((i) => Math.max(i - 1, 0));
  }

  function addEmail() {
    const email = emailInput.trim();
    if (!isEmailValide(email)) {
      setEmailError("Adresse email invalide");
      return;
    }
    if (emails.includes(email)) {
      setEmailError("Déjà ajoutée");
      return;
    }
    setEmails((prev) => [...prev, email]);
    setEmailInput("");
    setEmailError(null);
  }

  function removeEmail(email: string) {
    setEmails((prev) => prev.filter((e) => e !== email));
  }

  function changerMixite(valeur: "mixte" | "masculin" | "feminin") {
    setMixite(valeur);
    // Un joueur déjà sélectionné peut devenir incompatible si l'organisateur
    // revient en arrière et change la mixité après avoir choisi ses invités.
    const parId = new Map(joueurs.map((j) => [j.userId, j]));
    setSelectedPlayers((prev) =>
      prev.filter((id) => {
        const joueur = parId.get(id);
        return joueur
          ? !verifierCompatibiliteTournoi(
              valeur,
              joueur.sexe ?? null,
              joueur.preferenceMixite ?? "peu_importe"
            )
          : false;
      })
    );
  }

  return (
    <form action={action} className="wizard">
      <div className="wizard-steps">
        {steps.map((s, i) => (
          <div key={s} className="wizard-step" aria-current={i === stepIndex}>
            <span className={`slots-dot${i <= stepIndex ? " used" : ""}`} />
            <span className="wizard-step-label">{STEP_LABELS[s]}</span>
          </div>
        ))}
      </div>

      <div className="card wizard-card">
        {currentStep === "infos" && (
          <div className="stack-col">
            <label className={`field${infosTentees && nom.trim() === "" ? " field--manquant" : ""}`}>
              <span>
                Nom du tournoi <span className="text-note">obligatoire</span>
              </span>
              <input
                type="text"
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                placeholder="Ex : Tournoi d'été du club"
                required
                aria-invalid={infosTentees && nom.trim() === ""}
              />
            </label>

            <div className="field">
              <span>Type de tournoi</span>
              <div className="pill-toggle">
                <button
                  type="button"
                  className={`pill pill--sm ${type === "prive" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => setType("prive")}
                >
                  Privé (sur invitation)
                </button>
                <button
                  type="button"
                  className={`pill pill--sm ${type === "ouvert" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => setType("ouvert")}
                >
                  Ouvert
                </button>
              </div>
            </div>

            <div className="field">
              <span>Mixité</span>
              <div className="pill-toggle">
                <button
                  type="button"
                  className={`pill pill--sm ${mixite === "mixte" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => changerMixite("mixte")}
                >
                  Mixte
                </button>
                <button
                  type="button"
                  className={`pill pill--sm ${mixite === "masculin" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => changerMixite("masculin")}
                >
                  Masculin
                </button>
                <button
                  type="button"
                  className={`pill pill--sm ${mixite === "feminin" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => changerMixite("feminin")}
                >
                  Féminin
                </button>
              </div>
              <p className="text-note">
                Ne pourront s&apos;inscrire que les joueurs du genre choisi (hors &quot;Mixte&quot;). Ce choix est
                définitif une fois le tournoi créé.
              </p>
            </div>

            <div className="field-row">
              <label className="field">
                <span>Date de début</span>
                <input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
              </label>
              <label className="field">
                <span>Date de fin</span>
                <input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} />
              </label>
            </div>

            <label className="field">
              <span>Nombre maximum d&apos;inscrits</span>
              <input
                type="number"
                min={2}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(e.target.value)}
                placeholder="Illimité si vide"
              />
            </label>

            <LieuTournoiChamps
              value={lieu}
              onChange={setLieu}
              rechercher={rechercherClubs}
              verifier={verifierLieu}
              manquant={infosTentees && !lieu}
            />

            <label className="field">
              <span>Date limite d&apos;inscription</span>
              <input
                type="date"
                value={dateLimiteInscription}
                onChange={(e) => setDateLimiteInscription(e.target.value)}
              />
              <p className="text-note">
                Passé ce jour, le tirage (poules ou tableau) et les premiers matchs sont générés automatiquement.
              </p>
            </label>
          </div>
        )}

        {currentStep === "format" && (
          <div className="stack-col">
            <div className="format-tiles">
              <button
                type="button"
                className={`format-tile${format === "poule" ? " format-tile--selected" : ""}`}
                onClick={() => setFormat("poule")}
              >
                <div className="format-tile-title">Poule</div>
                <div className="text-note">Rencontres tous contre tous au sein de petits groupes.</div>
              </button>
              <button
                type="button"
                className={`format-tile${format === "elimination_directe" ? " format-tile--selected" : ""}`}
                onClick={() => setFormat("elimination_directe")}
              >
                <div className="format-tile-title">Élimination directe</div>
                <div className="text-note">Tableau classique, têtes de série et exempts par niveau.</div>
              </button>
            </div>

            {format === "poule" && (
              <div className="field">
                <span>Joueurs par poule</span>
                <div className="pill-toggle">
                  {[3, 4, 5].map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`pill pill--sm ${poolSize === size ? "pill--primary" : "pill--outline"}`}
                      onClick={() => setPoolSize(size)}
                    >
                      {size}
                    </button>
                  ))}
                </div>
                <p className="text-note">4 joueurs par poule est un bon équilibre pour la plupart des tournois.</p>
              </div>
            )}

            {format === "poule" && (
              <div className="field">
                <span>Phase finale</span>
                <div className="pill-toggle">
                  <button
                    type="button"
                    className={`pill pill--sm ${phaseFinale ? "pill--primary" : "pill--outline"}`}
                    onClick={() => setPhaseFinale(true)}
                  >
                    Élimination directe
                  </button>
                  <button
                    type="button"
                    className={`pill pill--sm ${phaseFinale ? "pill--outline" : "pill--primary"}`}
                    onClick={() => setPhaseFinale(false)}
                  >
                    Classement des poules
                  </button>
                </div>
                <p className="text-note">{notePhaseFinale(phaseFinale)}</p>
              </div>
            )}

            <p className="text-note">
              La répartition en poules/le tableau se génère plus tard, depuis la page du tournoi, une fois
              les inscriptions confirmées — le tirage par niveau a besoin de la liste finale des participants.
            </p>

            <div className="field">
              <span>Format de jeu</span>
              <div className="pill-toggle">
                <button
                  type="button"
                  className={`pill pill--sm ${formatJeu === "deux_sets_gagnants" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => setFormatJeu("deux_sets_gagnants")}
                >
                  2 sets gagnants
                </button>
                <button
                  type="button"
                  className={`pill pill--sm ${formatJeu === "deux_sets_gagnants_super_tie_break" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => setFormatJeu("deux_sets_gagnants_super_tie_break")}
                >
                  2 sets gagnants + super tie-break
                </button>
              </div>
              <p className="text-note">
                {formatJeu === "deux_sets_gagnants_super_tie_break"
                  ? "Le 3e set, si nécessaire, se joue en super tie-break (10 points, 2 points d'écart minimum) plutôt qu'en set classique."
                  : "3e set classique en cas d'égalité 1 set partout (par défaut)."}{" "}
                Ce choix est définitif une fois le tournoi créé.
              </p>
            </div>
          </div>
        )}

        {currentStep === "invitations" && (
          <div className="stack-col">
            <div>
              <label className="list-heading" htmlFor={rechercheJoueursId}>Joueurs OpenRanking</label>
              {mixite !== "mixte" && (
                <p className="text-note">
                  Seuls les joueurs {mixite === "masculin" ? "masculins" : "féminins"} sont proposés (tournoi{" "}
                  {mixite === "masculin" ? "masculin" : "féminin"}).
                </p>
              )}
              {joueursCompatibles.length === 0 ? (
                <p className="text-note">Aucun autre joueur compatible inscrit pour le moment.</p>
              ) : (
                <PlayerSearchPicker
                  joueurs={joueursCompatibles}
                  selected={selectedPlayers}
                  onChange={setSelectedPlayers}
                  inputId={rechercheJoueursId}
                />
              )}
            </div>

            <div>
              <div className="list-heading">Par email</div>
              <div className="field-row">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setEmailError(null);
                  }}
                  placeholder="joueur@example.com"
                />
                <button type="button" className="pill pill--outline pill--sm" onClick={addEmail}>
                  + Ajouter
                </button>
              </div>
              {emailError && <p className="text-note field-error">{emailError}</p>}
              {emails.length > 0 && (
                <ul className="email-chip-list">
                  {emails.map((email) => (
                    <li key={email} className="email-chip">
                      {email}
                      <button type="button" onClick={() => removeEmail(email)} aria-label={`Retirer ${email}`}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <div className="list-heading">Lien d&apos;inscription</div>
              <div className="field-row">
                <input type="text" readOnly value={invitationLink ?? ""} />
                <button
                  type="button"
                  className="pill pill--outline pill--sm"
                  onClick={() => invitationLink && navigator.clipboard.writeText(invitationLink)}
                >
                  Copier
                </button>
              </div>
              <p className="text-note">À envoyer vous-même par le canal de votre choix.</p>
            </div>
          </div>
        )}

        {currentStep === "recap" && (
          <div className="stack-col">
            <div className="recap-row">
              <span>Nom</span>
              <strong>{nom || "—"}</strong>
            </div>
            <div className="recap-row">
              <span>Type</span>
              <strong>{isPrivate ? "Privé" : "Ouvert"}</strong>
            </div>
            <div className="recap-row">
              <span>Mixité</span>
              <strong>{mixite === "mixte" ? "Mixte" : mixite === "masculin" ? "Masculin" : "Féminin"}</strong>
            </div>
            <div className="recap-row">
              <span>Dates</span>
              <strong>
                {dateDebut || "?"} → {dateFin || "?"}
              </strong>
            </div>
            <div className="recap-row">
              <span>Max inscrits</span>
              <strong>{maxParticipants || "Illimité"}</strong>
            </div>
            <div className="recap-row">
              <span>Date limite d&apos;inscription</span>
              <strong>{dateLimiteInscription || "Aucune"}</strong>
            </div>
            <div className="recap-row">
              <span>Format</span>
              <strong>
                {format === "poule" ? `Poule (${poolSize} joueurs/poule)` : "Élimination directe"}
              </strong>
            </div>
            {format === "poule" && (
              <div className="recap-row">
                <span>Phase finale</span>
                <strong>{libelleChoixPhaseFinale(phaseFinale)}</strong>
              </div>
            )}
            <div className="recap-row">
              <span>Format de jeu</span>
              <strong>{libelleFormatJeu(formatJeu)}</strong>
            </div>
            <div className="recap-row">
              <span>{lieu?.ancre === "commune" ? "Ville" : "Club"}</span>
              <strong>
                {lieu
                  ? `${libelleLieuTournoi({
                      ancre: lieu.ancre,
                      club: lieu.ancre === "club" ? lieu.nom : null,
                      commune: lieu.commune,
                    })}${lieu.codePostal ? ` (${lieu.codePostal})` : ""}`
                  : "—"}
              </strong>
            </div>
            <p className="text-note">{PHRASE_LIEU_MATCHS_TOURNOI}</p>
            {isPrivate && (
              <>
                <div className="recap-row">
                  <span>Joueurs invités</span>
                  <strong>{selectedPlayers.length}</strong>
                </div>
                <div className="recap-row">
                  <span>Emails invités</span>
                  <strong>{emails.length}</strong>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* État accumulé, toujours transmis quel que soit l'écran affiché */}
      <input type="hidden" name="nom" value={nom} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="mixite" value={mixite} />
      <input type="hidden" name="date_debut" value={dateDebut} />
      <input type="hidden" name="date_fin" value={dateFin} />
      <input type="hidden" name="date_limite_inscription" value={dateLimiteInscription} />
      <input type="hidden" name="max_participants" value={maxParticipants} />
      <input type="hidden" name="format" value={format} />
      <input type="hidden" name="pool_size" value={poolSize} />
      <input type="hidden" name="format_jeu" value={formatJeu} />
      <input type="hidden" name="phase_finale" value={format === "poule" && phaseFinale ? "1" : ""} />
      <input type="hidden" name="lieu_ancre" value={lieu?.ancre ?? ""} />
      <input type="hidden" name="lieu_club_id" value={clubIdDuLieu(lieu)} />
      <input type="hidden" name="lieu_nom" value={nomClubDuLieu(lieu)} />
      <input type="hidden" name="lieu_code_postal" value={lieu?.codePostal ?? ""} />
      <input type="hidden" name="lieu_code_commune" value={codeCommuneDuLieu(lieu)} />
      {isPrivate && lienToken && <input type="hidden" name="lien_invitation" value={lienToken} />}
      {isPrivate && selectedPlayers.map((id) => <input key={id} type="hidden" name="invite_user_id" value={id} />)}
      {isPrivate && emails.map((email) => <input key={email} type="hidden" name="invite_email" value={email} />)}

      <div className="wizard-actions">
        {stepIndex > 0 && (
          <button type="button" className="pill pill--outline" onClick={goBack}>
            Précédent
          </button>
        )}
        {currentStep !== "recap" ? (
          <button key="next" type="button" className="pill pill--primary" onClick={goNext}>
            Suivant
          </button>
        ) : (
          <button key="submit" type="submit" className="cta cta--primary">
            Créer le tournoi
          </button>
        )}
      </div>
    </form>
  );
}
