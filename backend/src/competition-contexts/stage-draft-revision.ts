import type {Prisma} from '../generated/prisma/client';

export type StageDraftStamp={dateText:string;updatedAtText:string};
export const isCanonicalStageInstant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export async function readScopedStageStamp(tx:Prisma.TransactionClient,stageId:string):Promise<StageDraftStamp|null>{
 // Stage.date is a civil timestamp without zone. updatedAt is timestamptz;
 // independently deparse UTC text rather than trusting PrismaPg's offset
 // normalization on a non-UTC session. CAS remains identical across zones.
 const rows=await tx.$queryRaw<{id:string;dateText:string;updatedAtText:string}[]>`
  SELECT id,CASE WHEN isfinite(date) AND date>='0001-01-01'::timestamp AND date<'10000-01-01'::timestamp THEN to_char(date,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE 'INVALID' END AS "dateText",
   CASE WHEN isfinite("updatedAt") AND "updatedAt">='0001-01-01T00:00:00Z'::timestamptz AND "updatedAt"<'10000-01-01T00:00:00Z'::timestamptz THEN to_char("updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE 'INVALID' END AS "updatedAtText"
  FROM public."Stage" WHERE id=${stageId}`;
 return rows.length===1&&rows[0].id===stageId&&isCanonicalStageInstant(rows[0].dateText)&&isCanonicalStageInstant(rows[0].updatedAtText)?{dateText:rows[0].dateText,updatedAtText:rows[0].updatedAtText}:null;
}
