import {BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {russianSeasonWhere} from './sporting-scope';

type YearReader=Pick<PrismaService,'season'>;
type YearWriter=Pick<PrismaService,'season'|'$transaction'>;
type SeasonSeed=Omit<Prisma.SeasonUncheckedCreateInput,'seriesCode'>;
/** Historical NULL means legacy RU in this phase; a year is not a global ID.
 * Keep ambiguity rejection until the normalized unique database key is active.
 */
export async function findRussianSeasonByYear(db:YearReader,year:number) {
 const rows=await db.season.findMany({where:{year,...russianSeasonWhere()},take:2});
 if(rows.length>1)throw new ConflictException('Год соответствует нескольким сезонам России');
 return rows[0]??null;
}
function uniqueViolation(error:unknown){return !!error&&typeof error==='object'&&'code' in error&&error.code==='P2002';}
async function createOrRead(db:YearWriter,data:SeasonSeed,existingAllowed:boolean){
 try{
  return await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-season-year:RU'),${data.year}::int)`;
   const existing=await findRussianSeasonByYear(tx,data.year);
   if(existing){
    if(existingAllowed)return existing;
    throw new BadRequestException(`Сезон ${data.year} уже существует`);
   }
   return tx.season.create({data:{...data,seriesCode:'RU'}});
  },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
 }catch(error){
  if(!uniqueViolation(error))throw error;
  // Old writers or the still-active global year key may reject this insert.
  // Never recover by returning a season from another series.
  const existing=await findRussianSeasonByYear(db,data.year);
  if(existing&&existingAllowed)return existing;
  if(existing)throw new BadRequestException(`Сезон ${data.year} уже существует`);
  throw new ConflictException('Год занят другой спортивной серией; переход на региональные сезоны ещё не завершён');
 }
}
export function ensureRussianSeasonByYear(db:YearWriter,data:SeasonSeed){return createOrRead(db,data,true);}
export function createRussianSeasonByYear(db:YearWriter,data:SeasonSeed){return createOrRead(db,data,false);}
