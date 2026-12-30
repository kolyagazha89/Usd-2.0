import {jest} from '@jest/globals';
import {StagesService} from './stages.service';

const fixture = (id:number, name='Этап USD') => ({id:'stage-'+id,seasonId:'season',stageNumber:id,name,city:'Тюмень',venue:null,address:null,date:new Date('2026-10-10'),description:null,status:'COMPLETED',registrationOpen:false,resultsPublishedAt:null,season:{year:2026}});
function setup(rows:ReturnType<typeof fixture>[]) {
 const findMany=jest.fn(async (args:{cursor?:{id:string};take?:number})=>{
  if(args.take===undefined)return rows;
  const start=args.cursor?rows.findIndex(row=>row.id===args.cursor?.id)+1:0;
  return rows.slice(start,start+args.take);
 });
 const prisma={season:{findMany:async()=>[{year:2026},{year:2025}]},stage:{findMany,findFirst:async(args:any)=>rows.find(row=>row.id===args.where.AND[1].id)??null}};
 return {service:new StagesService(prisma as never,{} as never),findMany};
}
it('returns only one bounded calendar page and resumes without duplicate or missing stages',async()=>{
 const rows=Array.from({length:27},(_,i)=>fixture(i+1));
 const {service,findMany}=setup(rows);
 const first=await service.findPublishedCalendar({});
 expect(first.data.map(s=>s.id)).toEqual(rows.slice(0,12).map(s=>s.id));
 expect(first.nextCursor).toBe('stage-12');
 expect(first.seasons).toEqual([2026,2025]);
 const second=await service.findPublishedCalendar({cursor:first.nextCursor!});
 const third=await service.findPublishedCalendar({cursor:second.nextCursor!});
 expect([...first.data,...second.data,...third.data].map(s=>s.id)).toEqual(rows.map(s=>s.id));
 expect(third.nextCursor).toBeNull();
 expect(findMany.mock.calls.filter(([args])=>args.take!==undefined).every(([args])=>args.take===13)).toBe(true);
 expect(findMany.mock.calls[1][0]).toMatchObject({where:{isDeleted:false,status:{in:['PUBLISHED','COMPLETED']},season:{year:2026,OR:[{seriesCode:'RU'},{seriesCode:null}]}},orderBy:[{date:'desc'},{stageNumber:'asc'},{id:'asc'}]});
});
it('search scans bounded batches, normalizes ё and resumes at the last matching stage',async()=>{
 const rows=Array.from({length:110},(_,i)=>fixture(i+1,i%4===0?'Ёлки USD':'Другой этап'));
 const {service,findMany}=setup(rows);
 const first=await service.findPublishedCalendar({season:'ALL',q:'елки тюмень'});
 expect(first.data).toHaveLength(12);
 const second=await service.findPublishedCalendar({season:'ALL',q:'елки тюмень',cursor:first.nextCursor!});
 expect(second.data[0]?.id).toBe('stage-49');
 expect(findMany.mock.calls.filter(([args])=>args.take!==undefined).every(([args])=>args.take===48)).toBe(true);
});
it('keeps published visibility, selected season, saved IDs and open-date filters on the database query',async()=>{
 const {service,findMany}=setup([]);
 await service.findPublishedCalendar({season:'2025',status:'open',day:'2025-11-09',ids:'stage-1,stage-2'});
 expect(findMany.mock.calls[1][0]).toMatchObject({where:{isDeleted:false,status:'PUBLISHED',registrationOpen:true,season:{year:2025,OR:[{seriesCode:'RU'},{seriesCode:null}]},date:{gte:new Date('2025-11-09')},id:{in:['stage-1','stage-2']}}});
 await service.findPublishedCalendar({season:'ALL',ids:''});
 expect(findMany.mock.calls[3][0]).toMatchObject({where:{id:{in:[]}}});
 expect(await service.findPublishedCalendar({season:'1999'})).toEqual({data:[],nextCursor:null,seasons:[2026,2025]});
 expect(findMany).toHaveBeenCalledTimes(4);
});

it('projects authoritative legacy or zoned schedule without changing calendar ranking or date',async()=>{
 const old=Object.assign(fixture(1),{startTimeMsk:'00:30',hostCountryCode:'RU',eventTimeZone:null,startsAt:null});
 const zoned=Object.assign(fixture(2),{startTimeMsk:'10:00',hostCountryCode:'RU',eventTimeZone:'Asia/Yekaterinburg',startsAt:new Date('2026-10-09T19:30Z')});
 const {service,findMany}=setup([old,zoned]);
 const result=await service.findPublishedCalendar({});
 expect(result.data).toMatchObject([
  {id:old.id,date:old.date,startTimeMsk:'00:30',schedule:{status:'LEGACY_MSK',calendarDate:'2026-10-10',startsAt:'2026-10-09T21:30:00.000Z'}},
  {id:zoned.id,date:zoned.date,startTimeMsk:'10:00',schedule:{status:'ZONED',calendarDate:'2026-10-10',localTime:'00:30',startsAt:'2026-10-09T19:30:00.000Z'}},
 ]);
 expect(findMany.mock.calls[1][0]).toMatchObject({select:{startTimeMsk:true,hostCountryCode:true,eventTimeZone:true,startsAt:true}});
});
