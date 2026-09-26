"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getPlayerProfile, type PlayerProfile } from "@/lib/player-profile";
import { defierJoueur } from "@/lib/challenge-actions";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";
import { formatElo, lienContact, nomAffiche } from "@/lib/format";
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
export function PlayerHoverCard({ userId, children }: { userId: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PlayerProfile | null | undefined>(undefined);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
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
  const router = useRouter();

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
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const largeurCarte = Math.min(300, window.innerWidth - 16);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - largeurCarte - 8);
      setCoords({ top: rect.bottom + 6, left });
    }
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

  useEffect(() => {
    if (!open) return;
    function surEchap(e: KeyboardEvent) {
      if (e.key === "Escape") fermerImmediat();
    }
    function surScroll(e: Event) {
      // Un défilement dans la carte (elle peut dépasser l'écran) ne la ferme
      // pas. Un scroll de page juste après l'ouverture non plus : sur mobile
      // le navigateur en émet parfois un au tap.
      const cible = e.target;
      if (cible instanceof Node && popoverRef.current?.contains(cible)) return;
      if (Date.now() - ouvertA.current < 400) return;
      fermerImmediat();
    }
    function surClicDehors(e: MouseEvent) {
      if (!estAffichageMobile()) return;
      const cible = e.target;
      if (!(cible instanceof Node)) return;
      if (triggerRef.current?.contains(cible) || popoverRef.current?.contains(cible)) return;
      fermerImmediat();
    }
    document.addEventListener("keydown", surEchap);
    window.addEventListener("scroll", surScroll, true);
    document.addEventListener("click", surClicDehors);
    return () => {
      document.removeEventListener("keydown", surEchap);
      window.removeEventListener("scroll", surScroll, true);
      document.removeEventListener("click", surClicDehors);
    };
  }, [open]);

  // Recale la carte une fois sa hauteur connue : sous le nom s'il reste de
  // la place, au-dessus sinon, pour qu'un tap en bas d'écran la laisse lisible.
  useLayoutEffect(() => {
    if (!open || !coords) return;
    const trigger = triggerRef.current;
    const pop = popoverRef.current;
    if (!trigger || !pop) return;
    const rect = trigger.getBoundingClientRect();
    const largeur = pop.offsetWidth;
    const hauteur = pop.offsetHeight;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - largeur - 8));
    let top = rect.bottom + 6;
    if (top + hauteur > window.innerHeight - 8) {
      const auDessus = rect.top - hauteur - 6;
      top = auDessus >= 8 ? auDessus : 8;
    }
    if (Math.abs(top - coords.top) < 1 && Math.abs(left - coords.left) < 1) return;
    setCoords({ top, left });
  }, [open, data, coords]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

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
            style={{ top: coords.top, left: coords.left }}
            onMouseEnter={() => {
              pointeurDansCarte.current = true;
              clearTimeout(closeTimer.current);
            }}
            onMouseLeave={() => {
              pointeurDansCarte.current = false;
              fermerAvecDelai();
            }}
            onFocus={() => {
              focusDansCarte.current = true;
              clearTimeout(closeTimer.current);
            }}
            onBlur={(e) => {
              if (focusResteDansCarte(e.relatedTarget)) return;
              focusDansCarte.current = false;
              fermerAvecDelai();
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
                    {data.profile.club && <div className="player-card-club">{data.profile.club}</div>}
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
