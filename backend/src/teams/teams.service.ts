import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { mayPublish, publicationVersion } from '../participants/publication-consent';
import { teamPostIdFromAssetKey } from './team-photo-keys';
import { groupPublishedTeamPerformances } from './team-standings';
import type {
  CreateTeamDto,
  UpdateTeamDto,
  TeamPostDto,
  MembershipDecisionDto,
} from './teams.dto';

type Db = Prisma.TransactionClient;
type TeamResultRow = {
  id: string; place: number | null; value: { toString(): string }; unit: string;
  registration: {
    participant: { id: string; firstName: string; lastName: string };
    stage: { id: string; name: string; city: string | null; date: Date };
  };
  registrationClass: { class: { name: string; direction: { name: string } } };
};

/** Individual performances only; team championship points need a separate ruleset. */
function formatTeamAchievements(
  teamId: string, teamName: string,
  scope: 'CURRENT_PUBLIC_MEMBERS' | 'FIRST_PASSED_INSPECTION',
  results: TeamResultRow[],
) {
    const limit = 500;
    const truncated = results.length > limit;
    // Counters cover at most 500 individual performances of current public
    // members, never official historical team medals or team championship points.
    const performers = new Set<string>();
    const directions = new Map<string, number>();
    let podiums = 0;
    let firstPlaces = 0;
    const stageMap = new Map<string, {
      id: string; name: string; city: string | null; date: Date;
      performances: {
        id: string; participant: { id: string; firstName: string; lastName: string };
        direction: string; className: string; value: string; unit: string; place: number | null;
      }[];
    }>();
    for (const result of results.slice(0, limit)) {
      const stage = result.registration.stage;
      performers.add(result.registration.participant.id);
      const direction = result.registrationClass.class.direction.name;
      directions.set(direction, (directions.get(direction) ?? 0) + 1);
      if (result.place !== null && result.place >= 1 && result.place <= 3) podiums++;
      if (result.place === 1) firstPlaces++;
      const item = stageMap.get(stage.id) ?? {
        id: stage.id, name: stage.name, city: stage.city, date: stage.date,
        performances: [],
      };
      item.performances.push({
        id: result.id,
        participant: result.registration.participant,
        direction: result.registrationClass.class.direction.name,
        className: result.registrationClass.class.name,
        value: result.value.toString(),
        unit: result.unit,
        place: result.place,
      });
      stageMap.set(stage.id, item);
    }
    return {
      teamId,
      teamName,
      scope,
      total: results.length > limit ? limit : results.length,
      truncated,
      stages: [...stageMap.values()],
      summary: {
        participants: performers.size,
        podiums,
        firstPlaces,
        directions: [...directions.entries()]
          .sort(([a], [b]) => a.localeCompare(b, 'ru'))
          .map(([name, performances]) => ({ name, performances })),
      },
    };
}

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  city: true,
} as const;
const publicPersonSelect = { ...personSelect, photoUrl: true } as const;
const publicConsentSelect = {isPublic:true,publicationConsent:true,publicationConsentAt:true,
  publicationConsentVersion:true,publicationRestrictions:true} as const;
const consentPersonSelect = {...publicPersonSelect,...publicConsentSelect} as const;
function publicTeamPerson(row: Prisma.ParticipantGetPayload<{select:typeof consentPersonSelect}>, version: string | null) {
  if (!mayPublish(row,'identity',version) || !mayPublish(row,'team',version)) return null;
  return {id:row.id,firstName:row.firstName,lastName:row.lastName,
    city:mayPublish(row,'city',version)?row.city:null,
    photoUrl:mayPublish(row,'profilePhoto',version)?row.photoUrl:null};
}
export const teamNameKey = (name: string) =>
  name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  private async actor(request: AuthenticatedRequest, db: Db = this.prisma) {
    const user = request.user?.sub
      ? await db.user.findUnique({
          where: { id: request.user.sub },
          select: {
            id: true,
            role: true,
            isActive: true,
            emailVerifiedAt: true,
            participantId: true,
          },
        })
      : null;
    if (!user?.isActive || !user.emailVerifiedAt)
      throw new UnauthorizedException(
        'Требуется активный аккаунт с подтверждённым email',
      );
    return user;
  }
  private admin(user: { role: string }) {
    if (user.role !== 'ADMIN')
      throw new ForbiddenException('Действие доступно только ADMIN');
  }
  private async managed(
    user: { id: string; role: string },
    id: string,
    db: Db = this.prisma,
  ) {
    const team = await db.team.findUnique({ where: { id } });
    // Use the same failure for an absent/foreign team, avoiding ID enumeration.
    if (
      !team ||
      (user.role !== 'ADMIN' &&
        (team.commanderUserId !== user.id || !team.isActive))
    )
      throw new ForbiddenException('Нет доступа к управлению этой командой');
    return team;
  }
  private async transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(fn, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'P2034' && attempt < 2) continue;
        if (code === 'P2002')
          throw new ConflictException(
            'Название, командир или заявка уже заняты. Обновите данные.',
          );
        if (code === 'P2034')
          throw new ConflictException(
            'Данные изменились одновременно. Обновите страницу и повторите действие.',
          );
        throw error;
      }
    }
    throw new ConflictException('Повторите действие');
  }
  private audit(
    db: Db,
    userId: string,
    action: string,
    id: string,
    metadata?: Prisma.InputJsonValue,
  ) {
    return db.auditLog.create({
      data: {
        userId,
        action,
        entity: 'Team',
        entityId: id,
        ...(metadata ? { metadata } : {}),
      },
    });
  }
  private text(value: unknown, max: number, required = false) {
    if (
      typeof value !== 'string' ||
      value.trim().length > max ||
      (required && !value.trim())
    )
      throw new BadRequestException(
        'Проверьте заполнение и длину полей команды',
      );
    return value.trim();
  }
  private async commander(db: Db, id?: string | null) {
    if (!id) return null;
    const user = await db.user.findUnique({
      where: { id },
      select: { isActive: true, emailVerifiedAt: true },
    });
    if (!user?.isActive || !user.emailVerifiedAt)
      throw new BadRequestException(
        'Командир должен иметь активный аккаунт с подтверждённым email',
      );
    return id;
  }

  async createTeam(request: AuthenticatedRequest, input: CreateTeamDto) {
    this.admin(await this.actor(request));
    const name = this.text(input.name, 120, true).replace(/\s+/g, ' ');
    const nameKey = teamNameKey(name);
    if (nameKey.length > 120)
      throw new BadRequestException('Слишком длинное название команды');
    return this.transaction(async (db) => {
      const user = await this.actor(request, db);
      this.admin(user);
      const team = await db.team.create({
        data: {
          name,
          nameKey,
          description: this.text(input.description ?? '', 4000),
          commanderUserId: await this.commander(db, input.commanderUserId),
        },
      });
      await this.audit(db, user.id, 'TEAM_CREATED', team.id);
      return team;
    });
  }
  async updateTeam(
    request: AuthenticatedRequest,
    id: string,
    input: UpdateTeamDto,
  ) {
    const actor = await this.actor(request);
    await this.managed(actor, id);
    if (
      actor.role !== 'ADMIN' &&
      [input.name, input.commanderUserId, input.isActive].some(
        (value) => value !== undefined,
      )
    )
      throw new ForbiddenException(
        'Название, командир и статус изменяются только ADMIN',
      );
    return this.transaction(async (db) => {
      const user = await this.actor(request, db);
      await this.managed(user, id, db);
      if (
        user.role !== 'ADMIN' &&
        [input.name, input.commanderUserId, input.isActive].some(
          (value) => value !== undefined,
        )
      )
        this.admin(user);
      const data: Prisma.TeamUpdateInput = {};
      if (input.name !== undefined) {
        const name = this.text(input.name, 120, true).replace(/\s+/g, ' ');
        const nameKey = teamNameKey(name);
        if (nameKey.length > 120)
          throw new BadRequestException('Слишком длинное название команды');
        data.name = name;
        data.nameKey = nameKey;
      }
      if (input.description !== undefined)
        data.description = this.text(input.description, 4000);
      if (input.commanderUserId !== undefined) {
        const commanderUserId = await this.commander(db, input.commanderUserId);
        data.commander = commanderUserId
          ? { connect: { id: commanderUserId } }
          : { disconnect: true };
      }
      if (input.isActive !== undefined) {
        if (typeof input.isActive !== 'boolean')
          throw new BadRequestException('Некорректный статус команды');
        data.isActive = input.isActive;
      }
      const team = await db.team.update({ where: { id }, data });
      await this.audit(db, user.id, 'TEAM_UPDATED', id, {
        fields: Object.keys(data),
      });
      return team;
    });
  }
  async adminList(request: AuthenticatedRequest) {
    this.admin(await this.actor(request));
    const [teams, users] = await Promise.all([
      this.prisma.team.findMany({
        orderBy: { name: 'asc' },
        include: {
          commander: { select: { id: true, name: true, email: true } },
          memberships: {
            orderBy: { createdAt: 'desc' },
            include: { participant: { select: personSelect } },
          },
          posts: { orderBy: { createdAt: 'desc' } },
        },
      }),
      this.prisma.user.findMany({
        where: { isActive: true, emailVerifiedAt: { not: null } },
        select: { id: true, name: true, email: true },
        orderBy: { email: 'asc' },
      }),
    ]);
    return { teams, users };
  }
  async mine(request: AuthenticatedRequest) {
    const user = await this.actor(request);
    const [membership, commandedTeam] = await Promise.all([
      user.participantId
        ? this.prisma.teamMembership.findUnique({
            where: { participantId: user.participantId },
            include: {
              team: { select: { id: true, name: true, isActive: true } },
            },
          })
        : null,
      this.prisma.team.findUnique({
        where: { commanderUserId: user.id },
        include: {
          memberships: {
            where: { status: { in: ['PENDING', 'APPROVED'] } },
            orderBy: { createdAt: 'desc' },
            include: { participant: { select: personSelect } },
          },
          posts: { orderBy: { createdAt: 'desc' } },
        },
      }),
    ]);
    return { membership, commandedTeam };
  }
  async requestMembership(request: AuthenticatedRequest, teamId: string) {
    await this.actor(request);
    return this.transaction(async (db) => {
      const user = await this.actor(request, db);
      if (!user.participantId)
        throw new BadRequestException('Сначала привяжите профиль участника');
      const team = await db.team.findUnique({ where: { id: teamId } });
      if (!team?.isActive)
        throw new NotFoundException('Команда не принимает заявки');
      const existing = await db.teamMembership.findUnique({
        where: { participantId: user.participantId },
      });
      if (existing && ['PENDING', 'APPROVED'].includes(existing.status)) {
        if (existing.teamId === teamId) return existing;
        throw new ConflictException(
          'Сначала отмените текущую заявку или выйдите из команды',
        );
      }
      const membership = await db.teamMembership.upsert({
        where: { participantId: user.participantId },
        create: { teamId, participantId: user.participantId },
        update: { teamId, status: 'PENDING', createdAt: new Date() },
      });
      await this.audit(db, user.id, 'TEAM_MEMBERSHIP_REQUESTED', teamId, {
        membershipId: membership.id,
      });
      return membership;
    });
  }
  async leave(request: AuthenticatedRequest) {
    await this.actor(request);
    return this.transaction(async (db) => {
      const user = await this.actor(request, db);
      const member = user.participantId
        ? await db.teamMembership.findUnique({
            where: { participantId: user.participantId },
          })
        : null;
      if (!member || !['PENDING', 'APPROVED'].includes(member.status))
        return { success: true };
      await db.teamMembership.update({
        where: { id: member.id },
        data: { status: 'LEFT' },
      });
      await this.audit(db, user.id, 'TEAM_MEMBERSHIP_LEFT', member.teamId, {
        membershipId: member.id,
      });
      return { success: true };
    });
  }
  async decideMembership(
    request: AuthenticatedRequest,
    teamId: string,
    id: string,
    input: MembershipDecisionDto,
  ) {
    await this.managed(await this.actor(request), teamId);
    return this.transaction(async (db) => {
      const user = await this.actor(request, db);
      await this.managed(user, teamId, db);
      const member = await db.teamMembership.findUnique({ where: { id } });
      if (!member || member.teamId !== teamId)
        throw new NotFoundException('Заявка не найдена');
      if (!['APPROVED', 'REJECTED', 'LEFT'].includes(input.status))
        throw new BadRequestException('Некорректное решение');
      if (member.status === input.status) return member;
      if (
        (input.status === 'LEFT' && member.status !== 'APPROVED') ||
        (input.status !== 'LEFT' && member.status !== 'PENDING')
      )
        throw new ConflictException(
          'Статус заявки уже изменён. Обновите страницу.',
        );
      const updated = await db.teamMembership.update({
        where: { id },
        data: { status: input.status },
      });
      await this.audit(db, user.id, 'TEAM_MEMBERSHIP_' + input.status, teamId, {
        membershipId: id,
      });
      return updated;
    });
  }
  private reviewRevision(value: string) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))
      throw new BadRequestException('Нужна актуальная версия материала. Обновите очередь.');
    const date = new Date(value);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== value)
      throw new BadRequestException('Некорректная версия материала');
    return date;
  }

  /**
   * Approve the stored, reviewed snapshot without accepting title, text or
   * gallery keys back from the browser. Serializable transaction + status CAS
   * ensures that an earlier withdrawn/updated review cannot be published.
   */
  async approvePost(
    request: AuthenticatedRequest,
    teamId: string,
    postId: string,
    reviewedAt: string,
  ) {
    this.admin(await this.actor(request));
    const reviewedVersion = this.reviewRevision(reviewedAt);
    return this.transaction(async (db) => {
      const actor = await this.actor(request, db);
      this.admin(actor);
      await this.managed(actor, teamId, db);
      const post = await db.teamPost.findUnique({ where: { id: postId } });
      if (!post || post.teamId !== teamId)
        throw new NotFoundException('Материал команды не найден');
      if (post.status !== 'IN_REVIEW' ||
          post.updatedAt.getTime() !== reviewedVersion.getTime())
        throw new ConflictException(
          'Материал уже изменён или отозван с проверки. Обновите список.',
        );
      const updated = await db.teamPost.updateMany({
        where: { id: postId, teamId, status: 'IN_REVIEW', updatedAt: reviewedVersion },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
      });
      if (updated.count !== 1)
        throw new ConflictException(
          'Материал изменён во время публикации. Обновите список.',
        );
      await this.audit(db, actor.id, 'TEAM_POST_PUBLISHED', teamId, {
        postId,
        moderation: 'STORED_REVIEWED_SNAPSHOT',
      });
      return db.teamPost.findUniqueOrThrow({ where: { id: postId } });
    });
  }

  /**
   * Return a submitted post for revision without replaying potentially stale
   * client-side title, body or gallery data over its stored snapshot.
   */
  async returnPostToDraft(
    request: AuthenticatedRequest,
    teamId: string,
    postId: string,
    reviewedAt: string,
  ) {
    this.admin(await this.actor(request));
    const reviewedVersion = this.reviewRevision(reviewedAt);
    return this.transaction(async (db) => {
      const actor = await this.actor(request, db);
      this.admin(actor);
      await this.managed(actor, teamId, db);
      const post = await db.teamPost.findUnique({ where: { id: postId } });
      if (!post || post.teamId !== teamId)
        throw new NotFoundException('Материал команды не найден');
      if (post.status !== 'IN_REVIEW' ||
          post.updatedAt.getTime() !== reviewedVersion.getTime())
        throw new ConflictException(
          'Материал уже отозван или изменён. Обновите список.',
        );
      const updated = await db.teamPost.updateMany({
        where: { id: postId, teamId, status: 'IN_REVIEW', updatedAt: reviewedVersion },
        data: { status: 'DRAFT', publishedAt: null },
      });
      if (updated.count !== 1)
        throw new ConflictException(
          'Материал изменён во время проверки. Обновите список.',
        );
      await this.audit(db, actor.id, 'TEAM_POST_RETURNED_FOR_REVISION', teamId, {
        postId,
      });
      return db.teamPost.findUniqueOrThrow({ where: { id: postId } });
    });
  }

  async savePost(
    request: AuthenticatedRequest,
    teamId: string,
    input: TeamPostDto,
    id?: string,
  ) {
    const actor = await this.actor(request);
    await this.managed(actor, teamId);
    if (input.status === 'PUBLISHED') {
      this.admin(actor);
      throw new BadRequestException(
        'Для публикации используйте отдельное подтверждение материала на проверке.',
      );
    }
    if (
      !['DRAFT', 'IN_REVIEW', 'PUBLISHED'].includes(input.status) ||
      !['NEWS', 'ACHIEVEMENT'].includes(input.kind)
    )
      throw new BadRequestException('Некорректный тип или статус публикации');
    const title = this.text(input.title, 160, true),
      body = this.text(input.body, 10000, true);
    return this.transaction(async (db) => {
      const user = await this.actor(request, db);
      await this.managed(user, teamId, db);
      if (input.status === 'PUBLISHED') this.admin(user);
      const existing = id
        ? await db.teamPost.findUnique({ where: { id } })
        : null;
      if (id && (!existing || existing.teamId !== teamId))
        throw new NotFoundException('Публикация не найдена');
      if (existing?.status === 'PUBLISHED' && user.role !== 'ADMIN')
        throw new ForbiddenException(
          'Опубликованный материал сначала должен вернуть в черновик ADMIN',
        );
      // An IN_REVIEW post is frozen for the commander. Otherwise photos can
      // be swapped after an admin opens the review but before publication.
      if (existing?.status === 'IN_REVIEW' && user.role !== 'ADMIN' &&
          input.status !== 'DRAFT')
        throw new ForbiddenException('Для редактирования сначала отзовите материал с проверки');
      // Withdrawing a post invalidates an administrator's old approval screen.
      if (input.status === 'PUBLISHED' && existing?.status !== 'IN_REVIEW')
        throw new ConflictException('Публиковать можно только материал, ожидающий проверки');
      const images = input.images;
      if (images !== undefined) {
        if (!Array.isArray(images) || images.length > 8 ||
            new Set(images).size !== images.length ||
            (!existing && images.length > 0) ||
            (existing && images.some(key => teamPostIdFromAssetKey(key) !== existing.id))) {
          throw new BadRequestException('Фотографии должны принадлежать этой публикации (не более восьми)');
        }
        const verified = images.length ? await db.mediaUpload.findMany({
          where: { targetType: 'SITE_ASSET', targetId: { in: images }, completedAt: { not: null } },
          select: { targetId: true },
        }) : [];
        if (new Set(verified.map(row => row.targetId)).size !== images.length) {
          throw new BadRequestException('Сначала загрузите фотографии в защищённое хранилище');
        }
      }
      const data = {
        kind: input.kind,
        title,
        body,
        status: input.status,
        ...(images !== undefined ? { images } : {}),
        publishedAt:
          input.status === 'PUBLISHED'
            ? (existing?.publishedAt ?? new Date())
            : null,
      };
      const post = id
        ? await db.teamPost.update({ where: { id }, data })
        : await db.teamPost.create({
            data: { ...data, teamId, authorUserId: user.id },
          });
      await this.audit(db, user.id, 'TEAM_POST_' + input.status, teamId, {
        postId: post.id,
      });
      return post;
    });
  }
  /**
   * Published stage performances of the team CURRENTLY approved and publicly
   * visible members. This is intentionally not an historical team medal ledger:
   * membership can change, and importing old results must not fabricate the
   * team to which a participant belonged at the time of that stage.
   */
  async publicStageAchievements(teamId: string) {
    return this.prisma.$transaction(async db => {
    const settings = await db.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
    const version = publicationVersion(settings?.legal);
    const team = await db.team.findUnique({
      where: { id: teamId },
      select: {
        id: true, name: true,
        memberships: {
          where: { status: 'APPROVED', participant: {isPublic:true,mergeAsSource:{is:null}} },
          select: { participant: {select:consentPersonSelect} },
        },
      },
    });
    if (!team) throw new NotFoundException('Команда не найдена');
    const memberIds = team.memberships.filter(({participant})=>publicTeamPerson(participant,version) && mayPublish(participant,'results',version)).map(row=>row.participant.id);
    if (!memberIds.length) return {
      teamId: team.id, teamName: team.name, scope: 'CURRENT_PUBLIC_MEMBERS',
      total: 0, truncated: false, stages: [],
      summary: { participants: 0, podiums: 0, firstPlaces: 0, directions: [] },
    };
    const limit = 500;
    const results = await db.result.findMany({
      where: {
        registration: {
          participantId: { in: memberIds },
          status: 'ACTIVE',
          stage: { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
        },
      },
      select: {
        id: true, place: true, value: true, unit: true,
        registration: {
          select: {
            participant: { select: { id: true, firstName: true, lastName: true } },
            stage: { select: { id: true, name: true, city: true, date: true } },
          },
        },
        registrationClass: {
          select: {
            class: { select: { id: true, name: true, direction: { select: { name: true } } } },
          },
        },
      },
      orderBy: [{ registration: { stage: { date: 'desc' } } }, { place: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return formatTeamAchievements(team.id, team.name, 'CURRENT_PUBLIC_MEMBERS', results);
    }, {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  /**
   * Only verified first-PASSED inspection affiliation. Never infer historical
   * team medals from current roster or old free-text participant.team.
   */
  async publicInspectedStageAchievements(teamId: string) {
    const team = await this.prisma.team.findUnique({
      where: { id: teamId }, select: { id: true, name: true },
    });
    if (!team) throw new NotFoundException('Команда не найдена');
    const results = await this.prisma.result.findMany({
      where: {
        registration: {
          teamIdAtInspection: team.id,
          teamAffiliationCapturedAt: { not: null },
          status: 'ACTIVE',
          stage: {
            isDeleted: false,
            status: { in: ['PUBLISHED', 'COMPLETED'] },
            resultsPublishedAt: { not: null },
          },
        },
      },
      select: {
        id: true, place: true, value: true, unit: true,
        registration: {
          select: {
            participant: { select: { id: true, firstName: true, lastName: true } },
            stage: { select: { id: true, name: true, city: true, date: true } },
          },
        },
        registrationClass: {
          select: {
            class: { select: { name: true, direction: { select: { name: true } } } },
          },
        },
      },
      orderBy: [
        { registration: { stage: { date: 'desc' } } },
        { place: 'asc' }, { id: 'asc' },
      ],
      take: 501,
    });
    return formatTeamAchievements(team.id, team.name, 'FIRST_PASSED_INSPECTION', results);
  }

  /**
   * Cross-team comparison for one selected stage OR season. The frozen first
   * passed inspection is the only source of historical team membership.
   * Never mix DB and MPS into invented team scores.
   */
  async publicStandings(scope: { stageId?: string; seasonId?: string; direction?: string }) {
    const {stageId,seasonId,direction}=scope;
    const valid=(id:unknown)=>typeof id==='string'&&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if(Boolean(stageId)===Boolean(seasonId)||
       (stageId&&!valid(stageId))||(seasonId&&!valid(seasonId))){
      throw new BadRequestException('Выберите один действительный сезон или этап');
    }
    if(direction!==undefined && (typeof direction!=='string'||!direction.trim()||direction.length>100)){
      throw new BadRequestException('Некорректное направление');
    }
    const type=stageId?'STAGE':'SEASON';
    const id=stageId||seasonId!;
    const limit=1500;
    const rows=await this.prisma.result.findMany({
      where:{
       ...(direction?{registrationClass:{class:{direction:{name:direction}}}}:{}),
       registration:{
        teamIdAtInspection:{not:null},
        teamAffiliationCapturedAt:{not:null},
        status:'ACTIVE',
        stage:{
          isDeleted:false,
          status:{in:['PUBLISHED','COMPLETED']},
          resultsPublishedAt:{not:null},
          ...(stageId?{id:stageId}:{seasonId}),
        },
      }},
      select:{
        id:true,place:true,value:true,unit:true,
        registration:{select:{
          teamIdAtInspection:true,teamNameAtInspection:true,
          participant:{select:{id:true,firstName:true,lastName:true}},
          stage:{select:{id:true,name:true,city:true,date:true,seasonId:true}},
        }},
        registrationClass:{select:{
          class:{select:{id:true,name:true,direction:{select:{name:true}}}},
        }},
      },
      orderBy:[{registration:{stage:{date:'desc'}}},{place:'asc'},{id:'asc'}],
      take:limit+1,
    });
    const displayed=rows.slice(0,limit);
    const teamIds=[...new Set(displayed.map(row=>row.registration.teamIdAtInspection)
      .filter((value):value is string=>Boolean(value)))];
    const names=teamIds.length?await this.prisma.team.findMany({
      where:{id:{in:teamIds}},select:{id:true,name:true},
    }):[];
    const teams=groupPublishedTeamPerformances(displayed,
      new Map(names.map(team=>[team.id,team.name])));
    return {scope:{type,id},total:displayed.length,truncated:rows.length>limit,
      order:'FIRST_PLACES_THEN_PODIUMS_THEN_RESULTS',direction:direction||null,teams};
  }

  async publicTeams() {
    return this.prisma.$transaction(async db => {
    const settings = await db.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
    const version = publicationVersion(settings?.legal);
    const [teams, people] = await Promise.all([
      db.team.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          nameKey: true,
          description: true,
          isActive: true,
          memberships: {
            where: { status: 'APPROVED', participant: { isPublic: true, mergeAsSource:{is:null} } },
            select: { participant: { select: consentPersonSelect } },
          },
          posts: {
            where: { status: 'PUBLISHED' },
            orderBy: { publishedAt: 'desc' },
            select: {
              id: true,
              kind: true,
              title: true,
              body: true,
              images: true,
              publishedAt: true,
            },
          },
        },
      }),
      db.participant.findMany({
        where: { isPublic: true, mergeAsSource:{is:null}, team: { not: null } },
        select: { ...consentPersonSelect, team: true },
      }),
    ]);
    const directory = new Map<
      string,
      {
        id: string | null;
        name: string;
        description: string;
        isActive: boolean;
        members: NonNullable<ReturnType<typeof publicTeamPerson>>[];
        historicalMembers: NonNullable<ReturnType<typeof publicTeamPerson>>[];
        posts: unknown[];
      }
    >();
    for (const team of teams)
      directory.set(team.nameKey, {
        id: team.id,
        name: team.name,
        description: team.description,
        isActive: team.isActive,
        members: team.memberships.flatMap(m=>{const person=publicTeamPerson(m.participant,version);return person?[person]:[]}),
        historicalMembers: [],
        posts: team.posts,
      });
    for (const person of people) {
      const publicPerson = publicTeamPerson(person,version);
      if (!publicPerson) continue;
      const name = person.team?.trim();
      if (!name) continue;
      const key = teamNameKey(name);
      if (!directory.has(key))
        directory.set(key, {
          id: null,
          name,
          description: '',
          isActive: false,
          members: [],
          historicalMembers: [],
          posts: [],
        });
      const team = directory.get(key)!;
      if (!team.members.some((member) => member.id === person.id)) {
        team.historicalMembers.push(publicPerson);
      }
    }
    return [...directory.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'ru'),
    );
    }, {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});
  }
}
