import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import {isBassRaceClass} from '../common/bassrace-class';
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


const labelSelection={id:true,code:true,name:true,directionId:true,direction:{select:{name:true}}} satisfies Prisma.ClassSelect;
type ClassLabel=Prisma.ClassGetPayload<{select:typeof labelSelection}>;
type Programme={version:2;classIds:string[];otherClasses:Record<string,string[]>};
const identity=(cls:ClassLabel)=>[cls.directionId,cls.direction.name,cls.code,cls.name];
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function priorProgramme(value:unknown):Programme|undefined{
 if(!value||typeof value!=='object'||Array.isArray(value))return;
 const p=value as Partial<Programme>;
 if(p.version!==2||!Array.isArray(p.classIds)||!p.classIds.every(id=>typeof id==='string')||
   !p.otherClasses||typeof p.otherClasses!=='object'||Array.isArray(p.otherClasses))return;
 return p as Programme;
}
/** Capture configured classes, including empty classes, and the ordinary classes
 * already present in official results. A BassRace result outside the reviewed
 * assignments is intentionally not accepted as ordinary, so King stays blocked. */
export async function captureBassRaceProgramme(db:Pick<Prisma.TransactionClient,'class'|'stageClass'>,stageId:string,previous?:Programme){
 const assigned=await db.stageClass.findMany({where:{stageId,isActive:true},select:{classId:true,customName:true,class:{select:labelSelection}},orderBy:{classId:'asc'}});
 const observed=await db.class.findMany({where:{registrations:{some:{registration:{stageId,status:'ACTIVE'},results:{some:{}}}}},select:labelSelection,orderBy:{id:'asc'}});
 const mandatory=new Set([...(previous?.classIds??[]),...assigned.filter(row=>isBassRaceClass(row.class)).map(row=>row.classId)]);
 const labels=new Map([...assigned.map(row=>[row.classId,row.class] as const),...observed.map(cls=>[cls.id,cls] as const)]);
 const others:Record<string,string[]>=Object.create(null);
 for(const [id,cls] of [...labels].sort(([a],[b])=>a.localeCompare(b))){
  if(!mandatory.has(id)&&!isBassRaceClass(cls))others[id]=identity(cls);
 }
 const snapshot:Programme={version:2,classIds:[...mandatory].sort(),otherClasses:others};
 const incomplete=observed.some(cls=>isBassRaceClass(cls)&&!mandatory.has(cls.id));
 const changed=previous&&[...labels].some(([id,cls])=>!previous.classIds.includes(id)&&!same(previous.otherClasses[id],identity(cls)));
 // Do not remove frozen mandatory classes when an assignment becomes inactive.
 const names=snapshot.classIds.map(id=>assigned.find(row=>row.classId===id)?.customName?.trim()||labels.get(id)?.name||id);
 return {snapshot,names,incomplete,changed,
  otherNames:[...labels].filter(([id])=>Object.prototype.hasOwnProperty.call(others,id)&&(!previous||!same(previous.otherClasses[id],others[id]))).map(([,cls])=>cls.direction.name+' / '+cls.name+' ('+cls.code+')')};
}

export async function pendingBassRaceProgramme(db:Pick<Prisma.TransactionClient,'class'|'stageClass'>,stage:Prisma.StageGetPayload<{include:typeof stageDetailRelations}>){
 const meta=stage.metadata;
 if(stage.status!=='COMPLETED'||!stage.resultsPublishedAt||meta?.kind!=='FINAL'||
    stage.activeSeasonFinal?.seasonId!==stage.seasonId)return;
 const current=meta.programPublishedAt?.getTime()===stage.resultsPublishedAt.getTime();
 const previous=current?priorProgramme(meta.publishedBassRaceClasses):undefined;
 // Existing published v1 history is never implicitly reinterpreted.
 if(current&&meta.publishedBassRaceClasses!=null&&!previous)return;
 const captured=await captureBassRaceProgramme(db,stage.id,previous);
 if(captured.incomplete||!captured.snapshot.classIds.length||
   (previous&&!captured.changed))return;
 const {snapshot,names,otherNames}=captured;
 const revision=createHash('sha256').update(JSON.stringify([
  stage.id,stage.seasonId,stage.resultsPublishedAt,stage.updatedAt,snapshot,names,otherNames,
 ])).digest('hex');
 return {snapshot,classes:names,otherNames,revision};
}
