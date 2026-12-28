/** @vitest-environment jsdom */

import { act, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LigneClassement } from "@/lib/classement";
import type { PlayerProfile } from "@/lib/player-profile";
import type { SearchableJoueur } from "@/components/player-search-picker";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { PlayerSearchPicker } from "@/components/player-search-picker";
import { RankingTable } from "@/components/ranking-table";
import { ClubSignalement } from "@/components/club-signalement";
import { LogMatchForm } from "@/components/log-match-form";
import { ChallengeOpponentForm } from "@/components/challenge-opponent-form";
import { TournamentInvitePanel } from "@/components/tournament-invite-panel";
import { TournamentWizard } from "@/components/tournament-wizard";

const mocks = vi.hoisted(() => ({
  getPlayerProfile: vi.fn(),
  defierJoueur: vi.fn(),
  refresh: vi.fn(),
  signalerClubAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

vi.mock("next/link", async () => {
  const { forwardRef } = await import("react");
  type Props = ComponentPropsWithoutRef<"a"> & { href: string };
  return {
    default: forwardRef<HTMLAnchorElement, Props>(function MockLink(
      { href, children, ...props },
      ref,
    ) {
      return (
        <a ref={ref} href={href} {...props}>
          {children}
        </a>
      );
    }),
  };
});

vi.mock("@/lib/player-profile", () => ({ getPlayerProfile: mocks.getPlayerProfile }));
vi.mock("@/lib/challenge-actions", () => ({ defierJoueur: mocks.defierJoueur }));
vi.mock("@/app/clubs/actions", () => ({ signalerClubAction: mocks.signalerClubAction }));
vi.mock("@/components/score-entry-form", () => ({
  ScoreEntryForm: () => <div data-testid="score-entry-form" />,
}));
vi.mock("@/components/filtres-classement", () => ({
  FiltresClassement: () => <div data-testid="filtres-classement" />,
}));
vi.mock("@/components/pagination-classement", () => ({
  PaginationClassement: () => <div data-testid="pagination-classement" />,
}));
vi.mock("@/components/lieu-tournoi-champs", () => ({
  LieuTournoiChamps: ({ onChange }: { onChange: (value: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          ancre: "commune",
          nom: null,
          commune: "Paris",
          codePostal: "75001",
          codeCommune: "75101",
        })
      }
    >
      Choisir le lieu de test
    </button>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

async function render(ui: ReactNode) {
  await act(async () => root.render(ui));
}

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  });
}

async function change(element: Element, value: string) {
  await act(async () => {
    Simulate.change(element, { target: { value } });
  });
}

function element<T extends Element = HTMLElement>(selector: string): T {
  const trouve = document.querySelector<T>(selector);
  if (!trouve) throw new Error(`Élément introuvable : ${selector}`);
  return trouve;
}

function boutonTexte(texte: string): HTMLButtonElement {
  const trouve = [...document.querySelectorAll("button")].find((bouton) =>
    bouton.textContent?.includes(texte),
  );
  if (!trouve) throw new Error(`Bouton introuvable : ${texte}`);
  return trouve;
}

function labelTexte(texte: string): HTMLLabelElement {
  const trouve = [...document.querySelectorAll("label")].find(
    (label) => label.textContent?.trim() === texte,
  );
  if (!trouve) throw new Error(`Label introuvable : ${texte}`);
  return trouve;
}

function champDuLabel(label: HTMLLabelElement): HTMLInputElement {
  expect(label.htmlFor).not.toBe("");
  const champ = document.getElementById(label.htmlFor);
  if (!(champ instanceof HTMLInputElement)) {
    throw new Error(`Champ associé introuvable pour : ${label.textContent}`);
  }
  return champ;
}

// Next transforme les Server Actions ; React DOM seul attend une URL de formulaire.
const actionFactice = "/action-test" as unknown as (formData: FormData) => void;

const ADA: SearchableJoueur = {
  userId: "user-ada",
  nom: "Ada Lovelace",
  elo: 1500,
  classementFederal: null,
  sexe: "F",
  preferenceMixite: "peu_importe",
  avatarUrl: null,
  distanceKm: null,
};

const LIGNE_ADA: LigneClassement = {
  profileId: "profil-ada",
  userId: ADA.userId,
  rang: 1,
  nom: ADA.nom,
  club: null,
  commune: null,
  ancreGeo: null,
  distanceKm: null,
  classementFederal: null,
  avatarUrl: null,
  sexe: "F",
  elo: 1500,
  k: 32,
  matchs: 0,
  delta: null,
};

function profilAvecDefiPossible(userId: string): PlayerProfile {
  return {
    profile: {
      id: userId,
      pseudo: "ada",
      prenom: "Ada",
      nom: "Lovelace",
      club: null,
      classement_federal: null,
      avatar_url: null,
      sexe: "F",
      preference_mixite: "peu_importe",
      email: null,
      telephone: null,
      whatsapp: null,
      facebook: null,
      contact_prefere: null,
      is_deleted: false,
      commune: null,
      ancre_geo: null,
    },
    stats: null,
    activite: null,
    viewerAuthenticated: true,
    viewerId: "user-courant",
    distanceKm: null,
    defi: { possible: true, raison: null },
  };
}

describe("PlayerHoverCard", () => {
  it("ferme la carte après une erreur de lecture et relance la lecture à la réouverture", async () => {
    let refuserPremiereLecture!: (erreur: Error) => void;
    mocks.getPlayerProfile
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            refuserPremiereLecture = reject;
          }),
      )
      .mockRejectedValueOnce(new Error("réseau indisponible"));
    await render(
      <PlayerHoverCard userId="user-erreur">
        <span>Ada</span>
      </PlayerHoverCard>,
    );
    const declencheur = element<HTMLAnchorElement>("a.player-hover-trigger");

    await click(declencheur);
    expect(mocks.getPlayerProfile).toHaveBeenCalledTimes(1);
    expect(element(".player-card-popover").textContent).toContain("Chargement");

    await act(async () => {
      refuserPremiereLecture(new Error("réseau indisponible"));
      await Promise.resolve();
    });
    expect(document.querySelector(".player-card-popover")).toBeNull();

    await click(declencheur);
    expect(mocks.getPlayerProfile).toHaveBeenCalledTimes(2);
    expect(document.querySelector(".player-card-popover")).toBeNull();
  });

  it("invalide le profil partagé après un défi pour une autre occurrence de la carte", async () => {
    const userId = "user-defi";
    mocks.getPlayerProfile.mockResolvedValue(profilAvecDefiPossible(userId));
    mocks.defierJoueur.mockResolvedValue({ ok: true });
    await render(
      <PlayerHoverCard key="premiere" userId={userId}>
        <span>Première occurrence</span>
      </PlayerHoverCard>,
    );

    await click(element<HTMLAnchorElement>("a.player-hover-trigger"));
    await click(boutonTexte("Défier"));
    expect(mocks.defierJoueur).toHaveBeenCalledWith(userId, "");
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(element(".player-card-popover").textContent).toContain("Défi envoyé");

    await render(
      <>
        <PlayerHoverCard key="premiere" userId={userId}>
          <span>Première occurrence</span>
        </PlayerHoverCard>
        <PlayerHoverCard key="seconde" userId={userId}>
          <span>Seconde occurrence</span>
        </PlayerHoverCard>
      </>,
    );
    const declencheurs = document.querySelectorAll("a.player-hover-trigger");
    await click(declencheurs[1]);
    expect(mocks.getPlayerProfile).toHaveBeenCalledTimes(2);
  });
});

describe("sélection et recherche de joueurs", () => {
  it("sélectionne une ligne du classement avec un vrai bouton accessible", async () => {
    const onSelect = vi.fn();
    await render(
      <RankingTable
        lignes={[LIGNE_ADA]}
        hasHistory={false}
        selectedUserId={null}
        onSelect={onSelect}
      />,
    );
    const selection = element<HTMLButtonElement>("button.ranking-row-select");
    expect(selection.type).toBe("button");
    expect(selection.getAttribute("aria-label")).toBe("Sélectionner Ada Lovelace");
    expect(selection.getAttribute("aria-pressed")).toBe("false");

    await click(selection);
    expect(onSelect).toHaveBeenCalledWith(ADA.userId);

    await render(
      <RankingTable
        lignes={[LIGNE_ADA]}
        hasHistory={false}
        selectedUserId={ADA.userId}
        onSelect={onSelect}
      />,
    );
    expect(element<HTMLButtonElement>("button.ranking-row-select").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("associe la recherche à son id et choisit une suggestion par un bouton", async () => {
    const onChange = vi.fn();
    await render(
      <PlayerSearchPicker
        joueurs={[ADA]}
        selected={[]}
        onChange={onChange}
        inputId="recherche-ada"
        single
      />,
    );
    const saisie = element<HTMLInputElement>("input#recherche-ada");
    await change(saisie, "ada");

    const suggestion = element<HTMLButtonElement>("button.player-pick-row--suggestion");
    expect(suggestion.type).toBe("button");
    expect(suggestion.textContent).toContain("Ada Lovelace");
    await click(suggestion);
    expect(onChange).toHaveBeenCalledWith([ADA.userId]);
  });
});

describe("libellés et boutons des formulaires", () => {
  it("distingue l’ouverture et l’envoi du signalement de club", async () => {
    await render(<ClubSignalement id="club-1" />);
    const ouverture = boutonTexte("Signaler une erreur ou un abus");
    expect(ouverture.type).toBe("button");
    expect(ouverture.getAttribute("aria-expanded")).toBe("false");

    await click(ouverture);
    expect(ouverture.getAttribute("aria-expanded")).toBe("true");
    expect(boutonTexte("Envoyer le signalement").type).toBe("submit");
  });

  it("conserve l’association du label quand l’adversaire devient une invitation email", async () => {
    await render(
      <LogMatchForm
        joueurs={[ADA]}
        auteur={{ id: "user-courant", nom: "Moi" }}
        enregistrerMatch={vi.fn()}
      />,
    );
    const labelInitial = labelTexte("Adversaire");
    expect(champDuLabel(labelInitial).id).toBe(labelInitial.htmlFor);

    await change(element("select[aria-label=\"Indiquer si l'adversaire est déjà inscrit\"]"), "invite");
    const labelEmail = labelTexte("Email de l'adversaire");
    const champEmail = champDuLabel(labelEmail);
    expect(champEmail.type).toBe("email");
    expect(champEmail.id).toBe(labelInitial.htmlFor);
  });

  it("associe « Ou chercher par nom » à la combobox du défi", async () => {
    await render(
      <ChallengeOpponentForm
        joueurs={[ADA]}
        lignes={[]}
        hasHistory={false}
        meUserId="user-courant"
        afficherTable={false}
        ancreManquante={false}
        distanceIndisponible={false}
        listeVide={false}
        autour={false}
        lieu={false}
        titre="Choisir un adversaire"
        rayon={null}
        ville={null}
        clubId={null}
        clubNom={null}
        joueurId={null}
        joueurNom={null}
        page=""
        suggerer={vi.fn()}
        suggererJoueur={vi.fn()}
        offset={0}
        total={0}
        taille={20}
        pageUneExplicite={false}
        retourPosition={null}
        indisponibles={[]}
        envoyerDefi={actionFactice}
      />,
    );
    const label = labelTexte("Ou chercher par nom");
    expect(champDuLabel(label).placeholder).toBe("Rechercher un joueur (prénom, nom)");
  });

  it("associe « Joueurs OpenRanking » à la recherche d’invitation", async () => {
    await render(
      <TournamentInvitePanel tournamentId="tournoi-1" joueurs={[ADA]} inviteAction={actionFactice} />,
    );
    const label = labelTexte("Joueurs OpenRanking");
    expect(champDuLabel(label).placeholder).toBe("Rechercher un joueur (prénom, nom)");
  });

  it("associe le label des joueurs après avoir atteint l’étape Invitations du wizard", async () => {
    await render(
      <TournamentWizard
        action={actionFactice}
        joueurs={[ADA]}
        rechercherClubs={vi.fn()}
        verifierLieu={vi.fn()}
      />,
    );
    await change(element("input[placeholder=\"Ex : Tournoi d'été du club\"]"), "Tournoi test");
    await click(boutonTexte("Choisir le lieu de test"));
    await click(boutonTexte("Suivant"));
    await click(boutonTexte("Suivant"));

    const label = labelTexte("Joueurs OpenRanking");
    expect(champDuLabel(label).placeholder).toBe("Rechercher un joueur (prénom, nom)");
  });
});
