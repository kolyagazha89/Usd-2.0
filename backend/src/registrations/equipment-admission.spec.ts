import {filledEquipmentZones,missingEquipmentRequirement,requiredEquipmentZone} from './equipment-admission';
const row=(direction:string,type:string)=>({direction,type,brand:'Тест',model:'Модель',quantity:1});
const equipment=[row('SUB','SUBWOOFER'),row('FRONT','OTHER')];
describe('read-only equipment preview matches registration admission',()=>{
 it.each([['Street','SPL','SUB'],['BFSPL Light','SPL','FRONT'],['BDW SPL','SPL','REAR'],['Bass Race 139','legacy','SUB'],['Storm-Wall','legacy','SUB'],['H1','Hurrican','SUB'],['Выставка','Экспо',null]])('%s / %s -> %s',(name,direction,expected)=>{
  const cls={name:name!,direction:{name:direction}};
  const zone=requiredEquipmentZone(cls);
  expect(zone).toBe(expected);
  expect(Boolean(missingEquipmentRequirement(cls,equipment))).toBe(zone!==null&&!filledEquipmentZones(equipment).includes(zone));
 });
 it('counts valid legacy front/rear types as the established server rule permits and never counts a broken component',()=>{
  expect(filledEquipmentZones([row('SUB','OTHER'),{...row('REAR','MIDBASS'),quantity:0},{...row('REAR','HORN'),brand:' '}])).toEqual([]);
  expect(filledEquipmentZones(equipment)).toEqual(['SUB','FRONT']);
 });
 it('uses the exact BassRace classification for required SUB equipment, independently of imported direction',()=>{
  const cyr={name:'Басс-рейс 139.9',direction:{name:'Общие'}};
  const code={name:'129.9',code:'BASS_RACE_129',direction:{name:'BFSPL'}};
  expect(requiredEquipmentZone(cyr)).toBe('SUB');expect(requiredEquipmentZone(code)).toBe('SUB');
  expect(requiredEquipmentZone({name:'Bass Racer',direction:{name:'Общие'}})).toBeNull();
  expect(missingEquipmentRequirement(cyr,[])).toContain('сабвуфер');
 });
 it('preserves code fallback on historic completion when the projection includes it',()=>{
  expect(requiredEquipmentZone({name:'Исторический класс',code:'BFSPL',direction:{name:'SPL'}})).toBe('FRONT');
 });
});
