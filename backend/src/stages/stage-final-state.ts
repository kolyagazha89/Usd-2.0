import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';

export type StageKind='OPENING'|'REGULAR'|'FINAL'|'WINTER_CUP';
type WithKind={metadata?:{kind:string}|null};
type StageContext={id:string;seasonId:string;status:string;isDeleted:boolean};
export const stageKindOf=(stage:WithKind):StageKind=>{
 const kind=stage.metadata?.kind;
 if(kind==='OPENING'||kind==='FINAL'||kind==='WINTER_CUP')return kind;
 return 'REGULAR';
};
export const stageKindSelection={select:{kind:true}} as const;
export function publicStageKind<T extends WithKind>(row:T){
 const {metadata,...stage}=row;
 return {...stage,stageKind:stageKindOf({metadata})};
}
export function lockStageSeason(tx:Prisma.TransactionClient,seasonId:string){
 return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-stage-number'),hashtext(${seasonId}))`;
}
const active=(row:{status:string;isDeleted:boolean})=>!row.isDeleted&&['PUBLISHED','COMPLETED'].includes(row.status);

/** Call under the season lock in the same transaction as the stage write.
 * A rollback image may cancel or restore a Stage without knowing the pointer.
 * Keep exactly one DB-enforced pointer and reclaim only an inactive/mismatched
 * pointer when an authorised replacement is saved. */
export async function syncStageFinal(tx:Prisma.TransactionClient,stage:StageContext,explicit?:StageKind){
 const metadata=await tx.stageMetadata.findUnique({where:{stageId:stage.id},select:{kind:true}});
 const previous=stageKindOf({metadata}),kind=explicit??previous;
 if(explicit&&((!metadata&&kind!=='REGULAR')||(metadata&&previous!==kind))){
  await tx.stageMetadata.upsert({where:{stageId:stage.id},create:{stageId:stage.id,kind},
   update:{kind,publishedBassRaceClasses:Prisma.DbNull,programPublishedAt:null}});
 }
 if(kind!=='FINAL'||!active(stage)){
  if(metadata||kind==='FINAL')await tx.seasonActiveFinal.deleteMany({where:{stageId:stage.id,seasonId:stage.seasonId}});
  return kind;
 }
 const current=await tx.seasonActiveFinal.findUnique({where:{seasonId:stage.seasonId},
  select:{stageId:true,stage:{select:{seasonId:true,status:true,isDeleted:true,metadata:stageKindSelection}}}});
 if(current?.stageId===stage.id)return kind;
 if(current){
  if(current.stage.seasonId===stage.seasonId&&stageKindOf(current.stage)==='FINAL'&&active(current.stage)){
   throw new ConflictException('В этом сезоне уже есть опубликованный или завершённый финал. Сначала измените тип или статус прежнего финала.');
  }
  await tx.seasonActiveFinal.delete({where:{seasonId:stage.seasonId}});
 }
 await tx.seasonActiveFinal.create({data:{seasonId:stage.seasonId,stageId:stage.id}});
 return kind;
}

// Only used by the private stage detail and the explicit confirmation command.
export const stageDetailRelations={
 season:true,
 metadata:{select:{kind:true,publishedBassRaceClasses:true,programPublishedAt:true}},
 activeSeasonFinal:{select:{seasonId:true}},
 stageClasses:{where:{isActive:true},orderBy:[{sortOrder:'asc'},{classId:'asc'}],
  include:{class:{include:{direction:true}}}},
} satisfies Prisma.StageInclude;

export const isBassRace=(name:string)=>name.toLowerCase().replace(/[\s_-]/g,'')==='bassrace';

export function pendingBassRaceProgramme(stage:Prisma.StageGetPayload<{include:typeof stageDetailRelations}>){
 const meta=stage.metadata;
 if(stage.status!=='COMPLETED'||!stage.resultsPublishedAt||meta?.kind!=='FINAL'||
    stage.activeSeasonFinal?.seasonId!==stage.seasonId)return;
 // An intentionally frozen empty programme is not a missing programme.
 if(meta.publishedBassRaceClasses!=null&&meta.programPublishedAt?.getTime()===stage.resultsPublishedAt.getTime())return;
 const rows=stage.stageClasses.filter(row=>isBassRace(row.class.direction.name));
 if(!rows.length)return;
 const classes=rows.map(row=>row.customName?.trim()||row.class.name);
 const classIds=rows.map(row=>row.classId);
 const revision=createHash('sha256').update(JSON.stringify([
  stage.id,stage.seasonId,stage.resultsPublishedAt,stage.updatedAt,classIds,classes,
 ])).digest('hex');
 return {classIds,classes,revision};
}
