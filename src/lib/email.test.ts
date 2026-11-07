import { describe, expect, it } from "vitest";
import { adresseReponse, blocMessagePersonnel, echapperHtml, emailTemplate, preparerReponse } from "./email";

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
    const indexCafe = html.indexOf("☕ Payer un café");
    expect(indexCafe).toBeGreaterThan(indexMessage);
    expect(html).toContain('href="https://ko-fi.com/openranking"');
  });

  it("n'insère pas d'encadré quand le message est vide", () => {
    expect(blocMessagePersonnel(null, "Arnaud")).toBe("");
    expect(blocMessagePersonnel("", "Arnaud")).toBe("");
  });
});

describe("adresseReponse", () => {
  it("retire les retours à la ligne d'une adresse valide", () => {
    expect(adresseReponse("camille@example.com\r\n")).toBe("camille@example.com");
    expect(adresseReponse("\ncamille@example.com\r")).toBe("camille@example.com");
  });

  it("n'ajoute rien si l'adresse est vide ou n'en est plus une", () => {
    expect(adresseReponse(null)).toBeUndefined();
    expect(adresseReponse(undefined)).toBeUndefined();
    expect(adresseReponse("")).toBeUndefined();
    expect(adresseReponse("  \r\n")).toBeUndefined();
    expect(adresseReponse("camille@example.com\r\nBcc: evil@x.com")).toBeUndefined();
  });
});

describe("preparerReponse", () => {
  const message = "<strong>Camille</strong> vous a défié.";

  it("laisse le message inchangé et n'ajoute pas de Reply-To sans adresse", () => {
    expect(preparerReponse(message, undefined, "Camille Martin")).toEqual({ messageHtml: message });
    expect(preparerReponse(message, "", "Camille Martin")).toEqual({ messageHtml: message });
    expect(preparerReponse(message, "pas une adresse", "Camille Martin")).toEqual({ messageHtml: message });
  });

  it("ajoute la phrase et le Reply-To quand l'adresse est valide", () => {
    const resultat = preparerReponse(message, "camille@example.com\r\n", "Camille <Martin>");
    expect(resultat.replyTo).toBe("camille@example.com");
    expect(resultat.messageHtml).toBe(
      `${message} Répondre à cet email écrit à Camille &lt;Martin&gt;.`
    );
  });
});
