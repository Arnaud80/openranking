import {beforeEach,describe,it,expect,vi} from "vitest";
const mocks=vi.hoisted(()=>({user:vi.fn(),origine:vi.fn(),count:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({utilisateurCourant:mocks.user}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from:()=>{
 const query={select:()=>query,eq:()=>query,maybeSingle:mocks.origine,then:(resolve:(v:unknown)=>unknown)=>Promise.resolve(mocks.count()).then(resolve)};
 return query;
}})}));
import {indicateursClubs} from "./club-annuaire";
beforeEach(()=>{vi.clearAllMocks();mocks.count.mockReturnValue({count:3,error:null});mocks.origine.mockResolvedValue({data:{latitude:50.63,longitude:3.06,is_deleted:false}});});
describe("indicateurs publics des clubs",()=>{
 it("compte les joueurs sans exposer de distance à un visiteur anonyme",async()=>{
  mocks.user.mockResolvedValue(null);
  expect((await indicateursClubs([{id:"club",latitude:50.63,longitude:3.06}])).get("club")).toEqual({joueurs:3,distance:null});
  expect(mocks.origine).not.toHaveBeenCalled();
 });
 it("calcule les kilomètres depuis le lieu du visiteur connecté",async()=>{
  mocks.user.mockResolvedValue({id:"visiteur"});
  const r=await indicateursClubs([{id:"proche",latitude:50.63,longitude:3.06},{id:"loin",latitude:48.85,longitude:2.35}]);
  expect(r.get("proche")?.distance).toBe(0);
  expect(r.get("loin")?.distance).toBeGreaterThan(190);
 });
 it("n'affiche pas une distance fictive si le lieu manque",async()=>{
  mocks.user.mockResolvedValue({id:"visiteur"});mocks.origine.mockResolvedValue({data:{latitude:null,longitude:null}});
  expect((await indicateursClubs([{id:"club",latitude:50,longitude:3}])).get("club")?.distance).toBeNull();
 });
});
