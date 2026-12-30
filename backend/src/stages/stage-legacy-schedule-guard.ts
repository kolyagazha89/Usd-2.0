import {ConflictException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';

// A partially populated explicit schedule is protected too: it is not a
// legacy Moscow-time stage. Keep the same predicate at the actual SQL write.
export const legacyScheduleWhere={eventTimeZone:null,startsAt:null} as const;
function refuseLegacySchedule():never{
 throw new ConflictException({code:'STAGE_ZONED_SCHEDULE_PROTECTED',message:'У этапа задано местное время или изменился контекст расписания. Обновите карточку; старый редактор не может менять это расписание.'});
}
export function assertLegacyScheduleWritable(stage:{eventTimeZone?:string|null;startsAt?:Date|null}):void{
 if(stage.eventTimeZone!=null||stage.startsAt!=null)refuseLegacySchedule();
}
export async function legacyScheduleWrite<T>(write:()=>Promise<T>):Promise<T>{
 try{return await write()}catch(error){
  if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2025')refuseLegacySchedule();
  throw error;
 }
}
