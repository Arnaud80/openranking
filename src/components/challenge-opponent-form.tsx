"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";
import { RankingTable } from "@/components/ranking-table";
import { FiltresClassement } from "@/components/filtres-classement";
import { PaginationClassement } from "@/components/pagination-classement";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";
import { EMAIL_INVITE_MAX } from "@/lib/invite-email";
import type { LigneClassement } from "@/lib/classement";
import type { RayonKm } from "@/lib/geo";
import type { SuggestionLieu } from "@/lib/suggestion-lieu";

export function ChallengeOpponentForm({
  joueurs,
  lignes,
  hasHistory,
  meUserId,
  afficherTable,
  ancreManquante,
  distanceIndisponible,
  listeVide,
  autour,
  lieu,
  titre,
  rayon,
  ville,
  clubId,
  clubNom,
  joueurId,
  joueurNom,
  page,
  suggerer,
  suggererJoueur,
  offset,
  total,
  taille,
  pageUneExplicite,
  retourPosition,
  indisponibles,
  envoyerDefi,
}: {
  joueurs: SearchableJoueur[];
  lignes: LigneClassement[];
  hasHistory: boolean;
  meUserId: string;
  afficherTable: boolean;
  ancreManquante: boolean;
  distanceIndisponible: boolean;
  listeVide: boolean;
  autour: boolean;
  lieu: boolean;
  titre: string;
  rayon: RayonKm | null;
  ville: string | null;
  clubId: string | null;
  clubNom: string | null;
  joueurId: string | null;
  joueurNom: string | null;
  /** `?page=` tel qu'il est dans l'URL, vide quand la vue centre le joueur. */
  page: string;
  suggerer: (prefixe: string) => Promise<SuggestionLieu[]>;
  suggererJoueur: (prefixe: string) => Promise<SuggestionLieu[]>;
  offset: number;
  total: number;
  taille: number;
  pageUneExplicite: boolean;
  retourPosition: string | null;
  indisponibles: { userId: string; raison: string }[];
  envoyerDefi: (formData: FormData) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [blocage, setBlocage] = useState<string | null>(null);
  const rechercheAdversaireId = useId();
  const raisons = new Map(indisponibles.map((ligne) => [ligne.userId, ligne.raison]));
  const parId = new Map<string, SearchableJoueur>();
  for (const joueur of joueurs) parId.set(joueur.userId, joueur);
  for (const ligne of lignes) {
    if (ligne.userId === meUserId || raisons.has(ligne.userId) || parId.has(ligne.userId)) continue;
    parId.set(ligne.userId, {
      userId: ligne.userId,
      nom: ligne.nom,
      elo: ligne.elo,
      classementFederal: ligne.classementFederal,
      sexe: ligne.sexe,
      avatarUrl: ligne.avatarUrl,
      distanceKm: ligne.distanceKm,
    });
  }
  const tous = [...parId.values()];
  const adversaire = parId.get(selected[0] ?? "");
  const emailSaisi = email.trim().length > 0;
  const peutEnvoyer = selected.length > 0 || emailSaisi;

  function choisir(userId: string) {
    const raison = raisons.get(userId);
    if (raison) {
      setSelected([]);
      setBlocage(raison);
      return;
    }
    setBlocage(null);
    setSelected([userId]);
  }

  return (
    <form action={envoyerDefi} className="stack-col">
      <input type="hidden" name="opponent_id" value={selected[0] ?? ""} />
      <input type="hidden" name="filtre_rayon" value={rayon ?? ""} />
      <input type="hidden" name="filtre_ville" value={ville ?? ""} />
      <input type="hidden" name="filtre_club" value={clubId ?? ""} />
      <input type="hidden" name="filtre_joueur" value={joueurId ?? ""} />
      <input type="hidden" name="filtre_page" value={page} />
      <div className="stack-col">
        <h2 className="section-title">{titre}</h2>
        <FiltresClassement
          base="/challenges/new"
          rayon={rayon}
          ville={ville}
          clubId={clubId}
          clubNom={clubNom}
          joueurId={joueurId}
          joueurNom={joueurNom}
          connecte
          suggerer={suggerer}
          suggererJoueur={suggererJoueur}
        />
        {ancreManquante && (
          <p className="text-note">
            Indiquez votre club ou votre ville dans <Link href="/profile">Mon profil</Link> pour voir les
            joueurs autour de vous.
          </p>
        )}
        {distanceIndisponible && (
          <p className="text-note">Impossible de charger les joueurs autour de vous pour le moment.</p>
        )}
        {listeVide && (
          <p className="text-note">
            {autour && !lieu
              ? "Aucun joueur avec un lieu de jeu dans ce rayon. Élargissez la distance, ou attendez que d'autres joueurs renseignent le leur."
              : "Aucun joueur ne correspond à ces filtres."}
          </p>
        )}
        {afficherTable && (
          <div className="distance-classement">
            <RankingTable
              lignes={lignes}
              meUserId={meUserId}
              hasHistory={hasHistory}
              selectedUserId={selected[0] ?? null}
              onSelect={choisir}
            />
            <PaginationClassement
              offset={offset}
              total={total}
              taille={taille}
              base="/challenges/new"
              rayon={rayon}
              ville={ville}
              club={clubId}
              joueur={joueurId}
              pageUneExplicite={pageUneExplicite}
              retourPosition={retourPosition}
            />
          </div>
        )}
        {blocage && <p className="text-note">{blocage}</p>}
        {afficherTable && lignes.length > 0 && !blocage && (
          <p className="text-note">Un clic sur une ligne, ou Tab puis Entrée, choisit l&apos;adversaire. Le lien du nom ouvre sa fiche.</p>
        )}
      </div>
      <div className="field">
        <label htmlFor={rechercheAdversaireId}>Ou chercher par nom</label>
        {tous.length === 0 ? (
          <p className="text-note">Aucun joueur Openranking disponible pour un défi pour le moment.</p>
        ) : (
          <PlayerSearchPicker
            joueurs={tous}
            selected={selected}
            onChange={(ids) => {
              setBlocage(null);
              setSelected(ids);
            }}
            inputId={rechercheAdversaireId}
            single
          />
        )}
      </div>

      <div className="list-heading">Ou inviter quelqu&apos;un qui n&apos;est pas encore inscrit</div>
      <label className="field">
        <span>Email</span>
        <input
          type="email"
          name="invite_email"
          value={email}
          maxLength={EMAIL_INVITE_MAX}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="joueur@example.com"
          autoComplete="off"
        />
        <span className="text-note">
          Openranking lui envoie un lien pour créer son compte. S&apos;il est déjà inscrit, le défi
          lui est envoyé directement.
        </span>
      </label>

      <label className="field">
        <span>Message personnel (facultatif)</span>
        <textarea
          name="message"
          rows={3}
          maxLength={MESSAGE_DEFI_MAX}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Dispo samedi matin au club ?"
        />
        <span className="text-note" style={{ fontWeight: 500 }}>
          Joint à l&apos;email de notification et affiché avec le défi. {message.length}/{MESSAGE_DEFI_MAX}
        </span>
      </label>

      <div className="field-row" style={{ alignItems: "center" }}>
        <button className="cta cta--primary" type="submit" name="canal" value="envoyer" disabled={!peutEnvoyer}>
          {adversaire ? `Envoyer le défi à ${adversaire.nom}` : emailSaisi ? "Envoyer l'invitation" : "Envoyer le défi"}
        </button>
        <button className="pill pill--outline" type="submit" name="canal" value="lien">
          Créer un lien à partager
        </button>
      </div>
      <p className="text-note">
        Le lien est à usage unique : la première personne qui crée un compte (ou se connecte) via ce
        lien devient l&apos;adversaire. Expire après 7 jours.
      </p>
    </form>
  );
}
