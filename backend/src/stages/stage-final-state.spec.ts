import {captureBassRaceProgramme} from './stage-final-state';

const cls=(id:string,name:string,code=id,direction='SPL')=>({id,name,code,directionId:direction,direction:{name:direction}});
const ordinary=cls('spl','SPL Bass Racer');
const imported=cls('imported','169.9','USD_BASS-RACE_169');
const native=cls('native','129.9','129','Bass Race');
const mock=(assigned:ReturnType<typeof cls>[],observed:ReturnType<typeof cls>[])=>({
 stageClass:{findMany:async()=>assigned.map(c=>({classId:c.id,class:c,customName:null}))},
 class:{findMany:async()=>observed},
}) as never;

describe('prospective final programme',()=>{
 it('captures every configured mandatory class, even without results, retaining exact ordinary identity',async()=>{
  const result=await captureBassRaceProgramme(mock([ordinary,imported,native],[ordinary]),'stage');
  expect(result.snapshot).toEqual({version:2,classIds:['imported','native'],otherClasses:{spl:['SPL','SPL','spl','SPL Bass Racer']}});
 });
 it('never classifies an unassigned recorded BassRace class as ordinary',async()=>{
  const result=await captureBassRaceProgramme(mock([native],[imported]),'stage');
  expect(result.incomplete).toBe(true);
  expect(result.snapshot.otherClasses).not.toHaveProperty(imported.id);
 });
 it('keeps frozen mandatory classes after removal and requires explicit review of unknown identities',async()=>{
  const initial=await captureBassRaceProgramme(mock([native,ordinary],[]),'stage');
  const late=cls('late','169.9');
  const reviewed=await captureBassRaceProgramme(mock([ordinary,late],[late]),'stage',initial.snapshot);
  expect(reviewed.snapshot.classIds).toEqual(['native']);
  expect(reviewed.changed).toBe(true);
  expect(reviewed.otherNames).toEqual(['SPL / 169.9 (late)']);
 });
});
