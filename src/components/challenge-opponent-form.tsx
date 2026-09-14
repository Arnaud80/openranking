"use client";

import { useState } from "react";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";
import { EMAIL_INVITE_MAX } from "@/lib/invite-email";

export function ChallengeOpponentForm({
  joueurs,
  envoyerDefi,
}: {
  joueurs: SearchableJoueur[];
  envoyerDefi: (formData: FormData) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const adversaire = joueurs.find((j) => j.userId === selected[0]);
  const emailSaisi = email.trim().length > 0;
  const peutEnvoyer = selected.length > 0 || emailSaisi;

  return (
    <form action={envoyerDefi} className="stack-col">
      <input type="hidden" name="opponent_id" value={selected[0] ?? ""} />
      <label className="field">
        <span>Choisir un adversaire inscrit</span>
        {joueurs.length === 0 ? (
          <p className="text-note">Aucun joueur Openranking disponible pour un défi pour le moment.</p>
        ) : (
          <PlayerSearchPicker joueurs={joueurs} selected={selected} onChange={setSelected} single />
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
