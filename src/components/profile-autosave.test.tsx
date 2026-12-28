/** @vitest-environment jsdom */

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutosaveSelectField } from "./autosave-select-field";
import { AutosaveTextField } from "./autosave-text-field";
import { CoordonneesAutosave } from "./coordonnees-autosave";
import { GenrePreferencesCard } from "./genre-preferences-card";
import {
  SectionStatusBadge,
  SectionStatusError,
  useSectionStatus,
  type SaveResult,
} from "./profile-status";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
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
    await Promise.resolve();
  });
}

async function change(element: Element, value: string) {
  await act(async () => {
    Simulate.change(element, { target: { value } });
    await Promise.resolve();
  });
}

async function blur(element: Element) {
  await act(async () => {
    Simulate.blur(element);
    await Promise.resolve();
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

function attendStatut(texte: string) {
  expect(document.body.textContent).toContain(texte);
}

function attendErreur() {
  attendStatut("Erreur d'enregistrement");
  attendStatut("Erreur inattendue lors de l'enregistrement.");
}

function SelectHarness({ save }: { save: (value: string) => Promise<SaveResult> }) {
  const { status, message, run } = useSectionStatus();
  return (
    <>
      <AutosaveSelectField
        ariaLabel="Moyen de contact"
        defaultValue="email"
        options={[
          { value: "email", label: "Email" },
          { value: "telephone", label: "Téléphone" },
        ]}
        save={save}
        run={run}
      />
      <SectionStatusBadge status={status} />
      <SectionStatusError status={status} message={message} />
    </>
  );
}

function TextHarness({ save }: { save: (value: string) => Promise<SaveResult> }) {
  const { status, message, run } = useSectionStatus();
  return (
    <>
      <AutosaveTextField
        ariaLabel="Téléphone"
        defaultValue=""
        save={save}
        run={run}
      />
      <SectionStatusBadge status={status} />
      <SectionStatusError status={status} message={message} />
    </>
  );
}

describe("GenrePreferencesCard", () => {
  it("enregistre les quatre choix et affiche le succès", async () => {
    const saveSexe = vi.fn().mockResolvedValue({ ok: true });
    const savePreferenceMixite = vi.fn().mockResolvedValue({ ok: true });
    await render(
      <GenrePreferencesCard
        sexeInitial=""
        preferenceMixiteInitial="peu_importe"
        saveSexe={saveSexe}
        savePreferenceMixite={savePreferenceMixite}
      />,
    );

    await click(boutonTexte("Féminin"));
    await click(boutonTexte("Masculin"));
    await click(boutonTexte("Mixtes ou non-mixtes"));
    await click(boutonTexte("Uniquement non-mixtes"));

    expect(saveSexe.mock.calls).toEqual([["F"], ["M"]]);
    expect(savePreferenceMixite.mock.calls).toEqual([["peu_importe"], ["non_mixte"]]);
    attendStatut("✓ Sauvegardé");
  });

  it("affiche l’erreur quand une sauvegarde de genre rejette", async () => {
    const saveSexe = vi.fn().mockRejectedValue(new Error("réseau indisponible"));
    await render(
      <GenrePreferencesCard
        sexeInitial=""
        preferenceMixiteInitial="peu_importe"
        saveSexe={saveSexe}
        savePreferenceMixite={vi.fn().mockResolvedValue({ ok: true })}
      />,
    );

    await click(boutonTexte("Féminin"));

    expect(saveSexe).toHaveBeenCalledWith("F");
    attendErreur();
  });
});

describe("AutosaveSelectField", () => {
  it("enregistre le nouveau choix et affiche le succès", async () => {
    const save = vi.fn().mockResolvedValue({ ok: true });
    await render(<SelectHarness save={save} />);

    await change(element("select[aria-label=\"Moyen de contact\"]"), "telephone");

    expect(save).toHaveBeenCalledWith("telephone");
    attendStatut("✓ Sauvegardé");
  });

  it("affiche l’erreur quand la sauvegarde du select rejette", async () => {
    const save = vi.fn().mockRejectedValue(new Error("réseau indisponible"));
    await render(<SelectHarness save={save} />);

    await change(element("select[aria-label=\"Moyen de contact\"]"), "telephone");

    expect(save).toHaveBeenCalledWith("telephone");
    attendErreur();
  });
});

describe("AutosaveTextField", () => {
  it("enregistre au blur et affiche le succès", async () => {
    const save = vi.fn().mockResolvedValue({ ok: true });
    await render(<TextHarness save={save} />);
    const saisie = element<HTMLInputElement>("input[aria-label=\"Téléphone\"]");

    await change(saisie, "0612345678");
    await blur(saisie);

    expect(save).toHaveBeenCalledWith("0612345678");
    attendStatut("✓ Sauvegardé");
  });

  it("affiche l’erreur quand la sauvegarde du champ texte rejette", async () => {
    const save = vi.fn().mockRejectedValue(new Error("réseau indisponible"));
    await render(<TextHarness save={save} />);
    const saisie = element<HTMLInputElement>("input[aria-label=\"Téléphone\"]");

    await change(saisie, "0612345678");
    await blur(saisie);

    expect(save).toHaveBeenCalledWith("0612345678");
    attendErreur();
  });
});

describe("CoordonneesAutosave", () => {
  const props = {
    email: "ada@example.com",
    telephoneInitial: "",
    whatsappInitial: false,
    facebookInitial: "",
    contactPrefereInitial: "email",
  };

  it("enregistre le groupe de coordonnées au blur et affiche le succès", async () => {
    const save = vi.fn().mockResolvedValue({ ok: true });
    await render(<CoordonneesAutosave {...props} save={save} />);
    const saisie = element<HTMLInputElement>("input[type=\"tel\"]");

    await change(saisie, "0612345678");
    await blur(saisie);

    expect(save).toHaveBeenCalledWith({
      telephone: "0612345678",
      whatsappMemeNumero: false,
      facebook: "",
      contactPrefere: "email",
    });
    attendStatut("✓ Sauvegardé");
  });

  it("affiche l’erreur quand la sauvegarde des coordonnées rejette", async () => {
    const save = vi.fn().mockRejectedValue(new Error("réseau indisponible"));
    await render(<CoordonneesAutosave {...props} save={save} />);
    const saisie = element<HTMLInputElement>("input[type=\"tel\"]");

    await change(saisie, "0612345678");
    await blur(saisie);

    expect(save).toHaveBeenCalledWith({
      telephone: "0612345678",
      whatsappMemeNumero: false,
      facebook: "",
      contactPrefere: "email",
    });
    attendErreur();
  });
});
