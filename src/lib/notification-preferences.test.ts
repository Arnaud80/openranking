import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => {
  process.env.RESEND_API_KEY = "test-no-network";
  return { single: vi.fn(), sendPush: vi.fn(), fetch: vi.fn() };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => ({
  eq: () => ({ single: mocks.single }),
  ilike: () => ({ limit: () => ({ maybeSingle: mocks.single }) }),
}) }) }) }));
vi.mock("@/lib/push", () => ({ sendPush: mocks.sendPush }));
import { notifierJoueur, sendPlayerEmail, emailTemplate } from "./email";
const contenu = {sujet: "Défi", titre: "Défi", messageHtml: "Un défi vous attend.", url: "https://openranking.fr/challenges", cta: "Voir"};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockResolvedValue({ok: true});
  mocks.sendPush.mockResolvedValue({envoyes: 1, echecs: 0, abonnes: 1});
});
function preferences(email: boolean, push: boolean) {
  mocks.single.mockResolvedValue({data: {id:"u", email:"tmp.test@openranking.invalid", notifications_email:email, notifications_push:push, is_deleted:false}, error:null});
}
describe("préférences globales", () => {
  it.each([[true,true],[true,false],[false,true],[false,false]])("email %s / navigateur %s", async (email,push) => {
    preferences(email,push);
    const r = await notifierJoueur("u",contenu);
    expect(mocks.fetch).toHaveBeenCalledTimes(Number(email));
    expect(mocks.sendPush).toHaveBeenCalledTimes(Number(push));
    expect(r.emailIgnore).toBe(!email);
    expect(r.pushIgnore).toBe(!push);
  });
  it("ne réexpédie pas un canal déjà réussi et transmet la clé de dédoublonnage", async () => {
    preferences(true,true);
    await notifierJoueur("u",contenu,false,{push:false,idempotencyKey:"relance-test"});
    expect(mocks.sendPush).not.toHaveBeenCalled();
    expect(mocks.fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe("relance-test");
  });
  it("un échec email n'empêche pas le push", async () => {
    preferences(true,true);mocks.fetch.mockRejectedValueOnce(new Error("indisponible"));
    const r = await notifierJoueur("u",contenu);
    expect(r.emailOk).toBe(false);expect(r.push.envoyes).toBe(1);
  });
  it("échoue sans envoyer si la préférence ne peut pas être lue", async () => {
    mocks.single.mockResolvedValueOnce({data:null,error:{message:"DB indisponible"}});
    await notifierJoueur("u",contenu);
    expect(mocks.fetch).not.toHaveBeenCalled();expect(mocks.sendPush).not.toHaveBeenCalled();
  });
  it("respecte aussi les préférences pour une invitation adressée par email", async () => {
    preferences(false,true);
    const ok = await sendPlayerEmail("tmp.test@openranking.invalid", "Invitation", emailTemplate("Invitation","Un défi","https://openranking.fr/i/jeton","Voir"));
    expect(ok).toBe(true);expect(mocks.fetch).not.toHaveBeenCalled();expect(mocks.sendPush).toHaveBeenCalledTimes(1);
  });
  it("la simulation n'appelle jamais Resend", async () => {
    preferences(true,false);await notifierJoueur("u",contenu,true);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
