import { initiales } from "@/lib/format";

/** Rendu circulaire commun à toutes les listes de joueurs : une photo si
 * `url` est renseignée, sinon les initiales comme avant cette fonctionnalité
 * (cf. CLAUDE.md, "Photo de profil"). Réutilise les classes `.avatar`/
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
      {url ? <img src={url} alt="" /> : initiales(nom)}
    </span>
  );
}
