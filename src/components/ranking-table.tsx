import { formatDelta, formatElo } from "@/lib/format";
import { libelleDistance, libelleLieu } from "@/lib/geo";
import type { LigneClassement } from "@/lib/classement";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { Avatar } from "@/components/avatar";

/**
 * Corps du classement public (colonnes + lignes), partagé entre l'accueil
 * et la page /classement. Les colonnes Δ / mouvement sont masquées quand
 * aucun historique ELO n'existe (plutôt que d'afficher des zéros).
 *
 * `col-secondaire` marque les colonnes retirées sous 620px (Δ, K, Matchs) :
 * les six colonnes ne tiennent pas dans un écran de téléphone et le tableau
 * y était coupé au bord droit. La classe est portée à la fois par l'en-tête
 * et par la cellule correspondante, sinon l'un disparaîtrait sans l'autre et
 * les colonnes se décaleraient. Toute colonne ajoutée ici doit décider si
 * elle est essentielle (rang, joueur, ELO) ou secondaire.
 */
function LieuJoueur({ ligne, masquerDistance }: { ligne: LigneClassement; masquerDistance: boolean }) {
  const lieu = libelleLieu({ ancre: ligne.ancreGeo, club: ligne.club, commune: ligne.commune });
  const distance = masquerDistance ? null : libelleDistance(ligne.distanceKm);
  const texte = [lieu, distance].filter(Boolean).join(" · ");
  if (!texte) return null;
  return (
    <span className="player-club" title={distance ? "Distance approximative, à vol d'oiseau" : undefined}>
      {texte}
    </span>
  );
}

export function RankingTable({
  lignes,
  meUserId,
  hasHistory,
  selectedUserId,
  onSelect,
}: {
  lignes: LigneClassement[];
  meUserId?: string | null;
  hasHistory: boolean;
  /** Ligne choisie, par exemple l'adversaire d'un défi. */
  selectedUserId?: string | null;
  /** Clic sur la ligne, hors le lien du nom (celui-ci garde la carte de survol). */
  onSelect?: (userId: string) => void;
}) {
  const nodelta = hasHistory ? "" : " ranking-cols--nodelta";
  const nodeltaRow = hasHistory ? "" : " ranking-row--nodelta";

  return (
    <div className="ranking-scroll">
      <div className={`ranking-cols${nodelta}`}>
        <span>#</span>
        <span>Joueur</span>
        <span className="ta-r">ELO</span>
        {hasHistory && <span className="ta-r col-secondaire">Δ</span>}
        <span className="ta-r col-secondaire">K</span>
        <span className="ta-r col-secondaire">Matchs</span>
      </div>
      {lignes.map((l) => {
        const move =
          l.delta === null ? null : l.delta > 0 ? "▲" : l.delta < 0 ? "▼" : "＝";
        const dir = l.delta === null ? "flat" : l.delta > 0 ? "up" : l.delta < 0 ? "down" : "flat";
        const isMe = meUserId != null && l.userId === meUserId;
        const choisi = selectedUserId != null && l.userId === selectedUserId;
        return (
          <div
            key={l.profileId}
            className={`ranking-row${nodeltaRow}${isMe ? " ranking-row--me" : ""}${onSelect ? " ranking-row--choisir" : ""}${choisi ? " ranking-row--selected" : ""}`}
            onClick={
              onSelect
                ? (event) => {
                    const cible = event.target;
                    if (cible instanceof Element && cible.closest("a, button")) return;
                    onSelect(l.userId);
                  }
                : undefined
            }
          >
            <span className="rank-cell">
              {l.rang}
              {hasHistory && move && <span className={`rank-move rank-move--${dir}`}>{move}</span>}
            </span>
            <span className="player-cell">
              <Avatar url={l.avatarUrl} nom={l.nom} size={30} />
              <span>
                <PlayerHoverCard userId={l.userId}>
                  <span className="player-name">{l.nom}</span>
                </PlayerHoverCard>
                <LieuJoueur ligne={l} masquerDistance={isMe} />
              </span>
            </span>
            <span
              className="elo-cell ta-r"
              title={l.classementFederal ? `Classement fédéral : ${l.classementFederal}` : undefined}
            >
              {formatElo(l.elo)}
            </span>
            {hasHistory && (
              <span className={`delta-cell ta-r col-secondaire delta-cell--${dir}`}>
                {l.delta === null ? "—" : formatDelta(l.delta)}
              </span>
            )}
            <span className="cell-dim ta-r col-secondaire">{l.k}</span>
            <span className="cell-dim ta-r col-secondaire">{l.matchs}</span>
          </div>
        );
      })}
      {lignes.length === 0 && (
        <div className="ranking-row ranking-row--nodelta">
          <span />
          <span className="player-club">Aucun joueur classé pour le moment.</span>
        </div>
      )}
    </div>
  );
}
