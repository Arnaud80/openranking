/**
 * Données structurées schema.org. Rendu côté serveur dans le HTML, donc lu par
 * les moteurs sans exécution de JavaScript.
 *
 * `JSON.stringify` est passé tel quel à `dangerouslySetInnerHTML` : les données
 * viennent toujours de la base (nom de joueur, de tournoi…), jamais d'une
 * saisie non contrôlée, et on échappe `<` pour empêcher une valeur contenant
 * `</script>` de refermer la balise.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
