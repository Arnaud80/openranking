"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  analyserUserAgent,
  LIBELLES_TYPE_CONTACT,
  MAX_IMAGES,
  MAX_TAILLE_DATAURL,
  TYPES_CONTACT,
  TYPES_CONTACT_CONNECTES,
  validerDemandeContact,
  type DemandeContact,
  type ImageJointe,
  type TypeContact,
} from "@/lib/contact";

const TAILLE_MAX_FICHIER = 8 * 1024 * 1024; // même borne que l'avatar, rejet avant chargement
const COTE_MAX_IMAGE = 1600; // une capture d'écran est réduite avant l'envoi (pièce jointe email)

const NOTES_REMERCIEMENT: Partial<Record<TypeContact, string>> = {
  bug: "Merci de nous aider à améliorer Openranking ! Chaque signalement compte.",
  feedback: "Merci pour votre retour, il nous aide à faire évoluer Openranking.",
};

const MESSAGES_SUCCES: Record<TypeContact, string> = {
  bug: "Merci, votre signalement a bien été transmis. Nous vous répondrons si nous avons besoin de précisions.",
  feedback: "Merci, votre retour a bien été transmis à l'équipe.",
  partenariat: "Votre demande de partenariat a bien été envoyée. Nous vous répondrons par email.",
  autre: "Votre message a bien été envoyé. Nous vous répondrons par email.",
};

/** Redimensionne un fichier image et le ré-encode en JPEG compact — même
 * recette canvas que l'avatar (avatar-upload-card.tsx), sans recadrage. */
async function fichierEnDataUrl(fichier: File): Promise<string> {
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Fichier illisible."));
    reader.readAsDataURL(fichier);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.addEventListener("load", () => resolve(img));
    img.addEventListener("error", () => reject(new Error("Image illisible.")));
    img.src = source;
  });
  const ratio = Math.min(1, COTE_MAX_IMAGE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Traitement de l'image impossible.");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function ContactForm({
  action,
  connecte,
  identite,
  pageInitiale,
  tRendu,
}: {
  action: (demande: DemandeContact) => Promise<{ ok: true } | { ok: false; erreurs: string[] }>;
  connecte: boolean;
  identite: { prenom: string; nom: string; email: string } | null;
  pageInitiale: string;
  tRendu: number;
}) {
  const inputFichierRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<TypeContact>("bug");
  const [messages, setMessages] = useState<Record<TypeContact, string>>({
    bug: "",
    feedback: "",
    partenariat: "",
    autre: "",
  });
  const [prenom, setPrenom] = useState(identite?.prenom ?? "");
  const [nom, setNom] = useState(identite?.nom ?? "");
  const [societe, setSociete] = useState("");
  const [email, setEmail] = useState(identite?.email ?? "");
  const [os, setOs] = useState("");
  const [navigateur, setNavigateur] = useState("");
  const [page, setPage] = useState(pageInitiale);
  const [images, setImages] = useState<ImageJointe[]>([]);
  const [siteWeb, setSiteWeb] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<TypeContact | null>(null);

  // Pré-remplissage best-effort du formulaire de bug : OS/navigateur depuis le
  // user-agent, page concernée depuis le referrer interne — tout reste éditable.
  useEffect(() => {
    const detecte = analyserUserAgent(navigator.userAgent);
    setOs((actuel) => actuel || detecte.os);
    setNavigateur((actuel) => actuel || detecte.navigateur);
    if (!pageInitiale && document.referrer) {
      try {
        const ref = new URL(document.referrer);
        if (ref.origin === window.location.origin && ref.pathname !== "/contact") {
          setPage((actuelle) => actuelle || ref.pathname);
        }
      } catch {
        // referrer illisible : champ laissé vide
      }
    }
  }, [pageInitiale]);

  async function ajouterFichier(fichier: File) {
    if (images.length >= MAX_IMAGES) {
      setErrors([`${MAX_IMAGES} captures d'écran maximum.`]);
      return;
    }
    if (fichier.size > TAILLE_MAX_FICHIER) {
      setErrors(["Cette image est trop volumineuse (8 Mo maximum)."]);
      return;
    }
    try {
      const dataUrl = await fichierEnDataUrl(fichier);
      if (dataUrl.length > MAX_TAILLE_DATAURL) {
        setErrors(["Cette image reste trop volumineuse après compression."]);
        return;
      }
      setErrors([]);
      setImages((actuelles) => [...actuelles, { nom: fichier.name || "capture", dataUrl }]);
    } catch {
      setErrors(["Impossible de lire cette image."]);
    }
  }

  function choisirFichiers(e: React.ChangeEvent<HTMLInputElement>) {
    const fichiers = Array.from(e.target.files ?? []);
    e.target.value = "";
    fichiers.forEach((f) => void ajouterFichier(f));
  }

  function collerImage(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData.items).filter(
      (item) => item.kind === "file" && item.type.startsWith("image/")
    );
    if (items.length === 0) return;
    e.preventDefault();
    items.forEach((item) => {
      const fichier = item.getAsFile();
      if (fichier) void ajouterFichier(fichier);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);

    const demande: DemandeContact = {
      type,
      message: messages[type],
      siteWeb,
      t: tRendu,
      ...(type === "bug" ? { os, navigateur, page, images } : {}),
      ...(type === "partenariat" || type === "autre"
        ? {
            prenom: prenom.trim(),
            nom: nom.trim(),
            email: email.trim(),
            ...(type === "partenariat" ? { societe: societe.trim() } : {}),
          }
        : {}),
    };

    const erreursClient = validerDemandeContact(demande, connecte);
    if (erreursClient.length > 0) {
      setErrors(erreursClient);
      return;
    }

    setLoading(true);
    try {
      const result = await action(demande);
      if (!result.ok) {
        setErrors(result.erreurs);
        return;
      }
      setSuccess(type);
    } catch {
      setErrors(["L'envoi a échoué. Réessayez ou écrivez directement à contact@openranking.fr."]);
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <div className="card card--soft">
        <h2 className="section-title section-title--sm">Message envoyé</h2>
        <p style={{ marginBottom: 0 }}>{MESSAGES_SUCCES[success]}</p>
      </div>
    );
  }

  const reserveConnectes = TYPES_CONTACT_CONNECTES.includes(type) && !connecte;
  const note = NOTES_REMERCIEMENT[type];

  return (
    <div className="stack-col">
      <div className="pill-toggle">
        {TYPES_CONTACT.map((valeur) => (
          <button
            key={valeur}
            type="button"
            className={`pill pill--sm ${type === valeur ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setType(valeur);
              setErrors([]);
            }}
          >
            {LIBELLES_TYPE_CONTACT[valeur]}
          </button>
        ))}
      </div>

      {reserveConnectes ? (
        <div className="card card--soft">
          <h2 className="section-title section-title--sm">Réservé aux joueurs connectés</h2>
          <p>
            Connectez-vous pour {type === "bug" ? "signaler un bug" : "nous faire un retour"} — cela
            nous permet de vous recontacter si besoin.
          </p>
          <p style={{ marginBottom: 0 }}>
            <Link className="pill pill--primary pill--sm" href="/login?next=%2Fcontact">
              Se connecter
            </Link>
          </p>
        </div>
      ) : (
        <form className="card stack-col" onSubmit={handleSubmit}>
          {note && (
            <p className="text-note" style={{ margin: 0 }}>
              <strong>{note}</strong>
            </p>
          )}

          {type === "bug" && (
            <>
              <div className="field-row">
                <label className="field">
                  <span>Système d&apos;exploitation</span>
                  <input type="text" value={os} onChange={(e) => setOs(e.target.value)} />
                </label>
                <label className="field">
                  <span>Navigateur</span>
                  <input
                    type="text"
                    value={navigateur}
                    onChange={(e) => setNavigateur(e.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                <span>Page concernée</span>
                <input
                  type="text"
                  placeholder="/classement"
                  value={page}
                  onChange={(e) => setPage(e.target.value)}
                />
              </label>
              <p className="text-note" style={{ margin: "-6px 0 0" }}>
                Ces champs sont pré-remplis automatiquement — vérifiez-les et corrigez si besoin.
              </p>
            </>
          )}

          {(type === "partenariat" || type === "autre") && (
            <>
              <div className="field-row">
                <label className="field">
                  <span>Prénom</span>
                  <input type="text" value={prenom} onChange={(e) => setPrenom(e.target.value)} />
                </label>
                <label className="field">
                  <span>Nom</span>
                  <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} />
                </label>
              </div>
              {type === "partenariat" && (
                <label className="field">
                  <span>Société</span>
                  <input type="text" value={societe} onChange={(e) => setSociete(e.target.value)} />
                </label>
              )}
              <label className="field">
                <span>Email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
            </>
          )}

          <label className="field">
            <span>
              {type === "bug" ? "Description" : type === "feedback" ? "Votre retour" : "Votre message"}
            </span>
            <textarea
              rows={6}
              value={messages[type]}
              onChange={(e) => setMessages({ ...messages, [type]: e.target.value })}
              onPaste={type === "bug" ? collerImage : undefined}
              placeholder={
                type === "bug"
                  ? "Décrivez le problème rencontré… vous pouvez coller une capture d'écran directement ici (Ctrl+V)."
                  : type === "feedback"
                    ? "Une idée, une suggestion, quelque chose qui vous plaît ou vous gêne…"
                    : "Votre message…"
              }
            />
          </label>

          {type === "bug" && (
            <div className="contact-thumbs">
              {images.map((image, i) => (
                <span key={`${image.nom}-${i}`} className="contact-thumb">
                  {/* eslint-disable-next-line @next/next/no-img-element -- dataURL local, pas une URL distante optimisable par next/image */}
                  <img src={image.dataUrl} alt={image.nom} />
                  <button
                    type="button"
                    aria-label={`Retirer ${image.nom}`}
                    onClick={() => setImages(images.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </span>
              ))}
              {images.length < MAX_IMAGES && (
                <button
                  type="button"
                  className="pill pill--outline pill--sm"
                  onClick={() => inputFichierRef.current?.click()}
                >
                  + Ajouter une capture d&apos;écran
                </button>
              )}
              <input
                ref={inputFichierRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                hidden
                onChange={choisirFichiers}
              />
            </div>
          )}

          {/* Honeypot anti-spam : invisible pour un humain (hors écran, hors
              tabulation), rempli par les bots génériques. Pas de display:none,
              que certains bots détectent. */}
          <div className="hp-field" aria-hidden="true">
            <label>
              Site web
              <input
                type="text"
                name="site_web"
                tabIndex={-1}
                autoComplete="off"
                value={siteWeb}
                onChange={(e) => setSiteWeb(e.target.value)}
              />
            </label>
          </div>

          {errors.length > 0 && (
            <ul className="field-error" style={{ margin: 0, paddingLeft: "1.2rem" }}>
              {errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          )}

          <div>
            <button className={`pill pill--accent${loading ? " pill--loading" : ""}`} type="submit" disabled={loading} aria-busy={loading}>
              {loading && <span className="spinner" aria-hidden="true" />}
              {loading ? "Envoi en cours…" : "Envoyer"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
