import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma } from '../generated/prisma/client';
import { mayPublish, publicationVersion } from '../participants/publication-consent';
import { PrismaService } from '../prisma/prisma.service';
import { readReview, readRevision, readSubmission } from './external-achievement-input';

type Actor = AuthenticatedRequest['user'];
type Where = Prisma.ExternalAchievementWhereInput;
const pageSize = 24;
const publicFields = {
  id: true, format: true, event: true, year: true, eventDate: true, direction: true,
  className: true, result: true, place: true, title: true,
} satisfies Prisma.ExternalAchievementSelect;
const privateFields = {
  ...publicFields, evidenceUrl: true, publish: true, status: true,
  revision: true, rejectionReason: true, submittedAt: true, reviewedAt: true,
} satisfies Prisma.ExternalAchievementSelect;

@Injectable()
export class ExternalAchievementsService {
  constructor(private readonly prisma: PrismaService) {}

  listOwn(actor: Actor, cursor: unknown) {
    return this.page({userId: this.owner(actor)}, cursor, privateFields);
  }

  listAdmin(actor: Actor, status: unknown, cursor: unknown) {
    this.admin(actor);
    if (status !== undefined && status !== 'PENDING' && status !== 'APPROVED' && status !== 'REJECTED') {
      throw new BadRequestException('Некорректный статус проверки');
    }
    return this.page({status: status ?? 'PENDING'}, cursor, {
      ...privateFields,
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
      const row = await tx.externalAchievement.create({data: {userId, ...submission}, select: privateFields});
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
      if (!await tx.externalAchievement.findFirst({where, select: {id: true}})) {
        throw new NotFoundException('Достижение не найдено');
      }
      const updated = await tx.externalAchievement.updateMany({
        where: {...where, revision},
        data: {...submission, revision: {increment: 1}, submittedAt: new Date(), status: 'PENDING',
          rejectionReason: null, reviewedAt: null},
      });
      if (!updated.count) throw new ConflictException('Достижение уже изменилось. Обновите список.');
      await this.audit(tx, actor.sub, id, 'EXTERNAL_ACHIEVEMENT_RESUBMITTED', {revision: revision + 1});
      return tx.externalAchievement.findUniqueOrThrow({where: {id}, select: privateFields});
    }));
  }

  async review(actor: Actor, id: string, raw: unknown) {
    this.admin(actor);
    const {revision, status, rejectionReason} = readReview(raw);
    return this.prisma.$transaction(async tx => {
      const updated = await tx.externalAchievement.updateMany({
        where: {id, revision, status: 'PENDING'},
        data: {status, rejectionReason, reviewedAt: new Date(), revision: {increment: 1}},
      });
      if (!updated.count) throw new ConflictException('Достижение уже проверено или изменилось. Обновите список.');
      await this.audit(tx, actor.sub, id, 'EXTERNAL_ACHIEVEMENT_REVIEWED', {revision: revision + 1, status});
      return tx.externalAchievement.findUniqueOrThrow({where: {id}, select: privateFields});
    });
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
      where: {...where, ...(anchor ? {OR: [
        {submittedAt: order === 'asc' ? {gt: anchor.submittedAt} : {lt: anchor.submittedAt}},
        {submittedAt: anchor.submittedAt, id: order === 'asc' ? {gt: anchor.id} : {lt: anchor.id}},
      ]} : {})},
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
