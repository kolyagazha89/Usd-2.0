import {summarizeParticipation} from './season-participation';
describe('season participation extension',()=>{
 it('distinguishes source, cancellation, repeat appearances and current profile geography',()=>{
 const stage=[{id:'a',city:'Тюмень'},{id:'b',city:'Омск'}];
 const row=(id:string,person:string,stageId:string,source:string,status='ACTIVE',city='Тюмень')=>({id,participantId:person,stageId,source,status,participant:{city},classes:[{results:[{id:'m'}]}]});
 const p=summarizeParticipation(stage,[row('1','p','a','ON_SITE'),row('2','p','b','PRE_REGISTRATION'),row('3','q','a','IMPORT','ACTIVE','Омск'),row('4','x','a','ON_SITE','CANCELLED'),row('5','x','deleted','ON_SITE')]);
 expect(p.repeatAthletes).toBe(1);expect(p.singleStageAthletes).toBe(1);expect(p.cities).toEqual([{name:'Омск',participants:1},{name:'Тюмень',participants:1}]);expect(p.sources.find(s=>s.source==='ON_SITE')).toEqual({source:'ON_SITE',active:1,cancelled:1});expect(p.stageCities).toHaveLength(2);
 });
});
