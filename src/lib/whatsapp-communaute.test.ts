import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  process.env.RESEND_API_KEY = "test-no-network";
  return { from: vi.fn(), updateEq: vi.fn(), sendEmail: vi.fn() };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: mocks.from }),
}));

vi.mock("@/lib/push", () => ({ sendPush: vi.fn() }));

// sendEmail est stubbé, mais emailTemplate/echapperHtml restent réels.
vi.mock("@/lib/email", async (importOriginal) => {
  const reel = await importOriginal<typeof import("@/lib/email")>();
  return { ...reel, sendEmail: mocks.sendEmail };
});

import {
  construireInvitationCommunaute,
  envoyerInvitationCommunauteSiDue,
  normaliserLienCommunauteWhatsApp,
} from "./whatsapp-communaute";

const LIEN = "https://chat.whatsapp.com/C2FQ8LgLpvZ5IzuBVwQqH9";

type Profil = {
  email: string | null;
  prenom: string | null;
  is_deleted: boolean;
  optin_whatsapp_communaute: boolean;
  optin_whatsapp_invite_envoye_at: string | null;
};

function profilOptin(overrides: Partial<Profil> = {}): Profil {
  return {
    email: "joueur@example.fr",
    prenom: "Camille",
    is_deleted: false,
    optin_whatsapp_communaute: true,
    optin_whatsapp_invite_envoye_at: null,
    ...overrides,
  };
}

function adminAvec({
  profil = null,
  reglage = null,
}: {
  profil?: Profil | null;
  reglage?: { valeur: unknown } | null;
} = {}) {
  mocks.from.mockImplementation((table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: () =>
          Promise.resolve(
            table === "users" ? { data: profil, error: null } : { data: reglage, error: null }
          ),
      }),
    }),
    update: () => ({ eq: mocks.updateEq }),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sendEmail.mockResolvedValue(true);
  mocks.updateEq.mockResolvedValue({ error: null });
});

describe("normaliserLienCommunauteWhatsApp", () => {
  it("accepte le lien canonique", () => {
    expect(normaliserLienCommunauteWhatsApp(LIEN)).toBe(LIEN);
  });

  it("retire les paramètres de tracking et le fragment", () => {
    expect(normaliserLienCommunauteWhatsApp(`${LIEN}?s=sh&p=a&iam=2`)).toBe(LIEN);
    expect(normaliserLienCommunauteWhatsApp(`${LIEN}#fragment`)).toBe(LIEN);
  });

  it.each([
    ["origine sosie", "https://chat.whatsapp.com.evil.com/abc"],
    ["autre origine", "https://evil.com/abc"],
    ["schéma http", "http://chat.whatsapp.com/abc"],
    ["chemin racine", "https://chat.whatsapp.com/"],
    ["chemin à plusieurs segments", "https://chat.whatsapp.com/abc/def"],
    ["texte libre", "pas une url"],
    ["chaîne vide", ""],
    ["null", null],
    ["undefined", undefined],
  ])("refuse %s", (_label, valeur) => {
    expect(normaliserLienCommunauteWhatsApp(valeur as string | null)).toBeNull();
  });
});

describe("construireInvitationCommunaute", () => {
  it("contient le lien normalisé dans le CTA et le libellé du bouton", () => {
    const { sujet, html } = construireInvitationCommunaute("Camille", LIEN);
    expect(sujet).toContain("communauté WhatsApp");
    expect(html).toContain(`href="${LIEN}"`);
    expect(html).toContain("Rejoindre la communauté sur WhatsApp");
  });

  it("échappe le prénom (donnée utilisateur)", () => {
    const { html } = construireInvitationCommunaute("<img src=x onerror=alert(1)>", LIEN);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  it("salue sans prénom quand il est absent", () => {
    const { html } = construireInvitationCommunaute(null, LIEN);
    expect(html).toContain("Bonjour,");
  });
});

describe("envoyerInvitationCommunauteSiDue", () => {
  it("n'envoie rien si le compte est introuvable", async () => {
    adminAvec({ profil: null, reglage: { valeur: LIEN } });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("n'envoie rien à un compte supprimé", async () => {
    adminAvec({ profil: profilOptin({ is_deleted: true }), reglage: { valeur: LIEN } });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("n'envoie rien sans consentement", async () => {
    adminAvec({ profil: profilOptin({ optin_whatsapp_communaute: false }), reglage: { valeur: LIEN } });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("n'envoie rien si l'invitation a déjà été envoyée", async () => {
    adminAvec({
      profil: profilOptin({ optin_whatsapp_invite_envoye_at: "2026-12-26T10:00:00.000Z" }),
      reglage: { valeur: LIEN },
    });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("envoie l'email puis pose le tampon d'envoi", async () => {
    adminAvec({ profil: profilOptin(), reglage: { valeur: LIEN } });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    const [to, sujet, , dryRun, options] = mocks.sendEmail.mock.calls[0];
    expect(to).toBe("joueur@example.fr");
    expect(sujet).toContain("communauté WhatsApp");
    expect(dryRun).toBe(false);
    expect(options?.idempotencyKey).toBe("communaute-whatsapp-u1");
    expect(mocks.updateEq).toHaveBeenCalledTimes(1);
  });

  it("n'envoie rien et ne pose pas de tampon si le lien n'est pas configuré", async () => {
    adminAvec({ profil: profilOptin(), reglage: null });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.updateEq).not.toHaveBeenCalled();
  });

  it.each([
    ["invalide", { valeur: "https://evil.com/x" }],
    ["non textuel", { valeur: 42 }],
  ])("n'envoie rien si le lien configuré est %s", async (_label, reglage) => {
    adminAvec({ profil: profilOptin(), reglage });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.updateEq).not.toHaveBeenCalled();
  });

  it("ne pose pas le tampon si l'envoi échoue (nouvelle tentative plus tard)", async () => {
    mocks.sendEmail.mockResolvedValue(false);
    adminAvec({ profil: profilOptin(), reglage: { valeur: LIEN } });
    await envoyerInvitationCommunauteSiDue("u1");
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.updateEq).not.toHaveBeenCalled();
  });
});
