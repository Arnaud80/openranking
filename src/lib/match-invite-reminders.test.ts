import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendPlayerEmail: vi.fn().mockResolvedValue(true),
  echapperHtml: (s: string) => s.replaceAll("<", "&lt;"),
  emailTemplate: (_title: string, body: string, url: string) => `${body} ${url}`,
}));
vi.mock("@/lib/public-profiles", () => ({ getPublicProfiles: vi.fn().mockResolvedValue(new Map()) }));
vi.mock("@/lib/invitations", () => ({ urlInvitation: async (token: string) => `https://example.test/i/${token}` }));

import { sendPlayerEmail } from "@/lib/email";
import { runMatchInviteReminderBatch } from "@/lib/match-invite-reminders";

const proposal = {
  id: "p1", auteur_id: "a1", invited_email: "invite@example.test",
  score_propose: "6-2 6-3", vainqueur_est_auteur: true,
  expires_at: "2026-11-24T10:00:00Z",
};

function database(proposals = [proposal], invitations: unknown[] = [{ token: "original" }]) {
  const calls: unknown[][] = [];
  const from = vi.fn((table: string) => {
    const result = { data: table === "match_proposals" ? proposals : invitations.shift(), error: null };
    const query: Record<string, unknown> = { then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) };
    for (const method of ["select", "eq", "lte", "gt", "maybeSingle"]) {
      query[method] = (...args: unknown[]) => { calls.push([table, method, ...args]); return query; };
    }
    return query;
  });
  return { client: { from } as unknown as Parameters<typeof runMatchInviteReminderBatch>[0], calls };
}

describe("rappels des invitations de match", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(sendPlayerEmail).mockResolvedValue(true); });

  it("filtre les invitations en attente âgées de 24h et non expirées", async () => {
    const db = database();
    expect(await runMatchInviteReminderBatch(db.client, true)).toEqual({ traites: 1, echecs: 0 });
    expect(db.calls).toContainEqual(["match_proposals", "eq", "statut", "en_attente"]);
    expect(db.calls).toContainEqual(["match_proposals", "lte", "created_at", expect.any(String)]);
    expect(db.calls).toContainEqual(["match_proposals", "gt", "expires_at", expect.any(String)]);
    expect(sendPlayerEmail).toHaveBeenCalledWith(proposal.invited_email, expect.stringContaining("Rappel"), expect.stringContaining("/i/original"), true);
  });

  it("n'envoie rien lorsque le lien a été réclamé ou annulé", async () => {
    const db = database([proposal], [null]);
    expect(await runMatchInviteReminderBatch(db.client)).toEqual({ traites: 0, echecs: 0 });
    expect(sendPlayerEmail).not.toHaveBeenCalled();
    expect(db.calls).toContainEqual(["invitations", "eq", "statut", "en_attente"]);
  });

  it("compte les échecs d'envoi et continue les autres invitations", async () => {
    vi.mocked(sendPlayerEmail).mockResolvedValueOnce(false);
    const db = database([proposal, { ...proposal, id: "p2" }], [{ token: "t1" }, { token: "t2" }]);
    expect(await runMatchInviteReminderBatch(db.client)).toEqual({ traites: 1, echecs: 1 });
    expect(sendPlayerEmail).toHaveBeenCalledTimes(2);
  });
});
