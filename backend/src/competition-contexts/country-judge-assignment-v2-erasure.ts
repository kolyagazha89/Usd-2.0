import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {countryJudgeV2ModeSelected} from './country-judge-assignment-v2-gate';
export type CountryJudgeV2ErasureRow={operationId:string;assignmentId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string};
const invalid=()=>new ConflictException('Не удалось проверить журнал назначений судей V2. Удаление не выполнено.');
/** Historical pinned schema remains readable with V2 mode off. Missing or
 * malformed schema can never hide V2 receipts when the mode is selected. */
export async function countryJudgeV2ErasureSnapshot(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string):Promise<CountryJudgeV2ErasureRow[]>{
 const schema=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryJudgeAssignmentOperation"') IS NOT NULL AS present`;
 if(schema.length!==1||typeof schema[0].present!=='boolean'||countryJudgeV2ModeSelected()&&!schema[0].present)throw invalid();
 if(!schema[0].present)return [];
 const rows=await tx.$queryRaw<CountryJudgeV2ErasureRow[]>`SELECT "operationId"::text,"assignmentId"::text,"userId","actorId",generation,"receiptDigest" FROM "CountryJudgeAssignmentOperation" WHERE "userId"=${userId} OR "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`;
 if(!Array.isArray(rows)||rows.length>10000||rows.some(r=>!r||r.userId!==userId&&r.actorId!==userId||!Number.isSafeInteger(r.generation)||r.generation<1||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw invalid();return rows;
}
/** V1 draft UI/service must not offer a second, incompatible lifecycle for an
 * already-scoped V2 judge (including a judge whose last assignment was revoked). */
export async function hasCountryJudgeV2History(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string){
 const schema=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryJudgeAssignmentOperation"') IS NOT NULL AS present`;
 if(schema.length!==1||typeof schema[0].present!=='boolean'||countryJudgeV2ModeSelected()&&!schema[0].present)throw invalid();
 if(!schema[0].present)return false;
 const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" WHERE "userId"=${userId}) AS present`;
 if(rows.length!==1||typeof rows[0].present!=='boolean')throw invalid();return rows[0].present;
}
