// Service worker d'Openranking : rend le site installable et affiche les
// notifications. Il ne met rien en cache : les pages continuent de venir du réseau.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function cheminSur(valeur) {
  if (typeof valeur !== "string") return "/";
  if (!valeur.startsWith("/") || valeur.startsWith("//") || valeur.includes("\\")) return "/";
  if (valeur.includes("\n") || valeur.includes("\r")) return "/";
  return valeur;
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const titre = typeof data.titre === "string" && data.titre.trim() ? data.titre : "Openranking";
  const corps = typeof data.corps === "string" ? data.corps : "";
  const url = cheminSur(data.url);
  event.waitUntil(
    self.registration.showNotification(titre, {
      body: corps,
      icon: "/brand/icon-192.png",
      badge: "/brand/icon-192.png",
      data: { url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const cible = new URL(cheminSur(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
      for (const fenetre of fenetres) {
        if (fenetre.url === cible && "focus" in fenetre) return fenetre.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(cible);
    })
  );
});
