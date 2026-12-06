import { describe,it,expect } from "vitest";
import { INFORMATIONS_CLUB_VIDES, validerInformationsClub } from "./club-fiche";
describe("validation des fiches clubs",()=>{
  it("utilise le téléphone du club seulement si WhatsApp est coché",()=>{
    const infos={...INFORMATIONS_CLUB_VIDES,telephone:"06 12 34 56 78",whatsappDisponible:true};
    expect(validerInformationsClub(infos).whatsapp).toBe(infos.telephone);
    expect(validerInformationsClub({...infos,whatsappDisponible:false}).whatsapp).toBe("");
    expect(()=>validerInformationsClub({...infos,telephone:""})).toThrow();
  });
  it("refuse les liens exécutables et les faux domaines sociaux",()=>{
    expect(()=>validerInformationsClub({...INFORMATIONS_CLUB_VIDES,site:"javascript:alert(1)"})).toThrow();
    expect(()=>validerInformationsClub({...INFORMATIONS_CLUB_VIDES,facebook:"https://facebook.com.attacker.example/"})).toThrow();
    expect(()=>validerInformationsClub({...INFORMATIONS_CLUB_VIDES,site:"https://user:password@example.org"})).toThrow();
  });
  it("refuse des terrains négatifs, fractionnaires et les surfaces répétées",()=>{
    const terrain={surface:"Béton poreux",couverts:0,exterieurs:2};
    for(const terrains of [[{...terrain,couverts:-1}],[{...terrain,couverts:1.5}],[terrain,terrain]])expect(()=>validerInformationsClub({...INFORMATIONS_CLUB_VIDES,terrains})).toThrow();
  });
  it("préserve les contacts publics et valide les personnes associées",()=>{
    const bureau=[{prenom:" Anne ",nom:" Martin ",fonction:"Présidente",userId:"00000000-0000-4000-8000-000000000001"}];
    expect(validerInformationsClub({...INFORMATIONS_CLUB_VIDES,bureau}).bureau[0].prenom).toBe("Anne");
    expect(()=>validerInformationsClub({...INFORMATIONS_CLUB_VIDES,bureau:[{...bureau[0],userId:"fake"}]})).toThrow();
    expect(()=>validerInformationsClub({...INFORMATIONS_CLUB_VIDES,bureau:[{...bureau[0],fonction:""}]})).toThrow();
  });
});
