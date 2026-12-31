import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_VALUE,COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_VALUE} from './country-partner-calendar-zone-policy';
import {COUNTRY_CALENDAR_WITHDRAWAL_GATE,COUNTRY_CALENDAR_WITHDRAWAL_VALUE} from './country-partner-calendar-withdrawal-proof';
type ZoneAct={operationId:string;countryCode:string;actorId:string;receiptDigest:string;generation:number};
type PublishAct={operationId:string;stageId:string;actorId:string;receiptDigest:string};
export type CountryPartnerCalendarErasure={zoneActs:ZoneAct[];publicationActs:PublishAct[];withdrawalActs:PublishAct[]};
const invalid=()=>new ConflictException('Не удалось проверить журнал публикаций календаря. Удаление не выполнено.');
export async function countryPartnerCalendarErasureSnapshot(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string):Promise<CountryPartnerCalendarErasure>{
 const flags=process.env[COUNTRY_CALENDAR_PUBLICATION_GATE]===COUNTRY_CALENDAR_PUBLICATION_VALUE||process.env[COUNTRY_ZONE_POLICY_GATE]===COUNTRY_ZONE_POLICY_VALUE;
 const schema=await tx.$queryRaw<{zones:boolean;publications:boolean;withdrawals:boolean}[]>`SELECT to_regclass('public."CountryPartnerCalendarZonePolicy"') IS NOT NULL AS zones,to_regclass('public."CountryPartnerStageCalendarPublication"') IS NOT NULL AS publications,to_regclass('public."CountryPartnerStageCalendarWithdrawal"') IS NOT NULL AS withdrawals`;
 if(schema.length!==1||typeof schema[0].zones!=='boolean'||typeof schema[0].publications!=='boolean'||typeof schema[0].withdrawals!=='boolean'||schema[0].zones!==schema[0].publications||flags&&!schema[0].zones||schema[0].withdrawals&&!schema[0].publications||process.env[COUNTRY_CALENDAR_WITHDRAWAL_GATE]===COUNTRY_CALENDAR_WITHDRAWAL_VALUE&&!schema[0].withdrawals)throw invalid();
 const zoneActs=schema[0].zones?await tx.$queryRaw<ZoneAct[]>`SELECT "operationId"::text,"countryCode","actorId","receiptDigest",generation FROM "CountryPartnerCalendarZonePolicy" WHERE "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`:[];
 const publicationActs=schema[0].publications?await tx.$queryRaw<PublishAct[]>`SELECT "operationId"::text,"stageId","actorId","receiptDigest" FROM "CountryPartnerStageCalendarPublication" WHERE "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`:[];
 const withdrawalActs=schema[0].withdrawals?await tx.$queryRaw<PublishAct[]>`SELECT "operationId"::text,"stageId","actorId","receiptDigest" FROM "CountryPartnerStageCalendarWithdrawal" WHERE "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`:[];
 if(!Array.isArray(zoneActs)||!Array.isArray(publicationActs)||!Array.isArray(withdrawalActs)||zoneActs.length>10000||publicationActs.length>10000||withdrawalActs.length>10000||zoneActs.some(r=>!r||!Number.isSafeInteger(r.generation)||r.generation<1)||[...zoneActs,...publicationActs,...withdrawalActs].some(r=>!r||r.actorId!==userId||typeof r.receiptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw invalid();
 return {zoneActs,publicationActs,withdrawalActs};
}
