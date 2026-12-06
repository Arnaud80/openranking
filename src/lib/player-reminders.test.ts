import { beforeEach, describe, expect, it, vi } from "vitest";
const { notifier } = vi.hoisted(() => ({notifier: vi.fn()}));
vi.mock("@/lib/email", () => ({notifierJoueur: notifier}));
vi.mock("@/lib/site", () => ({siteOrigin: async () => "http://localhost:3000"}));
import { runPlayerRemindersBatch } from "./player-reminders";
import type { createAdminClient } from "./supabase/admin";
const row = {user_id:"u",base_at:new Date(Date.now()-8*86400000).toISOString(),paused_at:null as string | null,paused_ms:0,stopped_at:null,step:0,monthly_at:null,nb_matchs:0,last_played:null};
function db(rows = [row], reservation = {id:"event",lease_token:"lease",email_done:false,push_done:false}) {
  const rpc = vi.fn(async (name: string) => {
    if(name === "lister_etats_relances") return {data: rows,error:null};
    if(name === "reserver_relance") return {data:[reservation],error:null};
    return {data:null,error:null};
  });
  return {rpc,client:{rpc} as unknown as ReturnType<typeof createAdminClient>};
}
beforeEach(() => {vi.clearAllMocks();notifier.mockResolvedValue({emailOk:true,emailIgnore:false,pushIgnore:false,push:{envoyes:1,echecs:0,abonnes:1}});});
describe("batch de relances", () => {
  it("ne réserve ni écrit ni envoie en simulation", async () => {
    const d=db();const stats=await runPlayerRemindersBatch(d.client,true);
    expect(d.rpc.mock.calls.map(c=>c[0])).toEqual(["lister_etats_relances"]);
    expect(notifier).not.toHaveBeenCalled();expect(stats.premiersMatchs).toBe(1);
  });
  it("ne traite pas un joueur dont le score attend sa validation", async () => {
    const d=db([{...row,paused_at:new Date().toISOString()}]);
    expect((await runPlayerRemindersBatch(d.client)).suspendus).toBe(1);
    expect(notifier).not.toHaveBeenCalled();
  });
  it("acquitte les deux canaux et compte le résultat", async () => {
    const d=db();const stats=await runPlayerRemindersBatch(d.client);
    expect(d.rpc).toHaveBeenCalledWith("terminer_relance",expect.objectContaining({p_email:true,p_push:true,p_token:"lease"}));
    expect(stats.emails).toBe(1);expect(stats.push).toBe(1);
  });
  it("ne renvoie pas un email déjà acquitté", async () => {
    const d=db([row],{id:"event",lease_token:"lease",email_done:true,push_done:false});
    await runPlayerRemindersBatch(d.client);
    expect(notifier).toHaveBeenCalledWith("u",expect.anything(),false,expect.objectContaining({email:false,push:true}));
  });
  it("avance sans erreur lorsque tous les canaux sont volontairement désactivés", async () => {
    notifier.mockResolvedValueOnce({emailOk:false,emailIgnore:true,pushIgnore:true,push:{envoyes:0,echecs:0,abonnes:0}});
    const d=db();const stats=await runPlayerRemindersBatch(d.client);
    expect(stats.echecs).toBe(0);expect(stats.canauxIgnores).toBe(2);
    expect(d.rpc).toHaveBeenCalledWith("terminer_relance",expect.objectContaining({p_email:true,p_push:true}));
  });
  it("isole un joueur dont l’envoi échoue", async () => {
    notifier.mockRejectedValueOnce(new Error("indisponible"));
    const d=db([row,{...row,user_id:"v"}]);const stats=await runPlayerRemindersBatch(d.client);
    expect(stats.echecs).toBe(1);expect(stats.premiersMatchs).toBe(1);
  });
});
