import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma } from '../generated/prisma/client';
import { mayPublish, publicationVersion } from '../participants/publication-consent';
import { PrismaService } from '../prisma/prisma.service';
import { eventIdentity, readReview, readRevision, readSubmission, readVisibility } from './external-achievement-input';

type Actor = AuthenticatedRequest['user'];
type Where = Prisma.ExternalAchievementWhereInput;
const pageSize = 24;
const publicFields = {
  id: true, format: true, event: true, year: true, eventDate: true, direction: true,
  className: true, result: true, place: true, title: true,
} satisfies Prisma.ExternalAchievementSelect;
const privateFields = {
  ...publicFields, evidenceUrl: true, proofUpload: {select: {id: true, contentType: true}}, publish: true, status: true,
  revision: true, rejectionReason: true, submittedAt: true, reviewedAt: true, duplicateWarning: true,
} satisfies Prisma.ExternalAchievementSelect;

@Injectable()
export class ExternalAchievementsService {
  constructor(private readonly prisma: PrismaService) {}

  listOwn(actor: Actor, cursor: unknown) {
    return this.page({userId: this.owner(actor)}, cursor, privateFields);
  }

  listAdmin(actor: Actor, status: unknown, cursor: unknown, search?: unknown) {
    this.admin(actor);
    if (status !== undefined && status !== 'ALL' && status !== 'PENDING' && status !== 'APPROVED' && status !== 'REJECTED' && status !== 'REVOKED') {
      throw new BadRequestException('Некорректный статус проверки');
    }
    if (search !== undefined && (typeof search !== 'string' || search.length > 120)) {
      throw new BadRequestException('Введите до 120 символов для поиска');
    }
    const query = typeof search === 'string' ? search.trim() : '';
    const contains = {contains: query, mode: 'insensitive' as const};
    const where: Where = {
      ...(status === 'ALL' ? {} : {status: status ?? 'PENDING'}),
      ...(query ? {OR: [
        {event: contains}, {format: contains}, {className: contains},
        {user: {participant: {is: {OR: [{firstName: contains}, {lastName: contains}]}}}},
      ]} : {}),
    };
    return this.page(where, cursor, {
      ...privateFields,
      reviewedBy: {select: {id: true, name: true, email: true}},
      user: {select: {participant: {select: {id: true, firstName: true, lastName: true}}}},
    });
  }

  async listPublic(participantId: string, cursor: unknown) {
    const [participant, settings] = await Promise.all([
      this.prisma.participant.findFirst({
        where: {id: participantId, mergeAsSource: {is: null}},
        select: {isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true,
          publicationRestrictions: true, user: {select: {id: true, isActive: true}}},
      }),
      this.prisma.siteSettings.findUnique({where: {id: 'default'}, select: {legal: true}}),
    ]);
    const version = publicationVersion(settings?.legal);
    if (!participant?.user?.isActive || !mayPublish(participant, 'identity', version) || !mayPublish(participant, 'results', version)) {
      return {data: [], nextCursor: null};
    }
    return this.page({userId: participant.user.id, status: 'APPROVED', publish: true}, cursor, publicFields);
  }

  async submit(actor: Actor, raw: unknown) {
    const userId = this.owner(actor);
    const submission = readSubmission(raw);
    return this.unique(() => this.prisma.$transaction(async tx => {
      const duplicateWarning = await this.checkDuplicates(tx, userId, submission, raw);
      await this.assertProofOwnership(tx, userId, submission.proofUploadId);
      const row = await tx.externalAchievement.create({data: {userId, ...submission, duplicateWarning}, select: privateFields});
      await this.audit(tx, actor.sub, row.id, 'EXTERNAL_ACHIEVEMENT_SUBMITTED', {revision: row.revision});
      return row;
    }));
  }

  async resubmit(actor: Actor, id: string, raw: unknown) {
    const userId = this.owner(actor);
    const submission = readSubmission(raw);
    const revision = readRevision((raw as {revision?: unknown}).revision);
    return this.unique(() => this.prisma.$transaction(async tx => {
      const where = {id, userId};
      const current = await tx.externalAchievement.findFirst({where, select: {proofUploadId: true, revision: true}});
      if (!current) {
        throw new NotFoundException('Достижение не найдено');
      }
      const duplicateWarning = await this.checkDuplicates(tx, userId, submission, raw, id);
      if (submission.proofUploadId !== current.proofUploadId) await this.assertProofOwnership(tx, userId, submission.proofUploadId);
      const updated = await tx.externalAchievement.updateMany({
        where: {...where, revision},
        data: {...submission, duplicateWarning, revision: {increment: 1}, submittedAt: new Date(), status: 'PENDING',
          rejectionReason: null, reviewedAt: null, reviewedById: null},
      });
      if (!updated.count) throw new ConflictException('Достижение уже изменилось. Обновите список.');
      if (current.proofUploadId && submission.proofUploadId !== undefined && submission.proofUploadId !== current.proofUploadId) {
        await tx.externalAchievementProofUpload.updateMany({where: {id: current.proofUploadId, userId}, data: {expiresAt: new Date()}});
      }
      await this.audit(tx, actor.sub, id, 'EXTERNAL_ACHIEVEMENT_RESUBMITTED', {revision: revision + 1});
      return tx.externalAchievement.findUniqueOrThrow({where: {id}, select: privateFields});
    }));
  }

  async review(actor: Actor, id: string, raw: unknown) {
    this.admin(actor);
    const {revision, status, rejectionReason, confirmSeparateEvent} = readReview(raw);
    return this.prisma.$transaction(async tx => {
      const current = await tx.externalAchievement.findUnique({
        where: {id}, select: {status: true, revision: true, duplicateWarning: true},
      });
      if (!current) throw new NotFoundException('Достижение не найдено');
      const allowed = current.status === 'PENDING' ? status === 'APPROVED' || status === 'REJECTED'
        : status === 'PENDING' || (current.status === 'APPROVED' && status === 'REVOKED');
      if (!allowed || current.revision !== revision) {
        throw new ConflictException('Достижение уже проверено или изменилось. Обновите список.');
      }
      if (current.duplicateWarning && status === 'APPROVED' && !confirmSeparateEvent) {
        throw new ConflictException('Сверьте похожие заявки и подтвердите, что это отдельное соревнование.');
      }
      const updated = await tx.externalAchievement.updateMany({
        where: {id, revision, status: current.status},
        data: {status, rejectionReason, reviewedAt: new Date(), reviewedById: actor.sub, revision: {increment: 1}},
      });
      if (!updated.count) throw new ConflictException('Достижение уже проверено или изменилось. Обновите список.');
      await this.audit(tx, actor.sub, id, 'EXTERNAL_ACHIEVEMENT_REVIEWED',
        {revision: revision + 1, previousStatus: current.status, status, reason: rejectionReason, confirmSeparateEvent});
      return tx.externalAchievement.findUniqueOrThrow({where: {id}, select: privateFields});
    });
  }

  async changeVisibility(actor: Actor, id: string, raw: unknown) {
    const userId = this.owner(actor);
    const {revision, publish} = readVisibility(raw);
    return this.prisma.$transaction(async tx => {
      const record = await tx.externalAchievement.findFirst({where: {id, userId}, select: {status: true}});
      if (!record) throw new NotFoundException('Достижение не найдено');
      if (publish && record.status !== 'APPROVED') throw new ConflictException('Публикация доступна после подтверждения');
      const updated = await tx.externalAchievement.updateMany({
        where: {id, userId, revision}, data: {publish, revision: {increment: 1}},
      });
      if (!updated.count) throw new ConflictException('Достижение уже изменилось. Обновите список.');
      await this.audit(tx, userId, id, 'EXTERNAL_ACHIEVEMENT_VISIBILITY', {revision: revision + 1, publish});
      return tx.externalAchievement.findUniqueOrThrow({where: {id}, select: privateFields});
    });
  }

  async history(actor: Actor, id: string, cursor: unknown) {
    this.admin(actor);
    if (cursor !== undefined && (typeof cursor !== 'string' || !/^[0-9a-f-]{36}$/.test(cursor))) {
      throw new BadRequestException('Некорректная страница истории');
    }
    if (!await this.prisma.externalAchievement.findUnique({where: {id}, select: {id: true}})) {
      throw new NotFoundException('Достижение не найдено');
    }
    const where = {entity: 'ExternalAchievement', entityId: id};
    const rows = await this.prisma.auditLog.findMany({
      where, take: pageSize + 1, orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      ...(typeof cursor === 'string' ? {cursor: {id: cursor}, skip: 1} : {}),
      select: {id: true, action: true, metadata: true, createdAt: true, user: {select: {id: true, name: true, email: true}}},
    });
    const data = rows.slice(0, pageSize);
    return {data, nextCursor: rows.length > pageSize ? data.at(-1)?.id ?? null : null};
  }

  private async assertProofOwnership(tx: Prisma.TransactionClient, userId: string, id?: string | null) {
    if (!id) return;
    const file = await tx.externalAchievementProofUpload.findFirst({
      where: {id, userId, completedAt: {not: null},
        expiresAt: {gt: new Date()}, externalAchievement: {is: null}},
      select: {id: true},
    });
    if (!file) throw new NotFoundException('Файл недоступен. Загрузите подтверждение заново.');
  }

  private async checkDuplicates(tx: Prisma.TransactionClient, userId: string, submission: ReturnType<typeof readSubmission>, raw: unknown, editingId?: string) {
    // The fingerprint handles exact submissions and this transaction lock covers
    // equivalent names and unresolved dates, including records from older clients.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'external-achievements:'+userId}))`;
    const rows = await tx.externalAchievement.findMany({
      where: {userId, year: submission.year, ...(editingId ? {id: {not: editingId}} : {})},
      select: {id: true, eventDate: true, format: true, event: true, direction: true, className: true},
    });
    const identity = eventIdentity(submission);
    const similar = rows.filter(row => eventIdentity(row) === identity);
    const exact = similar.find(row => row.eventDate?.getTime() === submission.eventDate?.getTime());
    if (exact) throw new ConflictException({code: 'ACHIEVEMENT_DUPLICATE', achievementId: exact.id, existing: exact,
      message: 'Такое достижение уже добавлено. Откройте его для редактирования.'});
    if (similar.length && (raw as {confirmSeparateEvent?: unknown}).confirmSeparateEvent !== true) {
      throw new ConflictException({code: 'ACHIEVEMENT_SIMILAR', achievementId: similar[0].id, existing: similar[0],
        message: 'Есть похожая заявка. Сверьте её. Для отдельного соревнования укажите дату и отправьте на проверку.'});
    }
    if (similar.length && !submission.eventDate) {
      throw new BadRequestException('Укажите дату отдельного соревнования');
    }
    return similar.length > 0;
  }

  private owner(actor: Actor) {
    if (!actor.participantId) throw new ForbiddenException('Сначала создайте спортивный профиль');
    return actor.sub;
  }

  private admin(actor: Actor) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Проверка достижений доступна администратору');
  }

  private async page<T extends Prisma.ExternalAchievementSelect>(where: Where, cursor: unknown, select: T) {
    if (cursor !== undefined && (typeof cursor !== 'string' || !/^[0-9a-f-]{36}$/.test(cursor))) {
      throw new BadRequestException('Некорректная страница достижений');
    }
    const anchor = cursor === undefined ? null : await this.prisma.externalAchievement.findFirst({
      where: {...where, id: cursor}, select: {id: true, submittedAt: true},
    });
    if (cursor !== undefined && !anchor) throw new BadRequestException('Страница изменилась. Откройте список заново.');
    const order = where.status === 'PENDING' ? 'asc' : 'desc';
    const rows = await this.prisma.externalAchievement.findMany({
      where: {...where, ...(anchor ? {AND: [{OR: [
        {submittedAt: order === 'asc' ? {gt: anchor.submittedAt} : {lt: anchor.submittedAt}},
        {submittedAt: anchor.submittedAt, id: order === 'asc' ? {gt: anchor.id} : {lt: anchor.id}},
      ]}]} : {})},
      orderBy: [{submittedAt: order}, {id: order}], take: pageSize + 1, select: {...select, id: true},
    });
    const data = rows.slice(0, pageSize);
    const last = data.at(-1);
    const nextCursor = rows.length > pageSize && last && 'id' in last && typeof last.id === 'string' ? last.id : null;
    return {data, nextCursor};
  }

  private audit(tx: Prisma.TransactionClient, userId: string, id: string, action: string, metadata: Prisma.InputJsonValue) {
    return tx.auditLog.create({data: {userId, action, entity: 'ExternalAchievement', entityId: id, metadata}});
  }

  private async unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Такое достижение уже добавлено. Откройте его для редактирования.');
      }
      throw error;
    }
  }
}
