import { Prisma } from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';

type Reader=Pick<PrismaService,'$queryRaw'>;
type RecordFilters={current?:boolean;participantId?:string;carId?:string;participantIds?:readonly string[];reportSeasonIds?:readonly string[];stageNumbers?:readonly number[]};

/** One canonical provenance query, not independent ORM relation predicates.
 * Nullable historical owner/stage/season scalars may be absent, never conflict.
 * A detached record requires a real Russian stage, except a report explicitly
 * scoped to a verified historical season which already admitted season-only rows.
 */
function recordProof(filters:RecordFilters) {
 const explicitReport=filters.reportSeasonIds!==undefined;
 return Prisma.sql`
 FROM "Record" rec
 LEFT JOIN "Result" score ON score.id=rec."resultId"
 LEFT JOIN "Registration" reg ON reg.id=score."registrationId"
 LEFT JOIN "RegistrationClass" rc ON rc.id=score."registrationClassId"
 LEFT JOIN "RegistrationNumber" rn ON rn.id=rc."numberId"
 LEFT JOIN "Stage" rs ON rs.id=reg."stageId"
 LEFT JOIN "Stage" ds ON ds.id=rec."stageId"
 JOIN "Season" s ON s.id=COALESCE(rs."seasonId",ds."seasonId",rec."seasonId")
 WHERE (rec."seriesCode" IS NULL OR rec."seriesCode"='RU')
   AND (s."seriesCode" IS NULL OR s."seriesCode"='RU')
   AND (rec."seasonId" IS NULL OR rec."seasonId"=s.id)
   AND (rec."stageId" IS NULL OR (ds.id=rec."stageId" AND ds."seasonId"=s.id))
   AND ((
    rec."resultId" IS NOT NULL AND score.id=rec."resultId"
    AND reg.id=score."registrationId" AND rc.id=score."registrationClassId"
    AND rc."registrationId"=reg.id AND rn.id=rc."numberId"
    AND rn."registrationId"=reg.id AND rn."stageId"=reg."stageId"
    AND rs.id=reg."stageId" AND rs."seasonId"=s.id
    AND rc."classId"=rec."classId"
    AND (rec."stageId" IS NULL OR rec."stageId"=rs.id)
    AND (rec."participantId" IS NULL OR rec."participantId"=reg."participantId")
    AND (rec."carId" IS NULL OR rec."carId"=reg."carId")
   ) OR (
    rec."resultId" IS NULL AND (ds.id IS NOT NULL
       ${explicitReport?Prisma.sql`OR (rec."stageId" IS NULL AND rec."seasonId" IS NOT NULL)`:Prisma.empty})
   ))
   ${filters.current?Prisma.sql`AND rec."isCurrent"`:Prisma.empty}
   ${filters.participantId!==undefined?Prisma.sql`AND rec."participantId"=${filters.participantId}`:Prisma.empty}
   ${filters.carId!==undefined?Prisma.sql`AND rec."carId"=${filters.carId}`:Prisma.empty}
   ${filters.participantIds?.length?Prisma.sql`AND rec."participantId" IN (${Prisma.join([...filters.participantIds])})`:Prisma.empty}
   ${filters.reportSeasonIds?.length?Prisma.sql`AND rec."seasonId" IN (${Prisma.join([...filters.reportSeasonIds])})`:Prisma.empty}
   ${filters.stageNumbers?.length?Prisma.sql`AND NOT ds."isDeleted" AND ds."stageNumber" IN (${Prisma.join([...filters.stageNumbers])})`:Prisma.empty}
 `;
}
function empty(filters:RecordFilters){return filters.participantIds?.length===0||filters.reportSeasonIds?.length===0;}
export async function countRussianRecords(db:Reader,filters:RecordFilters={}):Promise<number>{
 if(empty(filters))return 0;
 const [row]=await db.$queryRaw<{count:number}[]>(Prisma.sql`SELECT COUNT(*)::int AS count ${recordProof(filters)}`);
 return row?.count??0;
}
export async function readRussianRecordIds(db:Reader,filters:RecordFilters={}):Promise<string[]>{
 if(empty(filters))return [];
 const rows=await db.$queryRaw<{id:string}[]>(Prisma.sql`SELECT rec.id ${recordProof(filters)}`);
 return rows.map(row=>row.id);
}
export async function readRussianRecordParticipantRows(db:Reader,ids:readonly string[]){
 if(!ids.length)return [];
 return db.$queryRaw<{participantId:string}[]>(Prisma.sql`SELECT rec."participantId" ${recordProof({participantIds:ids,current:true})}`);
}
