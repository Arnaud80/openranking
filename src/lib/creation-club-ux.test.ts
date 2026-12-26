import { describe, expect, it } from "vitest";
import {
  aucunClubTrouve,
  champsManquantsClub,
  libelleCreationFiche,
  messageAucunClub,
  phraseFichePubliqueAVenir,
  LIBELLE_VALIDATION_CLUB,
  LIEN_CLUB_ABSENT,
} from "./creation-club-ux";

describe("aucunClubTrouve", () => {
  it("vrai quand la recherche courante resolue ne retourne rien", () => {
    expect(
      aucunClubTrouve({ requete: "vaux tennis", ok: true, nombre: 0 }, "vaux tennis"),
    ).toBe(true);
  });

  it("faux quand la recherche retourne des clubs", () => {
    expect(
      aucunClubTrouve({ requete: "démo", ok: true, nombre: 5 }, "démo"),
    ).toBe(false);
  });

  it("faux quand la requete fait moins de 2 caracteres", () => {
    expect(aucunClubTrouve({ requete: "v", ok: true, nombre: 0 }, "v")).toBe(false);
    expect(aucunClubTrouve(null, "")).toBe(false);
  });

  it("faux quand l'etat correspond a une ancienne requete (reponse obsolète)", () => {
    expect(
      aucunClubTrouve({ requete: "ancienne", ok: true, nombre: 0 }, "nouvelle"),
    ).toBe(false);
  });

  it("faux quand la recherche a echoue", () => {
    expect(
      aucunClubTrouve({ requete: "vaux", ok: false, nombre: 0 }, "vaux"),
    ).toBe(false);
  });

  it("ignore les espaces autour de la requete", () => {
    expect(
      aucunClubTrouve({ requete: "vaux", ok: true, nombre: 0 }, "  vaux  "),
    ).toBe(true);
  });
});

describe("libelles", () => {
  it("messageAucunClub cite la requete nettoyee", () => {
    expect(messageAucunClub("  Vaux tennis club  ")).toBe(
      "Aucun club trouvé pour « Vaux tennis club ».",
    );
  });

  it("libelleCreationFiche cite la requete nettoyee avec ellipsis", () => {
    expect(libelleCreationFiche("Vaux tennis club")).toBe(
      "Créer la fiche « Vaux tennis club »…",
    );
  });

  it("LIEN_CLUB_ABSENT reste discret et constant", () => {
    expect(LIEN_CLUB_ABSENT).toBe("Mon club n'est pas dans la liste…");
  });

  it("phraseFichePubliqueAVenir interpole le moment de creation", () => {
    expect(phraseFichePubliqueAVenir("à la création du tournoi")).toBe(
      "Une fiche club publique de l’annuaire Openranking sera associée à ce club à la création du tournoi. Vous pourrez la compléter depuis sa fiche.",
    );
    expect(phraseFichePubliqueAVenir("à la validation de votre inscription")).toContain(
      "à la validation de votre inscription",
    );
  });
});

describe("validation du formulaire de création (issue #295)", () => {
  it("LIBELLE_VALIDATION_CLUB est « Valider ce club »", () => {
    expect(LIBELLE_VALIDATION_CLUB).toBe("Valider ce club");
  });

  it("champsManquantsClub : nom vide et ville absente", () => {
    expect(champsManquantsClub("", null)).toEqual({ nom: true, ville: true });
    expect(champsManquantsClub("   ", null)).toEqual({ nom: true, ville: true });
  });

  it("champsManquantsClub : nom rempli mais ville absente", () => {
    expect(champsManquantsClub("Vaux tennis club", null)).toEqual({ nom: false, ville: true });
    expect(champsManquantsClub("Vaux tennis club", { code: "" })).toEqual({ nom: false, ville: true });
  });

  it("champsManquantsClub : tout est rempli", () => {
    expect(champsManquantsClub("Vaux tennis club", { code: "80782" })).toEqual({ nom: false, ville: false });
  });
});
