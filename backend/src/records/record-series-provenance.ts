import type { Prisma } from '../generated/prisma/client';
import { russianResultWhere, russianStageWhere, russianRegistrationClassWhere } from '../common/sporting-scope';

// Only linked, published Russian records can be projected publicly in this
// phase. Legacy NULL is RU only because non-RU writes remain forbidden.
export function russianPublicRecordWhere(seasonId?:string): Prisma.RecordWhereInput {
  return {
    OR: [{seriesCode:'RU'},{seriesCode:null}],
    result:{registrationClass:russianRegistrationClassWhere(),registration:{stage:{
      ...russianStageWhere(), ...(seasonId?{seasonId}:{}), isDeleted:false,
      status:{in:['PUBLISHED','COMPLETED']}, resultsPublishedAt:{not:null},
    }}},
  };
}

/** A broad indexed database filter; exact cross-table identity is proved from
 * the projected relations before returning a row. Detached records remain
 * eligible only with an actual RU stage, not a bare legacy NULL. */
export function russianAdminRecordWhere():Prisma.RecordWhereInput {
 return {AND:[
   {OR:[{seriesCode:'RU'},{seriesCode:null}]},
   {OR:[{result:russianResultWhere()},{resultId:null,stage:russianStageWhere()}]},
   {OR:[{stageId:null},{stage:russianStageWhere()}]},
 ]};
}
type StageProof={id?:string;seasonId?:string;season?:{id?:string;seriesCode?:string|null}|null};
type ResultProof={
 id?:string;registrationId?:string;registrationClassId?:string;
 registration?:{id?:string;stageId?:string;participantId?:string;carId?:string;participant?:{id?:string}|null;car?:{id?:string}|null;stage?:StageProof|null}|null;
 registrationClass?:{id?:string;registrationId?:string;classId?:string;class?:{id?:string}|null;numberId?:string;number?:{id?:string;registrationId?:string;stageId?:string}|null}|null;
};
type RecordScalarProof={resultId?:string|null;seriesCode?:string|null;classId?:string;stageId?:string|null;seasonId?:string|null;participantId?:string|null;carId?:string|null};
type RecordProvenance=RecordScalarProof & {stage?:StageProof|null;result?:ResultProof|null};
function ru(series:string|null|undefined){return series===null||series==='RU';}
function source(result:ResultProof|null|undefined) {
 const reg=result?.registration,stage=reg?.stage,season=stage?.season,entry=result?.registrationClass,number=entry?.number;
 const classId=entry?.classId??entry?.class?.id;
 if(!result?.id||!reg?.id||result.registrationId!==reg.id||
    !entry?.id||result.registrationClassId!==entry.id||entry.registrationId!==reg.id||
    !classId||(entry.class?.id!==undefined&&entry.class.id!==classId)||
    !stage?.id||(reg.stageId!==undefined&&reg.stageId!==stage.id)||
    !season?.id||stage.seasonId!==season.id||!ru(season.seriesCode)||
    !number?.id||(entry.numberId!==undefined&&entry.numberId!==number.id)||
    number.registrationId!==reg.id||number.stageId!==stage.id) return null;
 return {id:result.id,classId,stageId:stage.id,seasonId:season.id,
  participantId:reg.participantId??reg.participant?.id,carId:reg.carId??reg.car?.id};
}
function matches(record:RecordScalarProof,ref:NonNullable<ReturnType<typeof source>>) {
 return record.resultId===ref.id&&record.classId===ref.classId&&ru(record.seriesCode)&&
  (record.stageId==null||record.stageId===ref.stageId)&&
  (record.seasonId==null||record.seasonId===ref.seasonId)&&
  (record.participantId==null||record.participantId===ref.participantId)&&
  (record.carId==null||record.carId===ref.carId);
}

/** Denormalized legacy IDs cannot override the canonical result provenance.
 * Contradictory or detached rows are excluded from public reads, not deleted.
 */
export function isProvenRussianRecord(record:RecordProvenance, seasonId?:string):boolean {
 const ref=source(record.result);
 if(!ref||!matches(record,ref))return false;
 if(record.stageId!=null&&(record.stage?.id!==ref.stageId||record.stage.seasonId!==ref.seasonId))return false;
 if(record.stageId==null&&record.stage!=null)return false;
 return seasonId===undefined||ref.seasonId===seasonId;
}
export function isRussianAdminRecord(record:RecordProvenance):boolean {
 if(record.resultId!==null)return isProvenRussianRecord(record);
 const stage=record.stage, season=stage?.season;
 return record.result===null&&ru(record.seriesCode)&&!!stage?.id&&record.stageId===stage.id&&
   !!season?.id&&stage.seasonId===season.id&&ru(season.seriesCode)&&(record.seasonId==null||record.seasonId===season.id);
}

/** Public/admin Result embeds record scalars. Validate them against the exact
 * parent result and keep projection only, never filter mutation-side rows. */
export function filterEmbeddedRussianRecords(result:ResultProof&{records?:RecordScalarProof[]}):unknown[]|undefined {
 if(!Array.isArray(result.records))return undefined;
 const ref=source(result);
 return ref?result.records.filter(record=>matches(record,ref)):[];
}
export function withRussianEmbeddedRecords<T>(row:T):T{
 if(!row||typeof row!=='object')return row;
 const records=filterEmbeddedRussianRecords(row as Parameters<typeof filterEmbeddedRussianRecords>[0]);
 return records===undefined?row:{...row,records};
}
