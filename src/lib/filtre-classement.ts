import { createClient } from "@/lib/supabase/server";
import { prefixeFiltre } from "@/lib/geo";
import {
  ordonnerSuggestionsLieu,
  type SuggestionLieu,
} from "@/lib/suggestion-lieu";

export type { SuggestionLieu };

/**
 * Villes et clubs déjà présents dans le classement, dès le premier caractère.
 * Une recherche vide ou illisible ne renvoie rien. Une erreur de lecture non plus :
 * le champ reste utilisable, la liste est simplement vide.
 */
export async function suggererFiltreClassement(prefixe: string): Promise<SuggestionLieu[]> {
  const net = prefixeFiltre(prefixe);
  if (!net) return [];

  const supabase = await createClient();
  const [communes, clubs] = await Promise.all([
    supabase.rpc("suggerer_filtre_classement", { p_kind: "commune", p_prefix: net }),
    supabase.rpc("suggerer_filtre_classement", { p_kind: "club", p_prefix: net }),
  ]);

  const lignes: SuggestionLieu[] = [];
  if (!communes.error && Array.isArray(communes.data)) {
    for (const row of communes.data) {
      const libelle = libelleDe(row);
      if (libelle) lignes.push({ kind: "commune", id: null, libelle });
    }
  }
  if (!clubs.error && Array.isArray(clubs.data)) {
    for (const row of clubs.data) {
      const libelle = libelleDe(row);
      const id = idDe(row);
      if (libelle && id) lignes.push({ kind: "club", id, libelle });
    }
  }
  return ordonnerSuggestionsLieu(net, lignes);
}

function libelleDe(row: unknown): string {
  if (!row || typeof row !== "object" || !("libelle" in row) || typeof row.libelle !== "string") return "";
  return row.libelle.trim();
}

function idDe(row: unknown): string | null {
  if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string") return null;
  return row.id;
}
