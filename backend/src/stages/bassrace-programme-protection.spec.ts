import {protectedBassRaceClassIds} from '../common/bassrace-class';
import {resetBassRaceProgramme,strictBassRaceProgrammeSnapshot} from './stage-final-state';

describe('prospective frozen programme membership',()=>{
 it('keeps the protection across withdrawal and a smaller explicitly refrozen programme',()=>{
  const time=new Date('2097-01-02T00:00:00Z');
  const first=strictBassRaceProgrammeSnapshot(['old','kept'],time,null);
  expect(first.protectedBassRaceClassIdsV2).toEqual(['kept','old']);
  const withdrawal=resetBassRaceProgramme(first as never);
  expect(withdrawal.publishedBassRaceClassesV2).toEqual([]);
  expect(withdrawal).not.toHaveProperty('protectedBassRaceClassIdsV2');
  const persisted={...first,...withdrawal};
  const next=strictBassRaceProgrammeSnapshot(['kept','new'],time,persisted as never);
  expect(next.publishedBassRaceClassesV2).toEqual(['kept','new']);
  expect(protectedBassRaceClassIds(next)).toEqual(['kept','new','old']);
 });
});
