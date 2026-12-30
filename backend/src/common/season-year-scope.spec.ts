import {jest} from '@jest/globals';
import {findRussianSeasonByYear,ensureRussianSeasonByYear} from './season-year-scope';
const ru={id:'ru',year:2027,seriesCode:'RU'};
const legacy={id:'old',year:2026,seriesCode:null};
const foreign={id:'kz',year:2027,seriesCode:'KZ'};
const rows=(fixtures:any[])=>{
 const findMany=jest.fn<any>().mockImplementation(async ({where}:any)=>fixtures.filter(item=>item.year===where.year&&(item.seriesCode==='RU'||item.seriesCode===null)).slice(0,2));
 const create=jest.fn<any>().mockResolvedValue(ru),$executeRaw=jest.fn<any>().mockResolvedValue(1);
 const tx:any={season:{findMany,create},$executeRaw};
 const db:any={...tx,$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 return {db,tx,findMany,create,$executeRaw};
};
describe('phase 4 legacy Russian year lookup, independent of global unique index',()=>{
 it('returns exact RU or legacy NULL, never another series of the same year',async()=>{
  const {db,findMany}=rows([foreign,ru,legacy]);
  expect(await findRussianSeasonByYear(db,2027)).toEqual(ru);
  expect(await findRussianSeasonByYear(db,2026)).toEqual(legacy);
  expect(findMany).toHaveBeenLastCalledWith({where:{year:2026,OR:[{seriesCode:'RU'},{seriesCode:null}]},take:2});
  expect(await findRussianSeasonByYear(rows([foreign]).db,2027)).toBeNull();
 });
 it('rejects ambiguous historical RU/null rows rather than silently selecting one',async()=>{
  const {db}=rows([ru,{...ru,id:'legacy-duplicate',seriesCode:null}]);
  await expect(findRussianSeasonByYear(db,2027)).rejects.toMatchObject({status:409});
 });
 it('takes a year/series lock for import ensure; preserves existing rows, never global upserts',async()=>{
  const {db,create,$executeRaw}=rows([foreign,ru]);
  expect(await ensureRussianSeasonByYear(db,{year:2027,name:'Archive'})).toEqual(ru);
  expect($executeRaw).toHaveBeenCalledTimes(1);expect(create).not.toHaveBeenCalled();
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'ReadCommitted'});
 });
 it('creates only explicit RU and translates global-year transitional collision without repointing a foreign row',async()=>{
  const {db,create}=rows([foreign]);
  create.mockRejectedValueOnce({code:'P2002'});
  await expect(ensureRussianSeasonByYear(db,{year:2027,name:'Archive'})).rejects.toMatchObject({status:409});
  expect(create).toHaveBeenCalledWith({data:{year:2027,name:'Archive',seriesCode:'RU'}});
 });
});
