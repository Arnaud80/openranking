"use client";

import { useCallback, useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "./avatar";
import type { SaveResult } from "./profile-status";

const TAILLE_MAX_FICHIER = 8 * 1024 * 1024; // 8 Mo, rejeté avant même de charger l'image dans le cropper
const TAILLE_EXPORT = 512; // l'image recadrée est toujours réduite à 512×512 avant l'envoi — garantit qu'on n'enregistre jamais une photo volumineuse

function chargerImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("Image illisible.")));
    image.src = src;
  });
}

async function recadrerEnBlob(imageSrc: string, zone: Area): Promise<Blob> {
  const image = await chargerImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = TAILLE_EXPORT;
  canvas.height = TAILLE_EXPORT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Recadrage impossible.");
  ctx.drawImage(image, zone.x, zone.y, zone.width, zone.height, 0, 0, TAILLE_EXPORT, TAILLE_EXPORT);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Recadrage impossible."))), "image/jpeg", 0.85);
  });
}

/** Upload + recadrage circulaire de la photo de profil, et resynchronisation
 * depuis un tiers OAuth lié (Google, Facebook ou X) — cf. AGENTS.md "Photo de
 * profil". Action déclenchée explicitement (bouton "Valider"), pas
 * d'autosave : même logique que ChangePasswordForm, un envoi de fichier
 * n'a pas sa place dans le pattern debounce du reste de /profile. */
export function AvatarUploadCard({
  userId,
  nom,
  avatarUrlInitial,
  identitesAvecPhoto,
  enregistrerPhoto,
  synchroniserPhotoDepuisTiers,
}: {
  userId: string;
  nom: string;
  avatarUrlInitial: string | null;
  identitesAvecPhoto: { provider: string; libelle: string }[];
  enregistrerPhoto: (url: string) => Promise<SaveResult>;
  synchroniserPhotoDepuisTiers: (provider: string) => Promise<SaveResult>;
}) {
  const supabase = createClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState(avatarUrlInitial);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [zoneRecadree, setZoneRecadree] = useState<Area | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const onCropComplete = useCallback((_zoneAffichee: Area, zone: Area) => setZoneRecadree(zone), []);

  function choisirFichier(e: React.ChangeEvent<HTMLInputElement>) {
    const fichier = e.target.files?.[0];
    e.target.value = "";
    if (!fichier) return;
    setErreur(null);
    if (fichier.size > TAILLE_MAX_FICHIER) {
      setErreur("Cette image est trop volumineuse (8 Mo maximum).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImageSrc(reader.result as string);
    reader.readAsDataURL(fichier);
  }

  async function validerRecadrage() {
    if (!imageSrc || !zoneRecadree) return;
    setEnCours(true);
    setErreur(null);
    try {
      const blob = await recadrerEnBlob(imageSrc, zoneRecadree);
      const chemin = `${userId}/avatar.jpg`;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(chemin, blob, { upsert: true, contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("avatars").getPublicUrl(chemin);
      const url = `${data.publicUrl}?v=${Date.now()}`;

      const result = await enregistrerPhoto(url);
      if (!result.ok) {
        setErreur(result.erreur);
        return;
      }
      setAvatarUrl(url);
      setImageSrc(null);
    } catch {
      setErreur("Impossible d'enregistrer la photo.");
    } finally {
      setEnCours(false);
    }
  }

  async function utiliserPhotoTiers(provider: string) {
    setErreur(null);
    setEnCours(true);
    try {
      const result = await synchroniserPhotoDepuisTiers(provider);
      if (!result.ok) {
        setErreur(result.erreur);
        return;
      }
      // Le composant ne connaît pas la nouvelle URL tant que la page ne s'est
      // pas rechargée — un rafraîchissement complet est le plus simple ici,
      // cette action reste rare comparée à l'autosave du reste de /profile.
      window.location.reload();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Photo de profil</h2>
      </div>

      {imageSrc ? (
        <div className="stack-col" style={{ marginTop: 8 }}>
          <div style={{ position: "relative", width: "100%", height: 280, background: "#111", borderRadius: 8 }}>
            <Cropper
              image={imageSrc}
              crop={crop}
              zoom={zoom}
              aspect={1}
              cropShape="round"
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={onCropComplete}
            />
          </div>
          <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="pill pill--primary" onClick={validerRecadrage} disabled={enCours}>
              {enCours ? "Enregistrement…" : "Valider"}
            </button>
            <button
              type="button"
              className="pill pill--outline"
              onClick={() => setImageSrc(null)}
              disabled={enCours}
            >
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 8 }}>
          <Avatar url={avatarUrl} nom={nom} size={56} accent />
          <div className="stack-col" style={{ gap: 8 }}>
            <button type="button" className="pill pill--outline pill--sm" onClick={() => inputRef.current?.click()}>
              {avatarUrl ? "Changer la photo" : "Ajouter une photo"}
            </button>
            {identitesAvecPhoto.map((i) => (
              <button
                key={i.provider}
                type="button"
                className="pill pill--outline pill--sm"
                onClick={() => utiliserPhotoTiers(i.provider)}
                disabled={enCours}
              >
                Utiliser ma photo {i.libelle}
              </button>
            ))}
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={choisirFichier}
      />
      {erreur && (
        <p className="text-note" style={{ color: "var(--down)", marginTop: 8 }}>
          {erreur}
        </p>
      )}
    </>
  );
}
