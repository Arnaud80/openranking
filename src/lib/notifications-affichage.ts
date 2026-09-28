export type PermissionNotification = "default" | "granted" | "denied" | "unsupported";

export type ContexteNotifications = {
  ios: boolean;
  installe: boolean;
  connecte: boolean;
  permission: PermissionNotification;
  abonne: boolean;
  clePresente: boolean;
  installMasque: boolean;
  pushMasque: boolean;
};

export type AffichageNotifications = {
  /** iPhone ou iPad hors icône d'écran d'accueil : le navigateur refuse l'abonnement. */
  exigerEcranAccueil: boolean;
  notificationsPossibles: boolean;
  montrerBoutonActivation: boolean;
  /** Bandeau sous l'en-tête. « Plus tard » le masque, pas le bouton du profil. */
  montrerBandeauNotifications: boolean;
  /** Bandeau d'installation, masqué en CSS au-dessus de 900 px. */
  montrerBandeauInstallation: boolean;
};

/**
 * Décide quelles offres montrer. L'abonnement Web Push marche dans un onglet
 * d'ordinateur ou d'Android. Seul iOS exige d'abord l'écran d'accueil.
 */
export function affichageNotifications(c: ContexteNotifications): AffichageNotifications {
  const exigerEcranAccueil = c.ios && !c.installe;
  const notificationsPossibles = c.clePresente && c.permission !== "unsupported" && !exigerEcranAccueil;
  const montrerBoutonActivation =
    c.connecte && notificationsPossibles && c.permission !== "denied" && !c.abonne;
  return {
    exigerEcranAccueil,
    notificationsPossibles,
    montrerBoutonActivation,
    montrerBandeauNotifications: montrerBoutonActivation && !c.pushMasque,
    montrerBandeauInstallation: !c.installe && !c.installMasque,
  };
}
