"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { enregistrerAbonnementPush, retirerAbonnementPush } from "@/lib/push-actions";
import { affichageNotifications, type PermissionNotification } from "@/lib/notifications-affichage";

type Props = {
  variante: "bandeau" | "profil";
  /** Clé publique du serveur de notifications. Vide : le bouton reste masqué. */
  clePublique: string;
  connecte: boolean;
};

type EvenementInstallation = Event & { prompt: () => Promise<void> };

const CLE_INSTALL = "openranking-install-dismissed";
const CLE_PUSH = "openranking-push-dismissed";

function estIos(): boolean {
  const ua = navigator.userAgent;
  const iPad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iPhone|iPad|iPod/.test(ua) || iPad;
}

function estInstalle(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

function permissionNavigateur(): PermissionNotification {
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

function cleVersOctets(cle: string): Uint8Array {
  const padded = cle + "=".repeat((4 - (cle.length % 4)) % 4);
  const brut = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

function texteInstallation(variante: "bandeau" | "profil", ios: boolean, peutInstaller: boolean, exiger: boolean): string {
  if (ios) {
    return "Sur iPhone ou iPad : touchez Partager, puis « Sur l’écran d’accueil ».";
  }
  if (variante === "profil" && !exiger) {
    return peutInstaller
      ? "Vous pouvez aussi ajouter Openranking à l’écran d’accueil : l’icône ouvre le site comme une application."
      : "Vous pouvez aussi l’installer depuis le menu du navigateur (« Installer l’application » ou « Ajouter à l’écran d’accueil »).";
  }
  return peutInstaller
    ? "Ajoutez Openranking à l’écran d’accueil : l’icône ouvre le site comme une application."
    : "Dans le menu du navigateur, choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».";
}

function texteNotifications(permission: PermissionNotification, exiger: boolean, abonne: boolean): string {
  if (permission === "denied") return "Les notifications sont bloquées dans les réglages du navigateur.";
  if (exiger) {
    return "Ajoutez d’abord l’icône à l’écran d’accueil, ouvrez Openranking depuis cette icône, puis activez les notifications.";
  }
  if (abonne) return "Les notifications sont activées sur ce navigateur.";
  return "Activez les notifications de ce navigateur pour être prévenu d’un défi ou d’un score à valider.";
}

export function InstallerApplication({ variante, clePublique, connecte }: Props) {
  const chemin = usePathname() || "/";
  const installation = useRef<EvenementInstallation | null>(null);
  const [pret, setPret] = useState(false);
  const [ios, setIos] = useState(false);
  const [installe, setInstalle] = useState(false);
  const [peutInstaller, setPeutInstaller] = useState(false);
  const [permission, setPermission] = useState<PermissionNotification>("default");
  const [abonne, setAbonne] = useState(false);
  const [installMasque, setInstallMasque] = useState(false);
  const [pushMasque, setPushMasque] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    setIos(estIos());
    setInstalle(estInstalle());
    setInstallMasque(localStorage.getItem(CLE_INSTALL) === "1");
    setPushMasque(localStorage.getItem(CLE_PUSH) === "1");
    setPermission(permissionNavigateur());
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").then(async (reg) => {
        const sub = await reg.pushManager.getSubscription();
        setAbonne(!!sub);
      }).catch(() => {});
    }
    const onPrompt = (event: Event) => {
      event.preventDefault();
      installation.current = event as EvenementInstallation;
      setPeutInstaller(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    setPret(true);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  async function installer() {
    const event = installation.current;
    if (!event) return;
    await event.prompt();
    installation.current = null;
    setPeutInstaller(false);
  }

  function plusTard(cle: string, poser: (v: boolean) => void) {
    localStorage.setItem(cle, "1");
    poser(true);
  }

  async function activer() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !clePublique) return;
    setEnCours(true);
    setErreur(null);
    try {
      const accord = await Notification.requestPermission();
      setPermission(accord);
      if (accord !== "granted") return;
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: cleVersOctets(clePublique),
        });
      }
      const json = sub.toJSON();
      const resultat = await enregistrerAbonnementPush({
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      setAbonne(true);
      await reg.showNotification("Openranking", {
        body: "Les notifications sont activées sur cet appareil.",
        icon: "/brand/icon-192.png",
      });
    } catch {
      setErreur("Impossible d'activer les notifications sur cet appareil.");
    } finally {
      setEnCours(false);
    }
  }

  async function desactiver() {
    if (!("serviceWorker" in navigator)) return;
    setEnCours(true);
    setErreur(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const resultat = await retirerAbonnementPush(sub.endpoint);
        if (!resultat.ok) {
          setErreur(resultat.erreur);
          return;
        }
        await sub.unsubscribe();
      }
      setAbonne(false);
    } catch {
      setErreur("Impossible de retirer les notifications de cet appareil.");
    } finally {
      setEnCours(false);
    }
  }

  if (!pret) {
    if (variante === "bandeau") return null;
    return <p className="text-note">Préparation…</p>;
  }

  const affichage = affichageNotifications({
    ios,
    installe,
    connecte,
    permission,
    abonne,
    clePresente: clePublique !== "",
    installMasque,
    pushMasque,
  });

  const blocInstall = (
    <>
      <p>{texteInstallation(variante, ios, peutInstaller, affichage.exigerEcranAccueil)}</p>
      <div className="install-actions">
        {peutInstaller && (
          <button type="button" className="pill pill--primary pill--sm" onClick={installer}>
            Installer
          </button>
        )}
        {variante === "bandeau" && (
          <button type="button" className="pill pill--outline pill--sm" onClick={() => plusTard(CLE_INSTALL, setInstallMasque)}>
            Plus tard
          </button>
        )}
      </div>
    </>
  );

  const blocPush = (
    <>
      <p>{texteNotifications(permission, affichage.exigerEcranAccueil, abonne)}</p>
      <div className="install-actions">
        {affichage.montrerBoutonActivation && (
          <button type="button" className="pill pill--primary pill--sm" onClick={activer} disabled={enCours}>
            Activer les notifications
          </button>
        )}
        {abonne && (
          <button type="button" className="pill pill--outline pill--sm" onClick={desactiver} disabled={enCours}>
            Désactiver
          </button>
        )}
        {!connecte && affichage.notificationsPossibles && (
          <Link href={`/login?next=${encodeURIComponent(chemin)}`} className="pill pill--primary pill--sm">
            Se connecter
          </Link>
        )}
        {variante === "bandeau" && affichage.montrerBoutonActivation && (
          <button type="button" className="pill pill--outline pill--sm" onClick={() => plusTard(CLE_PUSH, setPushMasque)}>
            Plus tard
          </button>
        )}
      </div>
      {erreur && <p className="text-note">{erreur}</p>}
    </>
  );

  if (variante === "bandeau") {
    if (!affichage.montrerBandeauNotifications && !affichage.montrerBandeauInstallation) return null;
    return (
      <>
        {affichage.montrerBandeauNotifications && (
          <div className="install-banner install-banner--notifications" role="region" aria-label="Notifications">
            {blocPush}
          </div>
        )}
        {affichage.montrerBandeauInstallation && (
          <div className="install-banner" role="region" aria-label="Ajouter à l'écran d'accueil">
            {blocInstall}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="phone-app">
      {affichage.exigerEcranAccueil ? (
        <>
          {blocInstall}
          {clePublique !== "" && blocPush}
        </>
      ) : (
        <>
          {clePublique !== "" && blocPush}
          {!installe && blocInstall}
          {installe && <p>Openranking est sur l’écran d’accueil de cet appareil.</p>}
        </>
      )}
    </div>
  );
}
