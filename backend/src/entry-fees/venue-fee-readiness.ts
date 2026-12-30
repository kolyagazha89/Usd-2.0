import {ConflictException,ForbiddenException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {entryFeeCentralReady} from './entry-fee-readiness';

type ReadDb=Pick<Prisma.TransactionClient,'$queryRaw'>;
type Env=Readonly<Record<string,string|undefined>>;

/** New signed v1 authorization is incompatible with enabled central fees.
 * Even after disabling the gate, an existing immutable fee cycle freezes the
 * stage against fee-unaware v1 transport. Caller rechecks under stage lock. */
export async function assertVenueV1ExportAllowed(db:ReadDb,stageId:string,env:Env=process.env):Promise<void>{
  if(env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Экспорт этапа доступен только на центральном сервере');
  if(entryFeeCentralReady(env))throw new ConflictException({code:'VENUE_V1_FEES_ENABLED',
    message:'Новые пакеты офлайн-сервера v1 недоступны при включённых взносах. Ранее выданные пакеты сохраняются для сверки.'});
  await assertVenueV1ReplayStageAllowed(db,stageId,env);
}

/** Early central check before pairing a verified v1 return device; raw SQL
 * adapters must repeat under the trusted session/stage lock. */
export async function assertVenueV1ReplayStageAllowed(db:ReadDb,stageId:string,env:Env=process.env):Promise<void>{
  if(env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Возврат доступен только на центральном сервере');
  const [row]=await db.$queryRaw<{blocked:boolean}[]>`SELECT EXISTS(
    SELECT 1 FROM "EntryFeeParticipationCycle" WHERE "stageId"=${stageId}
  ) AS blocked`;
  if(row?.blocked!==false)throw new ConflictException({code:'VENUE_V1_FEE_STAGE',
    message:'Для этапа уже существует финансовая история. Формат офлайн-сервера v1 не поддерживает её.'});
}

/** Check only central opt-in acceptance, under the stage advisory and row lock
 * held by the registration writer. Expiry/revocation alone does not prove a
 * laptop has no journal. Accepted complete hash or explicit existing audited
 * UNUSED closure are the only evidence-backed terminal grant states. */
export async function assertEntryFeeVenueReady(db:ReadDb,stageId:string,env:Env=process.env):Promise<void>{
  if(!entryFeeCentralReady(env))return;
  const [row]=await db.$queryRaw<{blocked:boolean}[]>`SELECT (
    EXISTS(SELECT 1 FROM "VenueSyncAuthorization" g WHERE g."stageId"=${stageId}
      AND (g."acceptedAt" IS NULL OR g."lastJournalHash" IS NULL OR g."lastJournalHash" !~ '^[a-f0-9]{64}$')
      AND NOT (g."revokedAt" IS NOT NULL AND g."acceptedAt" IS NULL AND g."lastJournalHash" IS NULL
        AND g."venueFingerprint" IS NULL AND g."venuePublicKeyPem" IS NULL
        AND EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.action='VENUE_UNUSED_GRANT_CLOSED'
          AND a.entity='VenueSyncAuthorization' AND a."entityId"=g.id
          AND a.metadata->>'stageId'=g."stageId" AND a.metadata->'noLocalDataConfirmed'='true'::jsonb)))
    OR EXISTS(SELECT 1 FROM "VenueReturnReview" r JOIN "VenueSyncAuthorization" g ON g.id=r."authorizationId"
      WHERE (r."stageId"=${stageId} OR g."stageId"=${stageId}) AND r.status<>'APPLIED')
  ) AS blocked`;
  if(row?.blocked!==false)throw new ConflictException({code:'FEE_VENUE_RECONCILIATION_REQUIRED',
    message:'У этапа есть незавершённый офлайн-пакет v1 или журнал на проверке. Сохраните локальные данные и завершите сверку до включения взносов для этапа.'});
}
