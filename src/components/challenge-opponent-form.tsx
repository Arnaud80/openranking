"use client";

import { useState } from "react";
import Link from "next/link";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";
import { RankingTable } from "@/components/ranking-table";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";
import { EMAIL_INVITE_MAX } from "@/lib/invite-email";
import type { LigneClassement } from "@/lib/classement";
import { RAYONS_KM, type RayonKm } from "@/lib/geo";

export function ChallengeOpponentForm({
  joueurs,
  proches,
  lignesProximite,
  ancreManquante,
  distanceIndisponible,
  envoyerDefi,
}: {
  joueurs: SearchableJoueur[];
  proches: SearchableJoueur[];
  lignesProximite: LigneClassement[];
  ancreManquante: boolean;
  distanceIndisponible: boolean;
  envoyerDefi: (formData: FormData) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [rayon, setRayon] = useState<RayonKm | null>(null);
  const parId = new Map<string, SearchableJoueur>();
  for (const joueur of joueurs) parId.set(joueur.userId, joueur);
  for (const joueur of proches) {
    const deja = parId.get(joueur.userId);
    parId.set(joueur.userId, deja ? { ...deja, ...joueur, pseudo: joueur.pseudo || deja.pseudo } : joueur);
  }
  const tous = [...parId.values()];
  const adversaire = parId.get(selected[0] ?? "");
  const emailSaisi = email.trim().length > 0;
  const peutEnvoyer = selected.length > 0 || emailSaisi;
  const dansLeRayon =
    rayon == null
      ? []
      : lignesProximite
          .filter((l) => l.distanceKm != null && l.distanceKm <= rayon)
          .map((l, i) => ({ ...l, rang: i + 1 }));
  const avecHistorique = dansLeRayon.some((l) => l.delta !== null);

  return (
    <form action={envoyerDefi} className="stack-col">
      <input type="hidden" name="opponent_id" value={selected[0] ?? ""} />
      <div className="field">
        <span>Joueurs à proximité</span>
        {ancreManquante ? (
          <p className="text-note">
            Indiquez votre club ou votre ville dans <Link href="/profile">Mon profil</Link> pour chercher un
            adversaire par distance.
          </p>
        ) : distanceIndisponible ? (
          <p className="text-note">La recherche par distance est indisponible pour le moment.</p>
        ) : (
          <>
            <div className="pill-toggle">
              {RAYONS_KM.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`pill pill--sm ${rayon === r ? "pill--primary" : "pill--outline"}`}
                  onClick={() => setRayon(rayon === r ? null : r)}
                >
                  {r} km
                </button>
              ))}
            </div>
            <p className="text-note">
              Distance approximative, à vol d&apos;oiseau. Du plus proche au plus loin.
            </p>
            {rayon != null && dansLeRayon.length === 0 && (
              <p className="text-note">Aucun joueur avec un lieu de jeu dans ce rayon.</p>
            )}
            {dansLeRayon.length > 0 && (
              <div className="distance-classement">
                <RankingTable
                  lignes={dansLeRayon}
                  hasHistory={avecHistorique}
                  selectedUserId={selected[0] ?? null}
                  onSelect={(userId) => setSelected([userId])}
                />
              </div>
            )}
          </>
        )}
      </div>
      <label className="field">
        <span>Ou chercher par nom</span>
        {tous.length === 0 ? (
          <p className="text-note">Aucun joueur Openranking disponible pour un défi pour le moment.</p>
        ) : (
          <PlayerSearchPicker joueurs={tous} selected={selected} onChange={setSelected} single />
        )}
      </label>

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
        <span>Message personnel (optionnel)</span>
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
