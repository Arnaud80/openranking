"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import {
  FORMAT_JEU_PAR_DEFAUT,
  canoniserScore,
  libelleFormatJeu,
  scoreCompteTroisSets,
  scoreErreur,
  scoreErreurAbandon,
  scoreFormatHelp,
  vainqueurAbandon,
  vainqueurScore,
  type FormatJeu,
} from "@/lib/score";
import { dateJoueeErreur } from "@/lib/match-date";
import { MESSAGE_SCORE_MAX } from "@/lib/score-message";
import { formatDate } from "@/lib/format";

/** Date du jour au format `AAAA-MM-JJ` (celui de `<input type="date">`) —
 * valeur par défaut du champ, en heure locale plutôt qu'UTC
 * (`toISOString()` déraperait d'un jour pour un joueur situé après minuit
 * UTC, ex. la France en été). */
function aujourdHuiLocal(): string {
  const maintenant = new Date();
  const decalageMs = maintenant.getTimezoneOffset() * 60_000;
  return new Date(maintenant.getTime() - decalageMs).toISOString().slice(0, 10);
}

export type ScoreEntryPlayer = { id: string; nom: string };

/**
 * Formulaire de saisie de score partagé par tous les écrans (propose/valide
 * ses propres matchs, contre-propose, saisie organisateur) : contrôle de
 * format, bulle d'aide, et popup de confirmation explicite avant envoi —
 * "Victoire de X sur Y 6-4 6-3 ?" plutôt qu'un envoi silencieux.
 *
 * Convention 2026-07-31 : le score s'affichant toujours du point de vue du
 * vainqueur (cf. AGENTS.md), la saisie suit la même règle — on demande
 * d'abord qui a gagné ("Qui a gagné ?", ou "Qui a abandonné ?" si la case
 * abandon est cochée, qui détermine le vainqueur implicitement), puis le
 * score se saisit dans l'ordre vainqueur-perdant (indice dynamique sous le
 * champ). Le score entré est revérifié par rapport au vainqueur désigné
 * (vainqueurScore) — s'il ne correspond pas à une victoire de ce joueur,
 * c'est refusé avant confirmation. En cas d'abandon, le score peut être
 * incomplet (ex. "6-2 2-0") : validation allégée (scoreErreurAbandon), pas
 * de vérification de cohérence avec un vainqueur "gagné sur le score"
 * puisque le vainqueur est déterminé par l'abandon, pas par le score.
 *
 * Depuis 2026-09-11 (migration 023) : deux champs supplémentaires, saisis en
 * même temps que le score sur toutes les surfaces qui passent par ce
 * composant — la date réelle de la rencontre ("Date du match", obligatoire,
 * pré-remplie à aujourd'hui en heure locale, jamais dans le futur, cf.
 * dateJoueeErreur) et un petit message personnel facultatif (repris dans
 * l'email de notification via blocMessagePersonnel côté serveur). Envoyés en
 * champs cachés `date_jouee`/`message` du formulaire de confirmation.
 *
 * Depuis 2026-09-12 (migration 024) : prend aussi `formatJeu` (défaut
 * `FORMAT_JEU_PAR_DEFAUT`, 2 sets gagnants classiques) — celui du tournoi du
 * match le cas échéant (`tournaments.format_jeu`), sinon le format par
 * défaut pour un match de défi/déclaré. N'affecte que la légalité du 3e set
 * (super tie-break en 10 points ou set classique) et le texte de la bulle
 * d'aide — le reste du formulaire est identique dans les deux formats.
 *
 * Depuis 2026-09-12 (migration 025) : `formatJeuModifiable` (défaut false)
 * fait apparaître un sélecteur "Format de jeu" au-dessus du score — pour la
 * *première* saisie d'un match sans tournoi (`tournaments.format_jeu` fixe
 * déjà celui d'un match de tournoi, non renégociable match par match, donc
 * jamais modifiable là). Le format choisi (`formatJeu` sert alors de valeur
 * initiale, `FORMAT_JEU_PAR_DEFAUT` si absent) est envoyé en champ caché
 * `format_jeu` et fige `matches.format_jeu` pour ce match (cf.
 * `proposerScore`) — une contre-proposition ou une validation ultérieures
 * réutilisent ce format déjà fixé, jamais modifiable à ce stade.
 */
export function ScoreEntryForm({
  matchId,
  action,
  joueur1,
  joueur2,
  submitLabel = "Saisir le score",
  buttonClassName = "pill pill--primary",
  hiddenFields,
  formatJeu = FORMAT_JEU_PAR_DEFAUT,
  formatJeuModifiable = false,
  exceptionSuperTieBreak = false,
  superTieBreakInitial = false,
  erreurPrealable = null,
}: {
  /** Absent pour une invitation de non-inscrit (pas encore de ligne matches). */
  matchId?: string;
  action: (formData: FormData) => void;
  /** Les deux joueurs du match, dans l'ordre matches.joueur1_id/joueur2_id.
   * Toujours affichés par leur vrai nom, jamais "Vous". */
  joueur1: ScoreEntryPlayer;
  joueur2: ScoreEntryPlayer;
  submitLabel?: string;
  buttonClassName?: string;
  /** Champs cachés additionnels transmis au form de confirmation (ex.
   * tournament_id pour revalidatePath côté organisateur). */
  hiddenFields?: Record<string, string>;
  /** Format de jeu du match (cf. src/lib/score.ts) — celui du tournoi le cas
   * échéant, sinon le format par défaut ; valeur initiale du sélecteur quand
   * `formatJeuModifiable` est vrai. */
  formatJeu?: FormatJeu;
  /** Affiche un sélecteur "Format de jeu" — uniquement pertinent pour la 1ère
   * saisie de score d'un match sans tournoi (cf. `proposerScore`). */
  formatJeuModifiable?: boolean;
  /** Tournoi en sets classiques : une case permet de saisir le 3e set en
   * super tie-break. Le format du tournoi reste affiché. */
  exceptionSuperTieBreak?: boolean;
  /** Case déjà cochée (contre-proposition d'un score qui a cette exception). */
  superTieBreakInitial?: boolean;
  /** Bloque la confirmation tant que cette raison est définie (ex. adversaire
   * pas encore choisi sur `/challenges/new-match`). Affichée seulement au
   * moment de l'envoi, pas en permanence. */
  erreurPrealable?: string | null;
}) {
  const [score, setScore] = useState("");
  const [vainqueurManuel, setVainqueurManuel] = useState<string | null>(null);
  const [abandon, setAbandon] = useState(false);
  const [abandonParId, setAbandonParId] = useState<string | null>(null);
  const [dateJouee, setDateJouee] = useState(aujourdHuiLocal);
  const [message, setMessage] = useState("");
  const [formatJeuSaisi, setFormatJeuSaisi] = useState<FormatJeu>(formatJeu);
  const [superTieBreakCoche, setSuperTieBreakCoche] = useState(superTieBreakInitial);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [aideOuverte, setAideOuverte] = useState(false);
  const [aideCoords, setAideCoords] = useState<{ top: number; left: number } | null>(null);
  const aideBoutonRef = useRef<HTMLButtonElement>(null);
  const aidePopoverRef = useRef<HTMLDivElement>(null);
  const erreurPrealableRef = useRef(erreurPrealable);

  // Une erreur « adversaire manquant » disparaît dès que le choix est corrigé,
  // sans effacer une erreur de score sans rapport.
  useEffect(() => {
    const precedente = erreurPrealableRef.current;
    erreurPrealableRef.current = erreurPrealable;
    if (precedente && precedente !== erreurPrealable) {
      setErreur((actuelle) => (actuelle === precedente ? null : actuelle));
    }
  }, [erreurPrealable]);

  // Bulle d'aide au clic (pas seulement au survol, cf. AGENTS.md — un `title`
  // natif ne fonctionne pas au tactile et rend un tooltip plein-largeur peu
  // soigné) : même patron que PlayerHoverCard (portail + fermeture sur Échap/
  // clic extérieur/scroll), en plus simple puisqu'il n'y a qu'un seul
  // déclencheur possible à la fois sur cet écran.
  function basculerAide() {
    if (aideOuverte) {
      setAideOuverte(false);
      return;
    }
    const rect = aideBoutonRef.current?.getBoundingClientRect();
    if (rect) {
      const largeurPopover = 280;
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - largeurPopover - 8);
      setAideCoords({ top: rect.bottom + 8, left });
    }
    setAideOuverte(true);
  }

  useEffect(() => {
    if (!aideOuverte) return;
    function surClicExterne(e: MouseEvent) {
      const cible = e.target as Node;
      if (aideBoutonRef.current?.contains(cible) || aidePopoverRef.current?.contains(cible)) return;
      setAideOuverte(false);
    }
    function surEchap(e: KeyboardEvent) {
      if (e.key === "Escape") setAideOuverte(false);
    }
    function surScroll() {
      setAideOuverte(false);
    }
    document.addEventListener("mousedown", surClicExterne);
    document.addEventListener("keydown", surEchap);
    window.addEventListener("scroll", surScroll, true);
    return () => {
      document.removeEventListener("mousedown", surClicExterne);
      document.removeEventListener("keydown", surEchap);
      window.removeEventListener("scroll", surScroll, true);
    };
  }, [aideOuverte]);

  const scoreTrim = score.trim();
  const formatPourValidation: FormatJeu =
    exceptionSuperTieBreak && superTieBreakCoche && !abandon
      ? "deux_sets_gagnants_super_tie_break"
      : formatJeuSaisi;
  // Un score déjà complet (2 sets gagnants valides) est incompatible avec un
  // abandon — soit c'est un match terminé normalement, soit interrompu, pas
  // les deux à la fois.
  const scoreEstComplet = scoreErreur(scoreTrim, formatPourValidation) === null;
  const scoreCanon = canoniserScore(scoreTrim);
  const exceptionEnvoyee =
    exceptionSuperTieBreak && superTieBreakCoche && !abandon && scoreCompteTroisSets(scoreCanon);

  const vainqueurId = abandon
    ? abandonParId
      ? vainqueurAbandon(abandonParId, joueur1.id, joueur2.id)
      : null
    : vainqueurManuel;
  const vainqueur = vainqueurId === joueur1.id ? joueur1 : vainqueurId === joueur2.id ? joueur2 : null;
  const perdant = vainqueurId === joueur1.id ? joueur2 : vainqueurId === joueur2.id ? joueur1 : null;

  function demanderConfirmation(e: React.FormEvent) {
    e.preventDefault();
    if (erreurPrealable) {
      setErreur(erreurPrealable);
      return;
    }
    const raisonDate = dateJoueeErreur(dateJouee);
    if (raisonDate) {
      setErreur(raisonDate);
      return;
    }
    if (abandon) {
      if (!abandonParId) {
        setErreur("Précisez qui a abandonné.");
        return;
      }
      const raison = scoreErreurAbandon(scoreCanon, formatPourValidation);
      if (raison) {
        setErreur(raison);
        return;
      }
    } else {
      if (!vainqueurManuel) {
        setErreur("Précisez qui a gagné le match.");
        return;
      }
      const raison = scoreErreur(scoreCanon, formatPourValidation);
      if (raison) {
        setErreur(raison);
        return;
      }
      const perdantId = vainqueurManuel === joueur1.id ? joueur2.id : joueur1.id;
      if (vainqueurScore(scoreCanon, vainqueurManuel, perdantId, formatPourValidation) !== vainqueurManuel) {
        const nomVainqueur = vainqueurManuel === joueur1.id ? joueur1.nom : joueur2.nom;
        setErreur(`Le score saisi ne correspond pas à une victoire de ${nomVainqueur}.`);
        return;
      }
    }
    setErreur(null);
    setConfirmation(true);
  }

  return (
    <>
      <form onSubmit={demanderConfirmation} className="stack-col">
        {!abandon ? (
          <div className="field">
            <span>Qui a gagné ?</span>
            <div className="pill-toggle">
              <button
                type="button"
                className={`pill pill--sm ${vainqueurManuel === joueur1.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => {
                  setVainqueurManuel(joueur1.id);
                  setErreur(null);
                }}
              >
                {joueur1.nom}
              </button>
              <button
                type="button"
                className={`pill pill--sm ${vainqueurManuel === joueur2.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => {
                  setVainqueurManuel(joueur2.id);
                  setErreur(null);
                }}
              >
                {joueur2.nom}
              </button>
            </div>
          </div>
        ) : (
          <div className="field">
            <span>Qui a abandonné ?</span>
            <div className="pill-toggle">
              <button
                type="button"
                className={`pill pill--sm ${abandonParId === joueur1.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => {
                  setAbandonParId(joueur1.id);
                  setErreur(null);
                }}
              >
                {joueur1.nom}
              </button>
              <button
                type="button"
                className={`pill pill--sm ${abandonParId === joueur2.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => {
                  setAbandonParId(joueur2.id);
                  setErreur(null);
                }}
              >
                {joueur2.nom}
              </button>
            </div>
          </div>
        )}

        <label className="field-checkbox">
          <input
            type="checkbox"
            checked={abandon}
            disabled={scoreEstComplet}
            onChange={(e) => {
              setAbandon(e.target.checked);
              setAbandonParId(null);
              setErreur(null);
            }}
          />
          <span>Abandon en cours de match</span>
        </label>

        <div className="field">
          <span>Format de jeu</span>
          {formatJeuModifiable ? (
            <>
              <div className="pill-toggle">
                <button
                  type="button"
                  className={`pill pill--sm ${formatJeuSaisi === "deux_sets_gagnants" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => {
                    setFormatJeuSaisi("deux_sets_gagnants");
                    setErreur(null);
                  }}
                >
                  2 sets gagnants
                </button>
                <button
                  type="button"
                  className={`pill pill--sm ${formatJeuSaisi === "deux_sets_gagnants_super_tie_break" ? "pill--primary" : "pill--outline"}`}
                  onClick={() => {
                    setFormatJeuSaisi("deux_sets_gagnants_super_tie_break");
                    setErreur(null);
                  }}
                >
                  2 sets gagnants + super tie-break
                </button>
              </div>
              <p className="text-note">
                {formatJeuSaisi === "deux_sets_gagnants_super_tie_break"
                  ? "Le 3e set, si nécessaire, se joue en super tie-break (10 points, 2 points d'écart minimum)."
                  : "3e set classique en cas d'égalité 1 set partout."}{" "}
                Ce choix est figé pour ce match une fois le score enregistré.
              </p>
            </>
          ) : (
            // Format non modifiable ici (fixé par le tournoi, ou déjà choisi à
            // la 1ère saisie pour un match sans tournoi, cf. formatJeuModifiable
            // plus haut) — rappelé quand même pour que la saisie du score se
            // fasse en connaissance de cause. Le libellé "Format de jeu" est
            // déjà porté par le <span> ci-dessus, pas la peine de le répéter.
            <p className="text-note">
              {libelleFormatJeu(formatJeuSaisi)} — fixé pour {exceptionSuperTieBreak ? "ce tournoi" : "ce match"}.
            </p>
          )}
        </div>

        {exceptionSuperTieBreak && !abandon && (
          <div className="field">
            <label className="field-checkbox">
              <input
                type="checkbox"
                checked={superTieBreakCoche}
                onChange={(e) => {
                  setSuperTieBreakCoche(e.target.checked);
                  setErreur(null);
                }}
              />
              <span>3e set joué en super tie-break</span>
            </label>
            <p className="text-note">D&apos;un commun accord, à la place d&apos;un set classique.</p>
          </div>
        )}

        <label className="field">
          <span>
            {abandon ? "Score" : "Score du vainqueur"}
            <button
              type="button"
              ref={aideBoutonRef}
              className="help-bubble"
              aria-expanded={aideOuverte}
              aria-label="Aide sur le format du score"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                basculerAide();
              }}
            >
              ?
            </button>
          </span>
          <p className="text-note">
            {abandon
              ? "Score au moment de l'abandon."
              : vainqueur && perdant
                ? `Jeux de ${vainqueur.nom} d'abord, puis ceux de ${perdant.nom}.`
                : "Choisissez d'abord qui a gagné : le score se saisit de son point de vue."}
          </p>
          <input
            value={score}
            onChange={(e) => {
              const valeur = e.target.value;
              setScore(valeur);
              setErreur(null);
              // Le score vient de devenir complet pendant qu'"Abandon" était
              // coché : les deux sont incompatibles, on décoche.
              if (abandon && scoreErreur(valeur.trim(), formatPourValidation) === null) {
                setAbandon(false);
                setAbandonParId(null);
              }
            }}
            placeholder="ex. 6-4 3-6 7-5"
          />
        </label>

        {aideOuverte &&
          aideCoords &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              ref={aidePopoverRef}
              className="help-popover"
              role="tooltip"
              style={{ top: aideCoords.top, left: aideCoords.left }}
            >
              {scoreFormatHelp(formatPourValidation)}
            </div>,
            document.body
          )}

        <label className="field">
          <span>Date du match</span>
          <input
            type="date"
            value={dateJouee}
            max={aujourdHuiLocal()}
            onChange={(e) => {
              setDateJouee(e.target.value);
              setErreur(null);
            }}
          />
        </label>

        <label className="field">
          <span>Petit message (optionnel)</span>
          <textarea
            rows={2}
            maxLength={MESSAGE_SCORE_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Bon match !"
          />
          <span className="text-note" style={{ fontWeight: 500 }}>
            Joint à l&apos;email de notification. {message.length}/{MESSAGE_SCORE_MAX}
          </span>
        </label>

        {erreur && <p className="text-note field-error">{erreur}</p>}
        <button type="submit" className={buttonClassName} style={{ alignSelf: "flex-start" }}>
          {submitLabel}
        </button>
      </form>

      {confirmation &&
        vainqueur &&
        perdant &&
        createPortal(
          // Portail vers document.body plutôt qu'un rendu en place : .page a
          // une animation CSS sur `transform` (rise, cf. globals.css) qui,
          // même terminée, transforme .page en containing block pour ses
          // descendants position:fixed — sans portail, le backdrop se
          // limiterait à la hauteur de .page au lieu de couvrir tout le
          // viewport.
          <div className="modal-backdrop" onClick={() => setConfirmation(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <p className="modal-title">Confirmer le résultat</p>
              <p>
                Victoire de <strong>{vainqueur.nom}</strong> sur <strong>{perdant.nom}</strong>{" "}
                {abandon ? (
                  <>par abandon (<span className="score-nowrap">{scoreCanon}</span>)</>
                ) : (
                  <span className="score-nowrap">{scoreCanon}</span>
                )}
                {exceptionEnvoyee ? " — 3e set joué en super tie-break, d'un commun accord" : ""}
                {" — le "}
                {formatDate(dateJouee)}
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Annuler
                </button>
                <form action={action}>
                  {matchId ? <input type="hidden" name="match_id" value={matchId} /> : null}
                  <input type="hidden" name="score" value={scoreCanon} />
                  {exceptionEnvoyee && <input type="hidden" name="troisieme_set_super_tie_break" value="1" />}
                  <input type="hidden" name="vainqueur_id" value={vainqueur.id} />
                  <input type="hidden" name="date_jouee" value={dateJouee} />
                  {formatJeuModifiable && <input type="hidden" name="format_jeu" value={formatJeuSaisi} />}
                  {message.trim() && <input type="hidden" name="message" value={message.trim()} />}
                  {abandon && abandonParId && <input type="hidden" name="abandon_par_id" value={abandonParId} />}
                  {hiddenFields &&
                    Object.entries(hiddenFields).map(([name, value]) => (
                      <input key={name} type="hidden" name={name} value={value} />
                    ))}
                  <ConfirmSubmitButton label="Confirmer" />
                </form>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
