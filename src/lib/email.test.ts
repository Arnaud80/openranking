import { describe, expect, it } from "vitest";
import { blocMessagePersonnel, echapperHtml, emailTemplate } from "./email";

describe("emailTemplate + blocMessagePersonnel", () => {
  it("place le bouton CTA avant le message personnel (Gmail replie ce qui suit un encadré)", () => {
    const html = emailTemplate(
      "Un match vous attend",
      `<strong>${echapperHtml("Arnaud")}</strong> a saisi le score.`,
      "https://openranking.fr/i/abc",
      "Créer un compte et valider le score",
      blocMessagePersonnel("Merci pour le match", "Arnaud")
    );
    const indexCta = html.indexOf("Créer un compte et valider le score");
    const indexMessage = html.indexOf("Message de Arnaud");
    expect(indexCta).toBeGreaterThan(0);
    expect(indexMessage).toBeGreaterThan(indexCta);
    expect(html).not.toMatch(/border-left/);
  });

  it("n'insère pas d'encadré quand le message est vide", () => {
    expect(blocMessagePersonnel(null, "Arnaud")).toBe("");
    expect(blocMessagePersonnel("", "Arnaud")).toBe("");
  });
});
