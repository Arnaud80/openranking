import {afterEach,describe,it,expect,vi} from "vitest";
import {chercherAdressesClub,chercherVillesClub} from "./club-adresse";
afterEach(()=>vi.unstubAllGlobals());
const rue=(citycode:string,name:string,type="street")=>({properties:{id:`${citycode}_${name}`,name,label:`${name} 59000 Lille`,postcode:"59000",city:"Lille",citycode,type},geometry:{coordinates:[3.06,50.63]}});
describe("adresse du club par ville puis rue",()=>{
 it("ne propose que les rues de la commune et du préfixe demandé",async()=>{
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({features:[rue("59350","Rue Pasteur"),rue("33063","Rue Pasteur"),rue("59350","Rue Nationale"),rue("59350","Rue Pasteur","housenumber")]})});vi.stubGlobal("fetch",fetcher);
  expect((await chercherAdressesClub("Pas","59350")).map(r=>r.rue)).toEqual(["Rue Pasteur"]);
  const u=fetcher.mock.calls[0][0] as URL;expect(u.searchParams.get("citycode")).toBe("59350");expect(u.searchParams.get("type")).toBe("street");
 });
 it("accepte les arrondissements de Paris pour la commune Paris",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>({features:[rue("75115","Rue Pasteur"),rue("33063","Rue Pasteur")]})}));
  expect((await chercherAdressesClub("Pas","75056"))).toHaveLength(1);
 });
 it("filtre les villes sur le début du nom sans tenir compte des accents",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>[{code:"59163",nom:"Croix",codesPostaux:["59170"]},{code:"59350",nom:"Lille",codesPostaux:["59000"]}]}));
  expect((await chercherVillesClub("cro")).map(v=>v.nom)).toEqual(["Croix"]);
 });
 it("issue #286 : tirets et espaces équivalents dans la recherche de ville",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>[{code:"80782",nom:"Vaux-en-Amiénois",codesPostaux:["80260"]},{code:"59350",nom:"Lille",codesPostaux:["59000"]}]}));
  expect((await chercherVillesClub("Vaux en amiénois")).map(v=>v.nom)).toEqual(["Vaux-en-Amiénois"]);
  expect((await chercherVillesClub("vaux-en")).map(v=>v.nom)).toEqual(["Vaux-en-Amiénois"]);
  expect((await chercherVillesClub("VAUX EN AMIÉNOIS")).map(v=>v.nom)).toEqual(["Vaux-en-Amiénois"]);
  expect((await chercherVillesClub("lille")).map(v=>v.nom)).toEqual(["Lille"]);
  // le matching reste un préfixe : pas de recherche « contient » élargie
  expect((await chercherVillesClub("amienois")).map(v=>v.nom)).toEqual([]);
 });
 it("n'appelle pas le référentiel avant deux caractères",async()=>{
  const f=vi.fn();vi.stubGlobal("fetch",f);expect(await chercherAdressesClub("r","59350")).toEqual([]);expect(await chercherVillesClub("c")).toEqual([]);expect(f).not.toHaveBeenCalled();
 });
});
