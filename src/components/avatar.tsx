import Image from "next/image";
import { initiales } from "@/lib/format";
import { hoteOptimisable } from "@/lib/image-hosts.mjs";

/** Rendu circulaire commun à toutes les listes de joueurs : une photo si
 * `url` est renseignée, sinon les initiales comme avant cette fonctionnalité
 * (cf. AGENTS.md, "Photo de profil"). Réutilise les classes `.avatar`/
 * `.avatar--30/44/56` déjà définies dans globals.css — ne pas dupliquer ce
 * composant, l'utiliser partout où un `<span className="avatar ...">`
 * affichait des initiales. */
export function Avatar({
  url,
  nom,
  size = 30,
  accent = false,
  className = "",
}: {
  url?: string | null;
  nom: string;
  size?: 30 | 44 | 56;
  accent?: boolean;
  className?: string;
}) {
  const classes = ["avatar", `avatar--${size}`, accent && "avatar--accent", className].filter(Boolean).join(" ");
  return (
    <span className={classes}>
      {url ? <PhotoProfil url={url} taille={size} /> : initiales(nom)}
    </span>
  );
}

/**
 * Photo de profil distante. Les fichiers stockés font 512×512 (cf. AGENTS.md,
 * "Photo capture") alors qu'ils sont affichés entre 30 et 56 px : sans
 * optimisation, une page de classement télécharge des centaines de kilo-octets
 * pour des pastilles de 30 px. `next/image` les redimensionne et les sert en
 * format moderne.
 *
 * Repli sur un `<img>` brut si l'hôte n'est pas déclaré dans
 * `src/lib/image-hosts.mjs` : `next/image` échoue franchement sur un hôte
 * inconnu, et une photo issue d'une origine inattendue doit rester affichée
 * plutôt que disparaître.
 */
export function PhotoProfil({ url, taille }: { url: string; taille: number }) {
  if (!hoteOptimisable(url)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" />;
  }
  // Pas de prop `sizes` ici : elle ferait basculer next/image sur les largeurs
  // responsives (jusqu'à 3840 px) alors qu'il s'agit d'une image de taille fixe.
  // Sans elle, le srcset se limite au ×1 et au ×2 tirés de `imageSizes`
  // (next.config.mjs).
  return <Image src={url} alt="" width={taille} height={taille} />;
}
