import Link from "next/link";

/**
 * Bloc d'appel à l'action commun aux pages éditoriales du groupe (marketing).
 * Réutilise les classes existantes (.card--soft, .pill--accent) plutôt que
 * d'introduire un style dédié.
 */
export function CtaInscription({ texte }: { texte: string }) {
  return (
    <section className="card card--soft" style={{ marginTop: 40 }}>
      <h2 className="section-title section-title--sm" style={{ marginTop: 0 }}>
        Rejoindre Openranking
      </h2>
      <p>{texte}</p>
      <Link href="/signup" className="pill pill--accent" style={{ marginTop: 8, display: "inline-flex" }}>
        Créer un compte gratuit
      </Link>
    </section>
  );
}
