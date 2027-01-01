import {measurementErasureSnapshot} from '../competition-contexts/regional-judge-measurement-erasure';
import {countryJudgeV2ErasureSnapshot,type CountryJudgeV2ErasureRow} from '../competition-contexts/country-judge-assignment-v2-erasure';
import {regionalJudgeInspectionErasureSnapshot,type RegionalJudgeInspectionErasureRow} from '../competition-contexts/regional-judge-inspection-erasure';
import {assertNoCountryPartnerStageOperations,partnerEventDraftErasureSnapshot,type PartnerEventDraftErasureSnapshot} from '../competition-contexts/partner-event-draft-erasure';
import {regionalStaffReadErasureSnapshot,type RegionalStaffReadErasureRow} from '../competition-contexts/regional-staff-active-read-erasure';
import {regionalStaffHoldErasureSnapshot,type RegionalStaffHoldErasureRow} from '../competition-contexts/regional-staff-hold-erasure';
import {regionalStaffDraftSelect,type RegionalStaffDraftSnapshot} from '../competition-contexts/regional-staff-draft';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {assertFreshRawStageMutationAllowed,lockRawMutationStages} from '../entry-fees/entry-fee-mutation-guard';
import {russianStageWhere} from '../common/sporting-scope';
import {lockSiteSettings} from '../site-settings/catalog-concurrency';
import {assertCentralLegacyAuthority,isEligibleLegacyAdmin,legacyEligibleAdminWhere,lockLegacyAuthority,readFreshLegacyAdmin,requireLockedLegacyActorAndTarget,isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RecordsService } from '../records/records.service';
import { ResultsRankingService } from '../results/results-ranking.service';
import { MediaService } from '../media/media.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import type { PermanentDeleteDto } from './admin-deletion.controller';

type Kind = 'participant' | 'stage' | 'user';
type Tx = Prisma.TransactionClient;
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

@Injectable()
export class AdminDeletionService implements OnModuleInit, OnModuleDestroy {
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private cleaning = false;
  onModuleInit() {
    this.cleanupTimer = setInterval(() => {
      void this.retryPendingStorage().catch(() => undefined);
    }, 60000);
    this.cleanupTimer.unref();
  }
  onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
  async retryPendingStorage() {
    if (this.cleaning) return;
    this.cleaning = true;
    try {
      const receipts = await this.prisma.auditLog.findMany({
        where: {
          action: 'PERMANENT_DELETE',
          metadata: { path: ['storageCleanupPending'], equals: true },
        },
        orderBy: { createdAt: 'asc' },
        take: 10,
      });
      for (const receipt of receipts) {
        const metadata = receipt.metadata as Record<string, any>;
        const keys = Array.isArray(metadata.objectKeys)
          ? metadata.objectKeys.filter(
              (key: unknown): key is string => typeof key === 'string',
            )
          : [];
        const pending = await this.media.deleteStoredObjects(keys);
        await this.prisma.auditLog.update({
          where: { id: receipt.id },
          data: {
            metadata: {
              ...metadata,
              storageCleanupPending: pending.length > 0,
              objectKeys: pending,
            },
          },
        });
      }
    } finally {
      this.cleaning = false;
    }
  }
  constructor(
    private readonly prisma: PrismaService,
    private readonly records: RecordsService,
    private readonly ranking: ResultsRankingService,
    private readonly media: MediaService,
  ) {}

  private kind(value: string): Kind {
    if (value !== 'participant' && value !== 'stage' && value !== 'user')
      throw new BadRequestException('Неизвестный тип удаления');
    return value;
  }
  private async authorize(tx: Tx, request: AuthenticatedRequest) {
    if (request.user?.role !== 'ADMIN')
      throw new ForbiddenException('Полное удаление доступно только ADMIN');
    const actor = await tx.user.findUnique({ where: { id: request.user.sub } });
    if (!actor || !actor.isActive || actor.role !== 'ADMIN')
      throw new ForbiddenException(
        'Полное удаление доступно только активному ADMIN',
      );
  }
  private async assertNoCommercialOrders(reader: Pick<Tx,'marketCommercialOrder'>,kind:Kind,id:string) {
    if (kind === 'participant') return;
    // Real order references, including cancelled orders, are part of financial
    // history. A permanent cascade must not orphan any owner or event reference
    // until a separate reviewed retention/anonymization workflow exists.
    const existing = await reader.marketCommercialOrder.findFirst({
      where: kind === 'user' ? { ownerId:id } : { stageId:id },
      select:{id:true},
    });
    if (existing) throw new ConflictException(kind==='user'
      ? 'У аккаунта есть история коммерческих заказов. Полное удаление недоступно; при необходимости деактивируйте аккаунт.'
      : 'У этапа есть история коммерческих заказов. Полное удаление недоступно; сохраните этап в истории.');
  }
  private async assertFreshCommercialHistory(kind:Kind,id:string) {
    if (kind === 'participant') return;
    // Caller holds the exclusive USD site-settings advisory lock. Every real
    // reserve uses its shared counterpart, so no order can be created until
    // deletion commits or rolls back. The outer SERIALIZABLE snapshot may be
    // older than a reserve that committed while acquiring that lock; perform
    // a bounded independent READ COMMITTED, read-only transaction to see it.
    // Do not lower the deletion transaction's isolation or write here.
    try {
      await this.prisma.$transaction(async current=>{
        await current.$executeRaw`SET TRANSACTION READ ONLY`;
        await current.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
        await this.assertNoCommercialOrders(current,kind,id);
      },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:5000});
    } catch (error) {
      if(error instanceof ConflictException)throw error;
      throw new ConflictException('Не удалось проверить сохранность коммерческих заказов. Удаление не выполнено.');
    }
  }
  private async assertFreshLegacyUserRemoval(tx:Tx,id:string,actorId:string,expectedDraft:RegionalStaffDraftSnapshot|null,expectedHolds:RegionalStaffHoldErasureRow[],expectedReadAuthorities:RegionalStaffReadErasureRow[],expectedJudgeInspection:RegionalJudgeInspectionErasureRow[],expectedPartnerDrafts:PartnerEventDraftErasureSnapshot,expectedJudgeV2:CountryJudgeV2ErasureRow[]){
    // The outer SERIALIZABLE transaction already holds the authority gate and
    // all existing stage/identity locks. Take actor/target row locks only now
    // to preserve the established stage-before-User order. A conflicting row
    // changed since the outer snapshot makes SERIALIZABLE abort safely.
    if(!await requireLockedLegacyActorAndTarget(tx,actorId,id))throw new NotFoundException('Запись уже удалена или не найдена');
    try {
      // Waiting on an advisory lock does not refresh a SERIALIZABLE snapshot.
      // Inspect current actor, target and eligible ADMIN count in a bounded
      // independent READ COMMITTED read-only transaction. It must not acquire
      // the authority gate or row locks already held by the outer transaction.
      await this.prisma.$transaction(async fresh=>{
        await fresh.$executeRaw`SET TRANSACTION READ ONLY`;
        await fresh.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
        await readFreshLegacyAdmin(fresh,actorId);
        const target=await fresh.user.findUnique({where:{id},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
        if(!target||target.id!==id)throw new NotFoundException('Запись уже удалена или не найдена');
        if(target.id===actorId)throw new ConflictException('Нельзя полностью удалить собственную учётную запись');
        if(isEligibleLegacyAdmin(target)&&await fresh.user.count({where:legacyEligibleAdminWhere})<=1)throw new ConflictException('Нельзя удалить последнего активного администратора');
        // The authority mutex excludes app draft writers, but the outer
        // SERIALIZABLE snapshot may predate a draft that committed while it
        // waited. Never silently cascade an unconfirmed assignment.
        const currentDraft=await fresh.regionalStaffAssignmentDraft.findUnique({where:{userId:id},select:regionalStaffDraftSelect});
        if(JSON.stringify(currentDraft)!==JSON.stringify(expectedDraft))throw new ConflictException('Региональное назначение изменилось. Заново откройте подтверждение удаления');
        const currentHolds=await regionalStaffHoldErasureSnapshot(fresh,id);
        if(JSON.stringify(currentHolds)!==JSON.stringify(expectedHolds))throw new ConflictException('Журнал региональных назначений изменился. Заново откройте подтверждение удаления');
        const currentReadAuthorities=await regionalStaffReadErasureSnapshot(fresh,id);
        if(JSON.stringify(currentReadAuthorities)!==JSON.stringify(expectedReadAuthorities))throw new ConflictException('Журнал регионального доступа изменился. Заново откройте подтверждение удаления');
        const currentJudgeInspection=await regionalJudgeInspectionErasureSnapshot(fresh,id);
        if(JSON.stringify(currentJudgeInspection)!==JSON.stringify(expectedJudgeInspection))throw new ConflictException('Журнал полномочий судьи изменился. Заново откройте подтверждение удаления');
        const currentPartnerDrafts=await partnerEventDraftErasureSnapshot(fresh,id);
        if(JSON.stringify(currentPartnerDrafts)!==JSON.stringify(expectedPartnerDrafts))throw new ConflictException('Черновики партнёра изменились. Заново откройте подтверждение удаления');
        const currentJudgeV2=await countryJudgeV2ErasureSnapshot(fresh,id);
        if(JSON.stringify(currentJudgeV2)!==JSON.stringify(expectedJudgeV2))throw new ConflictException('Назначения судьи V2 изменились. Заново откройте подтверждение удаления');
      },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:5000});
    } catch (error) {
      if(error instanceof ForbiddenException||error instanceof NotFoundException||error instanceof ConflictException)throw error;
      throw new ConflictException('Не удалось проверить актуальные полномочия. Удаление не выполнено.');
    }
  }

  private async collect(
    tx: Tx,
    kind: Kind,
    id: string,
    request: AuthenticatedRequest,
  ) {
    await this.authorize(tx, request);
    if (
      await tx.historicalImportBatch.count({ where: { status: 'RUNNING' } })
    ) {
      throw new ConflictException(
        'Дождитесь завершения архивного импорта перед полным удалением',
      );
    }
    const user =
      kind === 'user'
        ? await tx.user.findUnique({
            where: { id },
            select: {
              id: true,
              email: true,
              role: true,
              isActive: true,
              participantId: true,
              updatedAt: true,
            },
          })
        : null;
    const stage =
      kind === 'stage' ? await tx.stage.findUnique({ where: { id } }) : null;
    const participantId = kind === 'participant' ? id : user?.participantId;
    const participant = participantId
      ? await tx.participant.findUnique({ where: { id: participantId } })
      : null;
    if (
      (kind === 'user' && !user) ||
      (kind === 'stage' && !stage) ||
      (kind === 'participant' && !participant)
    )
      throw new NotFoundException('Запись уже удалена или не найдена');
    if (user) {
      if (user.id === request.user.sub)
        throw new ConflictException(
          'Нельзя полностью удалить собственную учётную запись',
        );
      if (
        user.role === 'ADMIN' &&
        user.isActive &&
        (await tx.user.count({ where: { role: 'ADMIN', isActive: true } })) <= 1
      )
        throw new ConflictException(
          'Нельзя удалить последнего активного администратора',
        );
      // The submitted profile holds the private archive and media registry;
      // its FK cascades on user deletion, but the live catalogue lives elsewhere.
      // Declined and pending applicants have no such published ownership.
      if (await tx.studioApplication.findFirst({
        where: { userId: user.id, state: 'ACCEPTED' }, select: { id: true },
      })) throw new ConflictException(
        'Нельзя полностью удалить владельца подтверждённой студии: будет потерян архив работ и фотографий. Сначала урегулируйте владение студией.',
      );
    }
    // Hard deletion of a stage may never downgrade a stage-specific judge
    // draft to a country-wide one. FK RESTRICT is the final race-safe guard.
    if(stage&&await tx.regionalStaffAssignmentDraft.findFirst({where:{stageId:id},select:{userId:true}}))throw new ConflictException('Сначала отзовите черновики региональных назначений для этапа');
    if(stage)await assertNoCountryPartnerStageOperations(tx,id);
    const regionalStaffDraft=user
      ? await tx.regionalStaffAssignmentDraft.findUnique({where:{userId:id},select:regionalStaffDraftSelect})
      : null;
    const regionalStaffHolds=user?await regionalStaffHoldErasureSnapshot(tx,id):[];
    const regionalStaffReadAuthorities=user?await regionalStaffReadErasureSnapshot(tx,id):[];
    const regionalJudgeInspection=user?await regionalJudgeInspectionErasureSnapshot(tx,id):[];
    const partnerEventDrafts=user?await partnerEventDraftErasureSnapshot(tx,id):{authorities:[],proposals:[],operations:[],reviews:[],countryAdminAuthorities:[],countryStageActs:[],calendar:{zoneActs:[],publicationActs:[],withdrawalActs:[],registrationActs:[],officialProtocolActs:[]}};
    const measurements=await measurementErasureSnapshot(tx,kind,id);
    const judgeV2Assignments=user?await countryJudgeV2ErasureSnapshot(tx,id):[];
    if(stage){const review=await tx.$queryRaw<{operationId:string}[]>`SELECT "operationId"::text FROM "PartnerEventDraftReview" WHERE "stageId"=${id} LIMIT 1`;if(review.length)throw new ConflictException('Этап связан с решением по заявке партнёра');}
    await this.assertNoCommercialOrders(tx,kind,id);
    // Published non-RU classification sources need a separately reviewed
    // correction/erasure process. This HOLD creates no authority to retain PII
    // indefinitely and does not change ordinary RU or unlinked account removal.
    if(participant){
      const titleReview=await tx.$queryRaw<{oversized: boolean}[]>`
        WITH RECURSIVE related(person) AS (
          SELECT ${participant.id}::text
          UNION
          SELECT CASE WHEN a."sourceId"=r.person THEN a."targetId" ELSE a."sourceId" END
          FROM related r JOIN "ParticipantMergeRedirect" a ON a."sourceId"=r.person OR a."targetId"=r.person
        ), related_window AS MATERIALIZED (SELECT person FROM related LIMIT 257),
        limits AS (SELECT count(*)>256 AS oversized FROM related_window)
        SELECT oversized FROM limits WHERE oversized OR EXISTS(
          SELECT 1 FROM "SeasonClassificationEntry" e
          JOIN "SeasonClassification" sc ON sc.id=e."classificationId"
          JOIN "Season" se ON se.id=sc."seasonId"
          WHERE e."participantId" IN (SELECT person FROM related_window) AND sc."publishedAt" IS NOT NULL
           AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
        )
      `;
      if(titleReview.length) throw new ConflictException({
        code:'NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED',
        message:titleReview[0].oversized
          ? 'Связи профиля слишком обширны для надёжной проверки. Требуется отдельное рассмотрение удаления данных.'
          : 'Профиль связан с опубликованным протоколом другой спортивной серии. Требуется отдельное рассмотрение удаления данных.',
      });
    }
    // Merged profiles are historical aliases: deleting either side would break
    // the redirect and its rollback manifest. Recover the merge first.
    if (
      participant &&
      (await tx.participantMergeRedirect.count({
        where: {
          OR: [
            { sourceId: participant.id },
            { targetId: participant.id },
          ],
        },
      })) > 0
    )
      throw new ConflictException(
        'Профиль участвует в объединении. Перед удалением требуется ручное восстановление объединения',
      );
    const teamMemberships = participant
      ? await tx.teamMembership.findMany({
          where: { participantId: participant.id },
          orderBy: { id: 'asc' },
        })
      : [];
    const profileLinkRequests =
      participant || user
        ? await tx.profileLinkRequest.findMany({
            where: {
              OR: [
                ...(participant ? [{ participantId: participant.id }] : []),
                ...(user ? [{ claimantUserId: user.id }] : []),
              ],
            },
            orderBy: { id: 'asc' },
          })
        : [];
    const teamPosts = user
      ? await tx.teamPost.findMany({
          where: { authorUserId: user.id },
          select: { id: true, updatedAt: true },
          orderBy: { id: 'asc' },
        })
      : [];
    const mergeApprovals = user
      ? await tx.participantMergeRedirect.findMany({
          where: { mergedByUserId: user.id },
          select: { sourceId: true, targetId: true, mergedAt: true },
          orderBy: { sourceId: 'asc' },
        })
      : [];
    const cars = participant
      ? await tx.car.findMany({
          where: { participantId: participant.id },
          orderBy: { id: 'asc' },
        })
      : [];
    const carIds = ids(cars);
    const registrations = await tx.registration.findMany({
      where: stage
        ? { stageId: id }
        : participant
          ? {
              OR: [
                { participantId: participant.id },
                { carId: { in: carIds } },
              ],
            }
          : { id: { in: [] } },
      orderBy: { id: 'asc' },
    });
    const registrationIds = ids(registrations);
    const classes = await tx.registrationClass.findMany({
      where: { registrationId: { in: registrationIds } },
      orderBy: { id: 'asc' },
    });
    const classIds = ids(classes);
    const results = await tx.result.findMany({
      where: { registrationId: { in: registrationIds } },
      orderBy: { id: 'asc' },
    });
    const resultIds = ids(results);
    const records = await tx.record.findMany({
      where: {
        OR: [
          { resultId: { in: resultIds } },
          ...(stage ? [{ stageId: id }] : []),
          ...(participant
            ? [{ participantId: participant.id }, { carId: { in: carIds } }]
            : []),
        ],
      },
      orderBy: { id: 'asc' },
    });
    const inspections = await tx.inspection.findMany({
      where: { registrationId: { in: registrationIds } },
      orderBy: { id: 'asc' },
    });
    const classInspections = await tx.registrationClassInspection.findMany({
      where: { registrationClassId: { in: classIds } },
      orderBy: { id: 'asc' },
    });
    const stageInspections = await tx.participantStageInspection.findMany({
      where: stage
        ? { stageId: id }
        : participant
          ? { participantId: participant.id }
          : { id: { in: [] } },
      orderBy: { id: 'asc' },
    });
    const disqualifications = await tx.disqualification.findMany({
      where: stage
        ? { stageId: id }
        : participant
          ? { participantId: participant.id }
          : { id: { in: [] } },
      orderBy: { id: 'asc' },
    });
    const versions = carIds.length
      ? await tx.carConfigurationVersion.findMany({
          where: { configuration: { carId: { in: carIds } } },
          select: { id: true, createdAt: true },
          orderBy: { id: 'asc' },
        })
      : [];
    const jobs = stage
      ? await tx.importJob.findMany({
          where: { stageId: id },
          select: { id: true, updatedAt: true },
          orderBy: { id: 'asc' },
        })
      : [];
    // Signed venue returns have stage-scoped grants and dependent ADMIN reviews.
    // Include both in the confirmation fingerprint to reject stale previews.
    const venueSyncAuthorizations = stage
      ? await tx.venueSyncAuthorization.findMany({
          where: { stageId: id },
          select: {
            id: true,
            stageId: true,
            createdAt: true,
            revokedAt: true,
            acceptedAt: true,
            lastJournalHash: true,
          },
          orderBy: { id: 'asc' },
        })
      : [];
    const venueReturnReviews = stage
      ? await tx.venueReturnReview.findMany({
          where: { authorizationId: { in: ids(venueSyncAuthorizations) } },
          select: {
            id: true,
            authorizationId: true,
            stageId: true,
            status: true,
            updatedAt: true,
            journalEndHash: true,
          },
          orderBy: { id: 'asc' },
        })
      : [];
    const importRows = await tx.importRow.findMany({
      where: {
        OR: [
          { registrationId: { in: registrationIds } },
          ...(participant ? [{ participantId: participant.id }] : []),
          { importJobId: { in: ids(jobs) } },
        ],
      },
      select: { id: true, updatedAt: true },
      orderBy: { id: 'asc' },
    });
    const media = await tx.mediaUpload.findMany({
      where: {
        OR: [
          ...(participant
            ? [
                {
                  targetType: 'PARTICIPANT_PHOTO' as const,
                  targetId: participant.id,
                },
                { targetType: 'CAR_PHOTO' as const, targetId: { in: carIds } },
              ]
            : []),
          ...(stage
            ? [
                {
                  targetType: 'SITE_ASSET' as const,
                  targetId: 'stage-poster-' + id,
                },
              ]
            : []),
        ],
      },
      orderBy: { id: 'asc' },
    });
    const linkedUser =
      kind === 'participant'
        ? await tx.user.findUnique({
            where: { participantId: id },
            select: { email: true },
          })
        : null;
    const label =
      user?.email ??
      stage?.name ??
      [participant?.lastName, participant?.firstName, participant?.middleName]
        .filter(Boolean)
        .join(' ');
    const sessions = user
      ? await tx.refreshSession.count({ where: { userId: id } })
      : 0;
    const tokens = user
      ? (await tx.emailVerificationToken.count({ where: { userId: id } })) +
        (await tx.emailChangeToken.count({ where: { userId: id } })) +
        (await tx.passwordResetToken.count({ where: { userId: id } })) +
        (await tx.googleOAuthState.count({ where: { userId: id } }))
      : 0;
    const counts = {
      sessions,
      tokens,
      regionalStaffDrafts: regionalStaffDraft ? 1 : 0,
      regionalStaffActivationHolds: regionalStaffHolds.filter(row=>row.userId===id).length,
      regionalStaffActivationActs: regionalStaffHolds.filter(row=>row.actorId===id).length,
      regionalStaffReadAuthorityReceipts: regionalStaffReadAuthorities.filter(row=>row.userId===id).length,
      regionalStaffReadAuthorityActs: regionalStaffReadAuthorities.filter(row=>row.actorId===id).length,
      regionalJudgeInspectionReceipts: regionalJudgeInspection.filter(row=>row.userId===id).length,
      regionalJudgeInspectionActs: regionalJudgeInspection.filter(row=>row.actorId===id).length,
      partnerEventDraftAuthorityReceipts:partnerEventDrafts.authorities.filter(row=>row.userId===id).length,
      partnerEventDraftAuthorityActs:partnerEventDrafts.authorities.filter(row=>row.actorId===id).length,
      partnerEventDraftProposals:partnerEventDrafts.proposals.length,
      partnerEventDraftOperations:partnerEventDrafts.operations.length,
      partnerProposalReviews:partnerEventDrafts.reviews.filter(r=>r.ownerId===id).length,
      partnerProposalReviewActs:partnerEventDrafts.reviews.filter(r=>r.reviewerId===id).length,
      regionalMeasurementReceipts:measurements.authorities.filter(r=>r.userId===id).length,
      regionalMeasurementActs:measurements.authorities.filter(r=>r.actorId===id).length,
      regionalMeasurementCandidates:measurements.candidates.length,
      countryPartnerAdminReceipts:partnerEventDrafts.countryAdminAuthorities.filter(r=>r.userId===id).length,
      countryPartnerAdminActs:partnerEventDrafts.countryAdminAuthorities.filter(r=>r.actorId===id).length,
      countryPartnerStageActs:partnerEventDrafts.countryStageActs.length,
      countryJudgeV2Assignments:judgeV2Assignments.filter(r=>r.userId===id).length,
      countryJudgeV2Acts:judgeV2Assignments.filter(r=>r.actorId===id).length,
      countryPartnerCalendarZoneActs:partnerEventDrafts.calendar.zoneActs.length,
      countryPartnerCalendarPublishActs:partnerEventDrafts.calendar.publicationActs.length,
      countryPartnerCalendarWithdrawActs:partnerEventDrafts.calendar.withdrawalActs.length,
      countryPartnerRegistrationActs:partnerEventDrafts.calendar.registrationActs.length,
      countryFirstOfficialProtocolActs:partnerEventDrafts.calendar.officialProtocolActs.length,
      participants: participant ? 1 : 0,
      accounts: user ? 1 : 0,
      teamMemberships: teamMemberships.length,
      profileLinkRequests: profileLinkRequests.length,
      teamPosts: teamPosts.length,
      mergeApprovals: mergeApprovals.length,
      cars: cars.length,
      configurationVersions: versions.length,
      registrations: registrations.length,
      results: results.length,
      records: records.length,
      inspections:
        inspections.length + classInspections.length + stageInspections.length,
      disqualifications: disqualifications.length,
      importJobs: jobs.length,
      importRows: importRows.length,
      venueSyncAuthorizations: venueSyncAuthorizations.length,
      venueReturnReviews: venueReturnReviews.length,
      media: media.length,
    };
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          kind,
          id,
          counts,
          user,
          linkedUser,
          regionalStaffDraft,
          regionalStaffHolds,
          regionalStaffReadAuthorities,
          regionalJudgeInspection,
          partnerEventDrafts,
          measurements,
          judgeV2Assignments,
          stage,
          participant,
          teamMemberships,
          profileLinkRequests,
          teamPosts,
          mergeApprovals,
          cars,
          registrations,
          classes,
          results,
          records,
          inspections,
          classInspections,
          stageInspections,
          disqualifications,
          versions,
          jobs,
          importRows,
          venueSyncAuthorizations,
          venueReturnReviews,
          media,
        }),
      )
      .digest('hex');
    return {
      kind,
      id,
      label,
      counts,
      fingerprint,
      linkedAccount: linkedUser?.email ?? null,
      user,
      regionalStaffDraft,
      regionalStaffHolds,
      regionalStaffReadAuthorities,
      regionalJudgeInspection,
      partnerEventDrafts,
      measurements,
      judgeV2Assignments,
      stage,
      participant,
      teamMemberships,
      profileLinkRequests,
      teamPosts,
      mergeApprovals,
      cars,
      versions,
      registrations,
      classes,
      results,
      records,
      inspections,
      classInspections,
      stageInspections,
      disqualifications,
      jobs,
      importRows,
      venueSyncAuthorizations,
      venueReturnReviews,
      media,
    };
  }
  private publicPlan(
    plan: Awaited<ReturnType<AdminDeletionService['collect']>>,
  ) {
    return {
      kind: plan.kind,
      id: plan.id,
      label: plan.label,
      counts: plan.counts,
      fingerprint: plan.fingerprint,
      linkedAccount: plan.linkedAccount,
    };
  }
  async preview(value: string, id: string, request: AuthenticatedRequest) {
    const kind = this.kind(value);
    return this.prisma.$transaction(
      async (tx) => this.publicPlan(await this.collect(tx, kind, id, request)),
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
  }
  async remove(
    value: string,
    id: string,
    body: PermanentDeleteDto,
    request: AuthenticatedRequest,
  ) {
    const kind = this.kind(value);
    let deleted: {
      auditId: string;
      counts: Record<string, number>;
      keys: string[];
    };
    try {
      deleted = await this.prisma.$transaction(
        async (tx) => {
          // No authority row lock is taken here: user deletion may also need
          // IMPORT/site/stage locks. Gate first serializes central role/account
          // writers (they do not take these domain locks), then keep the
          // existing destructive lock order and check authority before writes.
          if(kind==='user'){
            if(request.user?.role!=='ADMIN')throw new ForbiddenException('Полное удаление доступно только ADMIN');
            assertCentralLegacyAuthority(request.user.sub);
            await lockLegacyAuthority(tx);
          }
          // Serialize deletes and historical identity writes. Serializable isolation also
          // rolls back if a concurrent registration/result changes the confirmed scope.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('USD_IMPORT_IDENTITIES'))`;
          // A moderation decision publishes the card and the ownership binding
          // atomically here. Commercial reserve also holds this lock shared;
          // serialize both owner and stage deletion before collecting links.
          if (kind === 'user' || kind === 'stage') await lockSiteSettings(tx);
          const plan = await this.collect(tx, kind, id, request);
          if (
            typeof body?.confirmation !== 'string' ||
            body.confirmation.trim() !== plan.label
          )
            throw new BadRequestException(
              'Для подтверждения введите точное название или email',
            );
          if (!body.fingerprint || body.fingerprint !== plan.fingerprint)
            throw new ConflictException(
              'Связанные данные изменились. Заново откройте подтверждение удаления',
            );
          await this.assertFreshCommercialHistory(kind,id);
          const stageIds=[...new Set([...plan.registrations.map(row=>row.stageId),...(plan.stage?[plan.stage.id]:[])])].sort();
          await lockRawMutationStages(tx,stageIds);
          for(const stageId of stageIds)await assertFreshRawStageMutationAllowed(this.prisma,tx,stageId);
          const registrationIds = ids(plan.registrations),
            carIds = ids(plan.cars),
            resultIds = ids(plan.results);
          if(plan.stage&&!await tx.stage.findUnique({where:{id:plan.stage.id,AND:[russianStageWhere()]},select:{id:true}}))
            throw new ConflictException('Удаление затрагивает другую спортивную серию');
          const affectedClasses = await this.records.assertRussianDestructivePlan(tx,resultIds,ids(plan.records));
          const affectedPairs = new Map(
            plan.results.map((r) => {
              const reg = plan.registrations.find(
                (x) => x.id === r.registrationId,
              )!;
              const cls = plan.classes.find(
                (x) => x.id === r.registrationClassId,
              )!;
              return [
                reg.stageId + ':' + cls.classId,
                { stageId: reg.stageId, classId: cls.classId },
              ];
            }),
          );
          // Match the ranking worker's lock-before-row order. Taking these
          // after deleting results would allow a cycle with a concurrent
          // recalculator holding the ranking lock and waiting for our rows.
          for (const key of [...affectedPairs.keys()].sort()) {
            const pair = affectedPairs.get(key)!;
            await this.ranking.lockStageClass(tx, pair.stageId, pair.classId);
          }
          for(const classId of affectedClasses)await this.records.lockRecordPair(tx,'RU',classId);
          const confirmedClasses=await this.records.assertRussianDestructivePlan(tx,resultIds,ids(plan.records));
          if(JSON.stringify(confirmedClasses)!==JSON.stringify(affectedClasses))throw new ConflictException('Принадлежность рекордов изменилась');
          if(kind==='user'){
            await this.assertFreshLegacyUserRemoval(tx,id,request.user.sub,plan.regionalStaffDraft,plan.regionalStaffHolds,plan.regionalStaffReadAuthorities,plan.regionalJudgeInspection,plan.partnerEventDrafts,plan.judgeV2Assignments);
            // The new ledger's FK-erasure trigger requires the confirmed user
            // marker. An older image cannot silently delete/unlink hold history.
            await tx.$queryRaw`SELECT set_config('usd.regional_staff_hold_erase_user',${id},true)`;
            await tx.$queryRaw`SELECT set_config('usd.regional_staff_read_erase_user',${id},true)`;
            await tx.$queryRaw`SELECT set_config('usd.regional_judge_inspection_erase_user',${id},true)`;
            await tx.$queryRaw`SELECT set_config('usd.partner_event_draft_erase_user',${id},true)`;
            await tx.$queryRaw`SELECT set_config('usd.partner_event_draft_review_erase_user',${id},true)`;
            await tx.$queryRaw`SELECT set_config('usd.country_partner_admin_erase_user',${id},true)`;
            await tx.$queryRaw`SELECT set_config('usd.country_judge_assignment_v2_erase_user',${id},true)`;
          }
          // All domain erasure markers are confined to the confirmed plan.
          const freshMeasurements=await this.prisma.$transaction(async fresh=>{
            await fresh.$executeRaw`SET TRANSACTION READ ONLY`;
            await fresh.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
            return measurementErasureSnapshot(fresh,kind,id);
          },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:5000});
          if(JSON.stringify(freshMeasurements)!==JSON.stringify(plan.measurements))throw new ConflictException('Журнал черновиков замеров изменился. Заново подтвердите удаление');
          await tx.$queryRaw`SELECT set_config('usd.regional_measurement_erase_kind',${kind},true),set_config('usd.regional_measurement_erase_id',${id},true)`;
          if(kind==='user'){
            await tx.$queryRaw`SELECT set_config('usd.regional_judge_measurement_erase_user',${id},true)`;
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "RegionalJudgeMeasurementAuthority" h WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action='REGIONAL_JUDGE_MEASUREMENT_AUTHORITY_CHANGED' AND a.metadata->>'operationId'=h."operationId"::text`;
          }
          if(plan.measurements.candidates.length){
            const opIds=plan.measurements.candidates.filter(r=>!r.v2).map(r=>r.operationId);
            const v2Ids=plan.measurements.candidates.filter(r=>r.v2).map(r=>r.operationId);
            if(opIds.length){
              await tx.$executeRaw`DELETE FROM "AuditLog" WHERE action='REGIONAL_JUDGE_PRIVATE_MEASUREMENT_CAPTURED' AND "entityId"=ANY(${opIds}::text[])`;
              const removed=await tx.$executeRaw`DELETE FROM "RegionalJudgeMeasurementCandidate" WHERE "operationId"::text=ANY(${opIds}::text[])`;
              if(removed!==opIds.length)throw new ConflictException('Журнал черновиков замеров изменился');
            }
            if(v2Ids.length){
              await tx.$executeRaw`DELETE FROM "AuditLog" WHERE action='COUNTRY_JUDGE_V2_PRIVATE_MEASUREMENT_CAPTURED' AND "entityId"=ANY(${v2Ids}::text[])`;
              const removed=await tx.$executeRaw`DELETE FROM "CountryJudgeMeasurementCandidateV2" WHERE "operationId"::text=ANY(${v2Ids}::text[])`;
              if(removed!==v2Ids.length)throw new ConflictException('Журнал национальных черновиков замеров изменился');
            }
          }
          await tx.record.deleteMany({
            where: { id: { in: ids(plan.records) } },
          });
          await tx.importRow.deleteMany({
            where: { id: { in: ids(plan.importRows) } },
          });
          await tx.emailNotificationLog.deleteMany({
            where: {
              OR: [
                { registrationId: { in: registrationIds } },
                ...(plan.stage ? [{ stageId: id }] : []),
              ],
            },
          });
          await tx.registration.deleteMany({
            where: { id: { in: registrationIds } },
          });
          await tx.participantStageInspection.deleteMany({
            where: { id: { in: ids(plan.stageInspections) } },
          });
          await tx.disqualification.deleteMany({
            where: { id: { in: ids(plan.disqualifications) } },
          });
          await tx.mediaUpload.deleteMany({
            where: { id: { in: ids(plan.media) } },
          });
          // Remove now-obsolete administrative inbox tasks for deleted claims.
          // Read receipts are cascaded by PostgreSQL; other inbox items remain.
          if (plan.profileLinkRequests.length)
            await tx.adminNotification.deleteMany({
              where: {
                kind: 'PROFILE_LINK_REQUEST',
                sourceId: { in: ids(plan.profileLinkRequests) },
              },
            });
          // Profile claims and team memberships have RESTRICT foreign keys.
          // Delete only the relationships belonging to the confirmed target.
          await tx.profileLinkRequest.deleteMany({
            where: { id: { in: ids(plan.profileLinkRequests) } },
          });
          await tx.teamMembership.deleteMany({
            where: { id: { in: ids(plan.teamMemberships) } },
          });
          if (plan.participant) {
            await tx.user.updateMany({
              where: { participantId: plan.participant.id },
              data: { participantId: null },
            });
            await tx.participantLegacyEmail.deleteMany({
              where: { participantId: plan.participant.id },
            });
            await tx.car.deleteMany({ where: { id: { in: carIds } } });
            await tx.participant.delete({ where: { id: plan.participant.id } });
          }
          if (plan.stage) {
            await tx.importJob.deleteMany({ where: { stageId: id } });
            // The two RESTRICT links require deleting review rows before
            // venue capabilities; all changes stay inside one transaction.
            await tx.venueReturnReview.deleteMany({
              where: { id: { in: ids(plan.venueReturnReviews) } },
            });
            await tx.venueSyncAuthorization.deleteMany({
              where: { id: { in: ids(plan.venueSyncAuthorizations) } },
            });
            await tx.stage.delete({ where: { id } });
            const settings = await tx.siteSettings.findUnique({
              where: { id: 'default' },
            });
            if (settings) {
              const homepage = settings.homepage as Record<string, any>;
              const posters = { ...homepage.stagePosters };
              delete posters[id];
              await tx.siteSettings.update({
                where: { id: 'default' },
                data: { homepage: { ...homepage, stagePosters: posters } },
              });
            }
          }
          if (plan.user) {
            // A team publication and merge recovery manifest must survive
            // deletion of their original author/approving administrator.
            await tx.teamPost.updateMany({
              where: { authorUserId: id },
              data: { authorUserId: request.user.sub },
            });
            await tx.participantMergeRedirect.updateMany({
              where: { mergedByUserId: id },
              data: { mergedByUserId: request.user.sub },
            });
            // Other claimants' requests reviewed by this user are retained.
            await tx.profileLinkRequest.updateMany({
              where: { reviewedByUserId: id },
              data: { reviewedByUserId: null },
            });
            // Judging/administration of other people remains valid after staff leave.
            // Required issuer/author links transfer to the deleting administrator.
            await tx.disqualification.updateMany({
              where: { issuedByUserId: id },
              data: { issuedByUserId: request.user.sub },
            });
            await tx.disqualification.updateMany({
              where: { revokedByUserId: id },
              data: { revokedByUserId: null },
            });
            await tx.assistantRequest.deleteMany({
              where: { requestedByUserId: id },
            });
            await tx.assistantRequest.updateMany({
              where: { approvedByUserId: id },
              data: { approvedByUserId: null },
            });
            await tx.googleConnection.deleteMany({
              where: { connectedByUserId: id },
            });
            await tx.mediaUpload.updateMany({
              where: { userId: id },
              data: { userId: request.user.sub },
            });
            await tx.importJob.updateMany({
              where: { createdByUserId: id },
              data: { createdByUserId: null },
            });
            await tx.historicalImportBatch.updateMany({
              where: { createdByUserId: id },
              data: { createdByUserId: null },
            });
            for (const table of [
              tx.inspection,
              tx.participantStageInspection,
              tx.registrationClassInspection,
            ] as const) {
              await (table.updateMany as any)({
                where: { checkedByUserId: id },
                data: { checkedByUserId: null },
              });
              await (table.updateMany as any)({
                where: { createdByUserId: id },
                data: { createdByUserId: null },
              });
            }
            await tx.result.updateMany({
              where: { createdByUserId: id },
              data: { createdByUserId: null },
            });
            await tx.result.updateMany({
              where: { verifiedByUserId: id },
              data: { verifiedByUserId: null },
            });
            await tx.componentCatalogRequest.updateMany({
              where: { resolvedByUserId: id },
              data: { resolvedByUserId: null },
            });
            await tx.registration.updateMany({
              where: { consentCapturedByUserId: id },
              data: { consentCapturedByUserId: null },
            });
            await tx.historicalConfigurationConfirmation.updateMany({
              where: { confirmedByUserId: id },
              data: { confirmedByUserId: request.user.sub },
            });
            await tx.emailNotificationLog.deleteMany({
              where: { recipient: plan.user.email },
            });
            await tx.auditLog.updateMany({
              where: { userId: id, action: 'PERMANENT_DELETE' },
              data: { userId: request.user.sub },
            });
            await tx.auditLog.deleteMany({ where: { userId: id } });
            // Explicitly purge receipt-linked audit rows as well as ordinary
            // actor/target audit references, before target cascade/actor nulling.
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "RegionalStaffActivationHold" h
              WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action IN ('REGIONAL_STAFF_ACTIVATION_HOLD_PREPARED','REGIONAL_STAFF_ACTIVATION_HOLD_CANCELLED') AND a.metadata->>'operationId'=h."operationId"::text`;
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "RegionalStaffReadAuthority" h
              WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action IN ('REGIONAL_STAFF_READ_AUTHORITY_ACTIVATED','REGIONAL_STAFF_READ_AUTHORITY_REVOKED') AND a.metadata->>'operationId'=h."operationId"::text`;
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "RegionalJudgeInspectionAuthority" h
              WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action IN ('REGIONAL_JUDGE_INSPECTION_AUTHORITY_ACTIVATED','REGIONAL_JUDGE_INSPECTION_AUTHORITY_REVOKED') AND a.metadata->>'operationId'=h."operationId"::text`;
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "PartnerEventDraftAuthority" h
              WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action IN ('PARTNER_EVENT_PROPOSAL_AUTHORITY_GRANTED','PARTNER_EVENT_PROPOSAL_AUTHORITY_REVOKED') AND a.metadata->>'operationId'=h."operationId"::text`;
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "PartnerEventDraftOperation" h
              WHERE h."ownerId"=${id} AND a.action IN ('PARTNER_EVENT_PROPOSAL_CREATED','PARTNER_EVENT_PROPOSAL_EDITED') AND a.metadata->>'operationId'=h."operationId"::text`;
            await tx.$executeRaw`DELETE FROM "AuditLog" a USING "PartnerEventDraftReview" r WHERE (r."ownerId"=${id} OR r."reviewerId"=${id}) AND a.action='PARTNER_EVENT_PROPOSAL_REVIEWED' AND a.metadata->>'operationId'=r."operationId"::text`;
            // The new operation history stays structurally intact; its actor
            // reference is nulled by the guarded FK. Receipt-linked user audit
            // metadata is purged together with the confirmed subject/actor.
            if(plan.partnerEventDrafts.countryAdminAuthorities.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryPartnerAdminAuthority" h
              WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action IN ('COUNTRY_PARTNER_ADMIN_GRANTED','COUNTRY_PARTNER_ADMIN_REVOKED') AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.partnerEventDrafts.countryStageActs.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryPartnerStageOperation" h
              WHERE h."actorId"=${id} AND a.action IN ('COUNTRY_PARTNER_STAGE_CREATED','COUNTRY_PARTNER_STAGE_EDITED') AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.judgeV2Assignments.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryJudgeAssignmentOperation" h
              WHERE (h."userId"=${id} OR h."actorId"=${id}) AND a.action IN ('COUNTRY_JUDGE_V2_GRANTED','COUNTRY_JUDGE_V2_REVOKED') AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.partnerEventDrafts.calendar.zoneActs.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryPartnerCalendarZonePolicy" h WHERE h."actorId"=${id} AND a.action='COUNTRY_CALENDAR_ZONE_POLICY_CHANGED' AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.partnerEventDrafts.calendar.publicationActs.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryPartnerStageCalendarPublication" h WHERE h."actorId"=${id} AND a.action='COUNTRY_PARTNER_CALENDAR_PUBLISHED' AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.partnerEventDrafts.calendar.withdrawalActs.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryPartnerStageCalendarWithdrawal" h WHERE h."actorId"=${id} AND a.action='COUNTRY_PARTNER_CALENDAR_WITHDRAWN' AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.partnerEventDrafts.calendar.officialProtocolActs.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryFirstOfficialProtocolPublication" h WHERE h."actorId"=${id} AND a.action IN ('COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED','STAGE_RESULTS_PUBLISHED') AND a.metadata->>'operationId'=h."operationId"::text`;
            if(plan.partnerEventDrafts.calendar.registrationActs.length)await tx.$executeRaw`DELETE FROM "AuditLog" a USING "CountryPartnerStageRegistrationOperation" h WHERE h."actorId"=${id} AND a.action IN ('COUNTRY_STAGE_REGISTRATION_OPEN','COUNTRY_STAGE_REGISTRATION_CLOSE') AND a.metadata->>'operationId'=h."operationId"::text`;
            await tx.user.delete({ where: { id } });
          }
          const entityIds = [
            id,
            ...carIds,
            ...registrationIds,
            ...resultIds,
            ...ids(plan.classes),
            ...ids(plan.records),
            ...ids(plan.inspections),
            ...ids(plan.stageInspections),
            ...ids(plan.classInspections),
            ...ids(plan.versions),
            ...ids(plan.disqualifications),
            ...ids(plan.teamMemberships),
            ...ids(plan.profileLinkRequests),
            ...ids(plan.jobs),
            ...ids(plan.importRows),
            ...ids(plan.venueSyncAuthorizations),
            ...ids(plan.venueReturnReviews),
            ...ids(plan.media),
            ...(plan.participant ? [plan.participant.id] : []),
          ];
          await tx.auditLog.deleteMany({
            where: {
              OR: [
                { entityId: { in: entityIds } },
                ...(plan.participant
                  ? [
                      {
                        metadata: {
                          path: ['participantId'],
                          equals: plan.participant.id,
                        },
                      },
                    ]
                  : []),
                ...(plan.stage
                  ? [
                      {metadata:{path:['stageId'],equals:id}},
                      ...(['before','after'] as const).map(key=>({
                        action:{in:['REGIONAL_STAFF_DRAFT_CREATED','REGIONAL_STAFF_DRAFT_UPDATED','REGIONAL_STAFF_DRAFT_WITHDRAWN']},
                        metadata:{path:[key,'stageId'],equals:id},
                      })),
                    ]
                  : []),
              ],
            },
          });
          // Invalidate archive batches only when competition history changed.
          // Deleting an unlinked login must not rewrite unrelated batches or
          // contend with archive workers.
          if (plan.participant || plan.stage)
            await tx.historicalImportBatch.updateMany({
              where: { status: { in: ['COMPLETED', 'NEEDS_REVIEW'] } },
              data: {
                status: 'INVALIDATED',
                activeKey: null,
                leaseOwner: null,
                leaseUntil: null,
              },
            });
          for (const classId of affectedClasses)
            await this.records.recalculateCurrentRecordForClass(tx,'RU',classId);
          if (!plan.stage)
            for (const pair of affectedPairs.values()) {
              if (
                await tx.stageClass.findUnique({
                  where: { stageId_classId: pair },
                })
              )
                await this.ranking.recalculateInTransaction(
                  tx,
                  pair.stageId,
                  pair.classId,
                );
            }
          const keys = plan.media.map((m) => m.objectKey);
          const receipt = await tx.auditLog.create({
            data: {
              userId: request.user.sub,
              action: 'PERMANENT_DELETE',
              entity: kind,
              entityId: id,
              ipAddress: request.ip,
              metadata: {
                counts: plan.counts,
                storageCleanupPending: keys.length > 0,
                objectKeys: keys,
              },
            },
          });
          return { auditId: receipt.id, counts: plan.counts, keys };
        },
        { isolationLevel: 'Serializable', timeout: 60000, maxWait: 10000 },
      );
    } catch (error) {
      if (error instanceof Error && (error.message.includes('NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED') ||
        error instanceof Prisma.PrismaClientKnownRequestError &&
        String(error.meta?.message??'').includes('NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED')))
        throw new ConflictException({
          code:'NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED',
          message:'Профиль связан с опубликованным протоколом другой спортивной серии. Требуется отдельное рассмотрение удаления данных.',
        });
      if(isPrismaWriteConflict(error)||isLegacyRawLockConflict(error))throw new ConflictException('Данные изменились во время удаления. Обновите подтверждение и повторите');
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2034'||error.code==='P2010'&&['55P03','40P01','40001'].includes(String(error.meta?.code)))
          throw new ConflictException(
            'Данные изменились во время удаления. Обновите подтверждение и повторите',
          );
        if (error.code === 'P2003')
          throw new ConflictException(
            kind === 'stage'
              ? 'Удаление этапа заблокировано связанной записью. Данные не удалены; проверьте связанные данные этапа'
              : 'Удаление заблокировано связанной записью. Данные не удалены; проверьте связи профиля',
          );
      }
      throw error;
    }
    const pending = await this.media.deleteStoredObjects(deleted.keys);
    // The receipt already contains the keys if storage or this update fails.
    await this.prisma.auditLog
      .update({
        where: { id: deleted.auditId },
        data: {
          metadata: {
            counts: deleted.counts,
            storageCleanupPending: pending.length > 0,
            objectKeys: pending,
          },
        },
      })
      .catch(() => undefined);
    return {
      success: true,
      kind,
      id,
      counts: deleted.counts,
      storageCleanupPending: pending.length > 0,
    };
  }
}
