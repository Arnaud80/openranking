"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getPlayerProfile, type PlayerProfile } from "@/lib/player-profile";
import { defierJoueur } from "@/lib/challenge-actions";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";
import { formatElo, lienContact, nomAffiche } from "@/lib/format";
import { libelleDistance, libelleLieu } from "@/lib/geo";
import {
  DELAI_SCROLL_APRES_POINTEUR_MS,
  clicDehorsDoitFermer,
  pointDansBoite,
  positionCarteJoueur,
  scrollDoitGarderLaCarte,
} from "@/lib/player-card-popover";
import { CopyButton } from "@/components/copy-button";
import { Avatar } from "@/components/avatar";

// Cache mémoire partagé entre toutes les cartes de la page : plusieurs
// occurrences du même joueur (classement + "Mes derniers matchs" par
// exemple) ne redéclenchent pas un appel serveur à chaque survol.
const profileCache = new Map<string, PlayerProfile | null>();
const inFlight = new Map<string, Promise<PlayerProfile | null>>();

function fetchCached(userId: string): Promise<PlayerProfile | null> {
  if (profileCache.has(userId)) return Promise.resolve(profileCache.get(userId)!);
  let promise = inFlight.get(userId);
  if (!promise) {
    promise = getPlayerProfile(userId).then((p) => {
      profileCache.set(userId, p);
      inFlight.delete(userId);
      return p;
    });
    inFlight.set(userId, promise);
  }
  return promise;
}

type ContactRow = { type: "email" | "telephone" | "whatsapp" | "facebook"; icone: string; libelle: string; valeur: string };

function contactRows(profile: PlayerProfile["profile"]): ContactRow[] {
  const rows: ContactRow[] = [];
  if (profile.email) rows.push({ type: "email", icone: "✉️", libelle: "Email", valeur: profile.email });
  if (profile.telephone) rows.push({ type: "telephone", icone: "📞", libelle: "Téléphone", valeur: profile.telephone });
  if (profile.whatsapp) rows.push({ type: "whatsapp", icone: "💬", libelle: "WhatsApp", valeur: profile.whatsapp });
  if (profile.facebook) rows.push({ type: "facebook", icone: "👤", libelle: "Facebook", valeur: profile.facebook });
  return rows;
}

/** Fenêtre étroite ou écran sans survol : le premier clic ouvre la carte
 * au lieu de suivre le lien. Le href reste dans le HTML pour les moteurs. */
function estAffichageMobile(): boolean {
  return window.matchMedia("(max-width: 900px), (hover: none)").matches;
}

/**
 * Carte d'identification affichée au survol du nom d'un joueur, et au clic
 * en affichage mobile : identité, ELO, et coordonnées de contact avec lien
 * cliquable + picto copier. Rendue via un portail dans document.body — même
 * raison que la popup de confirmation de ScoreEntryForm (cf. AGENTS.md) :
 * échapper aux ancêtres avec overflow:auto (ranking-scroll) ou à un
 * containing block position:fixed involontaire.
 */
function LieuCarte({
  profile,
  distanceKm,
}: {
  profile: PlayerProfile["profile"];
  distanceKm: number | null;
}) {
  const lieu = libelleLieu({ ancre: profile.ancre_geo, club: profile.club, commune: profile.commune });
  const distance = libelleDistance(distanceKm);
  const texte = [lieu, distance].filter(Boolean).join(" · ");
  if (!texte) return null;
  return (
    <div className="player-card-club" title={distance ? "Distance approximative, à vol d'oiseau" : undefined}>
      {texte}
    </div>
  );
}

export function PlayerHoverCard({ userId, children }: { userId: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PlayerProfile | null | undefined>(undefined);
  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [defi, setDefi] = useState<{ statut: "idle" | "envoi" | "envoye"; erreur: string | null }>({
    statut: "idle",
    erreur: null,
  });
  const [message, setMessage] = useState("");
  const triggerRef = useRef<HTMLAnchorElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const focusDansCarte = useRef(false);
  const pointeurDansCarte = useRef(false);
  const ouvertA = useRef(0);
  // Appui dans la carte : le clavier mobile scrolle la page (parfois avant
  // le focus) et Safari retargete le click hors du champ. Ces deux refs
  // empêchent ce geste de fermer la carte.
  const dernierPointeurDansCarte = useRef(0);
  const gestePartiDeLaCarte = useRef(false);
  const focusTimer = useRef<ReturnType<typeof setTimeout>>();
  const router = useRouter();

  function elementDansCarte(cible: EventTarget | null): boolean {
    return cible instanceof Node && !!popoverRef.current?.contains(cible);
  }

  function saisieDansCarte(): boolean {
    return focusDansCarte.current || elementDansCarte(document.activeElement);
  }

  function mesurerPosition() {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const vv = window.visualViewport;
    const pop = popoverRef.current;
    const vpWidth = vv?.width ?? window.innerWidth;
    return positionCarteJoueur({
      ancre: { top: rect.top, bottom: rect.bottom, left: rect.left },
      viewport: {
        top: vv?.offsetTop ?? 0,
        left: vv?.offsetLeft ?? 0,
        width: vpWidth,
        height: vv?.height ?? window.innerHeight,
      },
      largeur: pop?.offsetWidth || Math.min(300, vpWidth - 16),
      hauteur: pop?.offsetHeight || 0,
    });
  }

  function recalerCarte() {
    const next = mesurerPosition();
    if (!next) return;
    setCoords((prev) => {
      if (
        prev &&
        Math.abs(prev.top - next.top) < 1 &&
        Math.abs(prev.left - next.left) < 1 &&
        Math.abs(prev.maxHeight - next.maxHeight) < 1
      ) {
        return prev;
      }
      return next;
    });
  }

  // Le navigateur scrolle la page pour montrer un champ en position:fixed.
  // On annule ce saut et on révèle le champ dans la carte, pas via
  // scrollIntoView (qui referait défiler la page et la fermerait).
  function revelerDansCarte(el: HTMLElement) {
    const pop = popoverRef.current;
    if (!pop || !pop.contains(el)) return;
    const marge = 8;
    const popRect = pop.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const vv = window.visualViewport;
    const basVisible = (vv?.offsetTop ?? 0) + (vv?.height ?? window.innerHeight) - marge;
    const limiteBas = Math.min(popRect.bottom, basVisible) - marge;
    if (elRect.bottom > limiteBas) pop.scrollTop += elRect.bottom - limiteBas;
    else if (elRect.top < popRect.top + marge) pop.scrollTop -= popRect.top + marge - elRect.top;
  }

  function figerPageEtReveler(el: HTMLElement) {
    const x = window.scrollX;
    const y = window.scrollY;
    requestAnimationFrame(() => {
      if (Math.abs(window.scrollX - x) > 1 || Math.abs(window.scrollY - y) > 1) {
        window.scrollTo(x, y);
      }
      recalerCarte();
      revelerDansCarte(el);
    });
  }

  // Envoi du défi : le message personnel est facultatif (vide = un clic,
  // comme avant). Le retour ({ok} | {ok:false, erreur}) s'affiche dans la
  // carte — les règles métier (plafonds, défi déjà en cours, mixité) sont
  // toutes revérifiées côté serveur par createChallenge.
  async function envoyerDefi() {
    setDefi({ statut: "envoi", erreur: null });
    const res = await defierJoueur(userId, message);
    if (res.ok) {
      setDefi({ statut: "envoye", erreur: null });
      setMessage("");
      // Le profil en cache dit encore "défi possible" : sans cette purge, une
      // autre occurrence du même joueur sur la page (classement + derniers
      // matchs, par exemple) rouvrirait avec un bouton actif alors que le
      // défi vient de partir.
      profileCache.delete(userId);
      // La Server Action a invalidé le cache de "/" et "/challenges" ; ce
      // refresh re-rend la page actuellement affichée, pour que l'encart
      // "Mes défis" (compteur + liste des défis envoyés) reflète le nouveau
      // défi sans rechargement manuel.
      router.refresh();
    } else {
      setDefi({ statut: "idle", erreur: res.erreur });
    }
  }

  function ouvrir() {
    clearTimeout(closeTimer.current);
    ouvertA.current = Date.now();
    const next = mesurerPosition();
    if (next) setCoords(next);
    setOpen(true);
    if (data === undefined) fetchCached(userId).then(setData);
  }

  function surClicNom(e: ReactMouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (!estAffichageMobile()) return;
    // Déjà ouverte : ce second clic suit le lien vers la fiche. Le premier
    // ne doit pas, sinon le tactile n'a aucun moyen de voir la carte.
    if (open) return;
    e.preventDefault();
    ouvrir();
  }

  function fermerAvecDelai() {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      // Un champ focus (textarea du message) doit garder la carte ouverte
      // même si la souris en sort — sinon taper un message est inutilisable.
      // Le pointeur aussi : après un clic sur « Défier », le bouton se
      // démonte (remplacé par « ✓ Défi envoyé ») et son blur ne doit pas
      // fermer la carte tant que la souris est encore dessus.
      if (focusDansCarte.current || pointeurDansCarte.current) return;
      setOpen(false);
    }, 180);
  }

  function focusResteDansCarte(relatedTarget: EventTarget | null) {
    return relatedTarget instanceof Node && !!popoverRef.current?.contains(relatedTarget);
  }

  function fermerImmediat() {
    clearTimeout(closeTimer.current);
    focusDansCarte.current = false;
    pointeurDansCarte.current = false;
    setOpen(false);
  }

  // Les écouteurs ne se réabonnent qu'à l'ouverture. Les callbacks lisent
  // cette ref pour rester à jour sans relancer l'effet à chaque rendu.
  const actions = useRef({
    recalerCarte,
    saisieDansCarte,
    revelerDansCarte,
    elementDansCarte,
    fermerImmediat,
  });
  actions.current = { recalerCarte, saisieDansCarte, revelerDansCarte, elementDansCarte, fermerImmediat };

  useEffect(() => {
    if (!open) return;
    function surEchap(e: KeyboardEvent) {
      if (e.key === "Escape") actions.current.fermerImmediat();
    }
    function surScroll(e: Event) {
      // Le clavier virtuel fait défiler la page en focalisant le message.
      // Ce scroll, et celui d'un tap tout juste posé dans la carte, ne doivent
      // pas la fermer. Un défilement de la page, plus tard, la ferme toujours.
      if (
        scrollDoitGarderLaCarte({
          scrollDansCarte: e.target instanceof Node && !!popoverRef.current?.contains(e.target),
          depuisOuvertureMs: Date.now() - ouvertA.current,
          focusDansCarte: actions.current.saisieDansCarte(),
          depuisPointeurDansCarteMs:
            dernierPointeurDansCarte.current === 0 ? null : Date.now() - dernierPointeurDansCarte.current,
        })
      ) {
        return;
      }
      actions.current.fermerImmediat();
    }
    // iOS ne livre souvent pas le click qui ferme le clavier. L'appui
    // (pointerdown), lui, part toujours : dehors il ferme tout de suite,
    // dedans il ne ferme pas, y compris un champ, un lien ou un bouton.
    function pointEvenement(e: Event): { x: number; y: number } | null {
      if (!("clientX" in e) || !("clientY" in e)) return null;
      const x = (e as PointerEvent).clientX;
      const y = (e as PointerEvent).clientY;
      if (typeof x !== "number" || typeof y !== "number" || (x === 0 && y === 0)) return null;
      return { x, y };
    }
    function pointeurDans(e: Event, el: HTMLElement | null): boolean {
      if (e.target instanceof Node && !!el?.contains(e.target)) return true;
      const r = el?.getBoundingClientRect();
      return pointDansBoite(
        pointEvenement(e),
        r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null
      );
    }
    function surPointerDown(e: Event) {
      const dedans = pointeurDans(e, popoverRef.current);
      gestePartiDeLaCarte.current = dedans;
      if (dedans) {
        dernierPointeurDansCarte.current = Date.now();
        return;
      }
      if (
        clicDehorsDoitFermer({
          dansCarte: false,
          surDeclencheur: pointeurDans(e, triggerRef.current),
          gestePartiDeLaCarte: false,
        })
      ) {
        actions.current.fermerImmediat();
      }
    }
    function surClicDehors(e: MouseEvent) {
      if (
        !clicDehorsDoitFermer({
          dansCarte: pointeurDans(e, popoverRef.current),
          surDeclencheur: pointeurDans(e, triggerRef.current),
          gestePartiDeLaCarte: gestePartiDeLaCarte.current,
        })
      ) {
        return;
      }
      actions.current.fermerImmediat();
    }
    function viewportPendantSaisie() {
      const pointeurRecent =
        dernierPointeurDansCarte.current !== 0 &&
        Date.now() - dernierPointeurDansCarte.current < DELAI_SCROLL_APRES_POINTEUR_MS;
      if (!actions.current.saisieDansCarte() && !pointeurRecent) return;
      actions.current.recalerCarte();
      const actif = document.activeElement;
      if (actif instanceof HTMLElement && actions.current.elementDansCarte(actif)) {
        requestAnimationFrame(() => actions.current.revelerDansCarte(actif));
      }
    }
    document.addEventListener("keydown", surEchap);
    window.addEventListener("scroll", surScroll, true);
    document.addEventListener("pointerdown", surPointerDown, true);
    document.addEventListener("click", surClicDehors);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", viewportPendantSaisie);
    vv?.addEventListener("scroll", viewportPendantSaisie);
    return () => {
      document.removeEventListener("keydown", surEchap);
      window.removeEventListener("scroll", surScroll, true);
      document.removeEventListener("pointerdown", surPointerDown, true);
      document.removeEventListener("click", surClicDehors);
      vv?.removeEventListener("resize", viewportPendantSaisie);
      vv?.removeEventListener("scroll", viewportPendantSaisie);
    };
  }, [open]);

  // Recale la carte une fois sa hauteur connue : sous le nom s'il reste de
  // la place, au-dessus sinon, et dans le viewport visible si le clavier est ouvert.
  useLayoutEffect(() => {
    if (!open) return;
    actions.current.recalerCarte();
  }, [open, data, coords]);

  useEffect(
    () => () => {
      clearTimeout(closeTimer.current);
      clearTimeout(focusTimer.current);
    },
    []
  );

  return (
    <>
      {/* Le déclencheur est un vrai <a href="/players/…">, pas un <span> :
          c'est ce qui rend les profils découvrables par un moteur. À la
          souris, le survol ouvre la carte et le clic suit le lien. En
          affichage mobile, le premier clic ouvre la carte (preventDefault) ;
          le lien « Voir le profil complet » et un second clic mènent à la fiche. */}
      <Link
        href={`/players/${userId}`}
        ref={triggerRef}
        className="player-hover-trigger"
        onClick={surClicNom}
        onMouseEnter={() => {
          if (estAffichageMobile()) return;
          ouvrir();
        }}
        onMouseLeave={() => {
          if (estAffichageMobile()) return;
          fermerAvecDelai();
        }}
        onFocus={() => {
          // Sur mobile le focus précède le clic et rouvrirait l'état avant
          // que le clic ne décide : le clic est alors le seul déclencheur.
          if (estAffichageMobile()) return;
          ouvrir();
        }}
        onBlur={(e) => {
          // Sur mobile, le blur qui suit le tap fermerait la carte tout de
          // suite. Le clic extérieur s'en charge.
          if (estAffichageMobile()) return;
          if (focusResteDansCarte(e.relatedTarget)) {
            clearTimeout(closeTimer.current);
            return;
          }
          fermerAvecDelai();
        }}
      >
        {children}
      </Link>
      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            className="player-card-popover"
            style={{ top: coords.top, left: coords.left, maxHeight: coords.maxHeight }}
            onMouseEnter={() => {
              // Sur mobile le navigateur synthétise mouseenter/leave au tap
              // et à l'ouverture du clavier : ce n'est pas un survol.
              if (estAffichageMobile()) return;
              pointeurDansCarte.current = true;
              clearTimeout(closeTimer.current);
            }}
            onMouseLeave={() => {
              pointeurDansCarte.current = false;
              if (estAffichageMobile()) return;
              fermerAvecDelai();
            }}
            onFocus={(e) => {
              focusDansCarte.current = true;
              clearTimeout(closeTimer.current);
              if (e.target instanceof HTMLElement && e.target !== e.currentTarget) {
                figerPageEtReveler(e.target);
              }
            }}
            onBlur={(e) => {
              if (focusResteDansCarte(e.relatedTarget)) return;
              // iOS laisse relatedTarget à null quand le focus passe au
              // textarea. On relit activeElement juste après. Fermer le
              // clavier ne ferme pas la carte : le bouton Défier doit rester.
              clearTimeout(focusTimer.current);
              focusTimer.current = setTimeout(() => {
                const encore = elementDansCarte(document.activeElement);
                focusDansCarte.current = encore;
                if (encore) {
                  clearTimeout(closeTimer.current);
                  return;
                }
                if (estAffichageMobile()) return;
                fermerAvecDelai();
              }, 30);
            }}
          >
            {data === undefined && <div className="text-note">Chargement…</div>}
            {data === null && <div className="text-note">Profil introuvable.</div>}
            {data && (
              <>
                <div className="player-card-head">
                  <Avatar url={data.profile.avatar_url} nom={nomAffiche(data.profile)} size={30} />
                  <div>
                    <div className="player-card-name">{nomAffiche(data.profile)}</div>
                    <LieuCarte profile={data.profile} distanceKm={data.distanceKm} />
                  </div>
                </div>

                {!data.profile.is_deleted && (
                  <>
                    <div className="player-card-stats">
                      {data.stats ? (
                        <>
                          <span
                            className="elo-cell"
                            title={
                              data.profile.classement_federal
                                ? `Classement fédéral : ${data.profile.classement_federal}`
                                : undefined
                            }
                          >
                            ELO {formatElo(data.stats.elo)}
                          </span>
                          <span className="text-note">
                            {data.stats.nbMatchsJoues} match{data.stats.nbMatchsJoues > 1 ? "s" : ""} ·{" "}
                            {data.stats.victoires}V / {data.stats.defaites}D
                          </span>
                        </>
                      ) : (
                        <span className="text-note">Pas encore d&apos;ELO.</span>
                      )}
                    </div>

                    {contactRows(data.profile).length > 0 ? (
                      <div className="player-card-contacts">
                        {contactRows(data.profile).map((row) => {
                          const lien = lienContact(row.type, row.valeur);
                          return (
                            <div key={row.type} className="player-card-contact-row">
                              {lien ? (
                                <a
                                  href={lien}
                                  target={
                                    row.type === "facebook" || row.type === "email" || row.type === "whatsapp"
                                      ? "_blank"
                                      : undefined
                                  }
                                  rel="noreferrer"
                                >
                                  {row.icone} {row.valeur}
                                </a>
                              ) : (
                                <span>
                                  {row.icone} {row.valeur}
                                </span>
                              )}
                              <CopyButton value={row.valeur} label={`Copier : ${row.libelle}`} />
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      !data.viewerAuthenticated && (
                        <div className="text-note">
                          <Link href="/login">Connectez-vous</Link> pour voir les coordonnées de contact.
                        </div>
                      )
                    )}

                    {/* data.defi est null pour un visiteur non connecté et sur
                        son propre profil : aucun bouton à afficher. Sinon le
                        bouton est désactivé quand le défi est impossible (défi
                        ou match déjà en cours avec ce joueur, plafond atteint,
                        mixité) plutôt que de laisser découvrir le refus après
                        le clic — createChallenge revérifie de toute façon. */}
                    {data.defi && (
                      <div className="player-card-defi">
                        {defi.statut === "envoye" ? (
                          <span className="text-note">
                            ✓ Défi envoyé — <Link href="/challenges">voir mes défis</Link>
                          </span>
                        ) : (
                          <>
                            {data.defi.possible && (
                              <label className="field">
                                <span>Message personnel (optionnel)</span>
                                <textarea
                                  rows={2}
                                  maxLength={MESSAGE_DEFI_MAX}
                                  value={message}
                                  onChange={(e) => setMessage(e.target.value)}
                                  placeholder="Dispo samedi matin au club ?"
                                  disabled={defi.statut === "envoi"}
                                />
                                <span className="text-note" style={{ fontWeight: 500 }}>
                                  Joint à l&apos;email de notification et affiché avec le défi.{" "}
                                  {message.length}/{MESSAGE_DEFI_MAX}
                                </span>
                              </label>
                            )}
                            <button
                              type="button"
                              className="pill pill--primary pill--sm"
                              onClick={envoyerDefi}
                              disabled={defi.statut === "envoi" || !data.defi.possible}
                              title={data.defi.raison ?? undefined}
                            >
                              {defi.statut === "envoi" ? "Envoi…" : "⚔️ Défier"}
                            </button>
                            {(defi.erreur || data.defi.raison) && (
                              <span className="text-note">{defi.erreur ?? data.defi.raison}</span>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    <Link href={`/players/${userId}`} className="player-card-link">
                      Voir le profil complet →
                    </Link>
                  </>
                )}
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
