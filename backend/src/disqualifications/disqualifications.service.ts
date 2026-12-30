import {russianStageWhere,russianSeasonWhere,russianResultWhere} from '../common/sporting-scope';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CompetitionRecalculationService } from './competition-recalculation.service';
import {readSignedVenueBanSnapshot,readSignedVenueDisqualifications} from '../stages/venue-disqualification-snapshot';
import { Prisma } from '../generated/prisma/client';

type DisqualificationScope =
  | 'STAGE'
  | 'SEASON'
  | 'FORMAT';

type DisqualificationStatus =
  | 'ACTIVE'
  | 'REVOKED';

@Injectable()
export class DisqualificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly competitionRecalculationService: CompetitionRecalculationService,
  ) {}

  /**
   * Создание дисквалификации.
   *
   * STAGE:
   *   stageId обязателен.
   *
   * SEASON:
   *   seasonId обязателен.
   *
   * FORMAT:
   *   stageId и seasonId запрещены.
   */
  async create(body: {
    participantId: string;
    scope: DisqualificationScope;
    stageId?: string;
    seasonId?: string;
    reason: string;
    issuedByUserId: string;
  }) {
    const reason = body.reason?.trim();

    if (!reason) {
      throw new BadRequestException(
        'Причина дисквалификации обязательна',
      );
    }

    if (!body.issuedByUserId) {
      throw new BadRequestException(
        'Не указан пользователь, выдавший дисквалификацию',
      );
    }

    if (!body.participantId) {
      throw new BadRequestException(
        'Не указан участник',
      );
    }

    const participant =
      await this.prisma.participant.findUnique({
        where: {
          id: body.participantId,
        },
      });

    if (!participant) {
      throw new NotFoundException(
        'Участник не найден',
      );
    }

    const issuer =
      await this.prisma.user.findUnique({
        where: {
          id: body.issuedByUserId,
        },
      });

    if (!issuer) {
      throw new NotFoundException(
        'Пользователь не найден',
      );
    }

    if (!issuer.isActive) {
      throw new ConflictException(
        'Пользователь деактивирован',
      );
    }

    if (issuer.role !== 'ADMIN') {
      throw new ConflictException(
        'Только ADMIN может выдавать дисквалификацию',
      );
    }

    if (body.scope === 'STAGE') {
      if (!body.stageId) {
        throw new BadRequestException(
          'Для дисквалификации STAGE необходимо указать stageId',
        );
      }

      if (body.seasonId) {
        throw new BadRequestException(
          'Для STAGE нельзя указывать seasonId',
        );
      }

      const stage =
        await this.prisma.stage.findUnique({
          where: {
            id: body.stageId,AND:[russianStageWhere()],
          },
        });

      if (!stage) {
        throw new NotFoundException(
          'Этап не найден',
        );
      }
    }

    if (body.scope === 'SEASON') {
      if (!body.seasonId) {
        throw new BadRequestException(
          'Для дисквалификации SEASON необходимо указать seasonId',
        );
      }

      if (body.stageId) {
        throw new BadRequestException(
          'Для SEASON нельзя указывать stageId',
        );
      }

      const season =
        await this.prisma.season.findUnique({
          where: {
            id: body.seasonId,AND:[russianSeasonWhere()],
          },
        });

      if (!season) {
        throw new NotFoundException(
          'Сезон не найден',
        );
      }
    }

    if (body.scope === 'FORMAT') {
      if (body.stageId || body.seasonId) {
        throw new BadRequestException(
          'Для FORMAT нельзя указывать stageId или seasonId',
        );
      }
    }

    const disqualification = await this.prisma.$transaction(async (tx) => {
      // Keep the duplicate check and insert in one serializable transaction.
      // This avoids database-specific advisory-lock calls while still
      // preventing two concurrent requests from creating the same active DQ.
      const existing = await tx.disqualification.findFirst({
        where: {
          participantId: body.participantId,
          scope: body.scope,
          status: 'ACTIVE',
          ...(body.scope === 'STAGE'
            ? { stageId: body.stageId }
            : {}),
          ...(body.scope === 'SEASON'
            ? { seasonId: body.seasonId }
            : {}),
        },
        select: { id: true },
      });

      if (existing) {
        throw new ConflictException(
          'Для участника уже существует активная дисквалификация такого типа',
        );
      }

      const created = await tx.disqualification.create({
        data: {
          participantId: body.participantId,
          scope: body.scope,
          status: 'ACTIVE',
          stageId: body.stageId ?? null,
          seasonId: body.seasonId ?? null,
          reason,
          issuedByUserId: body.issuedByUserId,
        },
        include: this.detailInclude(),
      });

      await tx.auditLog.create({
        data: {
          userId: body.issuedByUserId,
          action: 'DISQUALIFICATION_CREATED',
          entity: 'Disqualification',
          entityId: created.id,
          metadata: {
            participantId: created.participantId,
            scope: created.scope,
            stageId: created.stageId,
            seasonId: created.seasonId,
            reason: created.reason,
          },
        },
      });

      return created;
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });

    /*
     * Дисквалификация начинает действовать сразу.
     *
     * Поэтому после её создания пересчитываем:
     * - ranking;
     * - текущие рекорды.
     */
    await this.competitionRecalculationService
      .recalculateForDisqualification(
        disqualification.scope,
        disqualification.stageId,
        disqualification.seasonId,
      );

    return disqualification;
  }

  /**
   * Получение списка дисквалификаций.
   */
  async findAll(filters?: {
    participantId?: string;
    scope?: DisqualificationScope;
    status?: DisqualificationStatus;
    stageId?: string;
    seasonId?: string;
    search?: string;
  }) {
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const stage=await this.prisma.stage.findUnique({
        where:{id:process.env.VENUE_STAGE_ID??'',AND:[russianStageWhere()]},
        select:{id:true,seasonId:true,stageNumber:true,name:true,city:true,
          season:{select:{id:true,name:true,year:true}}},
      });
      if(!stage)throw new ServiceUnavailableException('Локальный этап не подтверждён');
      const signed=await readSignedVenueBanSnapshot(this.prisma,stage.id,stage.seasonId);
      const ids=[...new Set(signed.map(entry=>entry.participantId))];
      const people=ids.length?await this.prisma.participant.findMany({
        where:{id:{in:ids}},
        select:{id:true,firstName:true,lastName:true,middleName:true,team:true},
      }):[];
      const byId=new Map(people.map(person=>[person.id,person]));
      const query=filters?.search?.trim().toLocaleLowerCase('ru-RU')??'';
      return signed.filter(entry=>
        (!filters?.participantId||entry.participantId===filters.participantId)
        &&(!filters?.scope||entry.scope===filters.scope)
        &&(!filters?.status||filters.status==='ACTIVE')
        &&(!filters?.stageId||entry.stageId===filters.stageId)
        &&(!filters?.seasonId||entry.seasonId===filters.seasonId)
        &&(!query||[byId.get(entry.participantId)?.firstName,
          byId.get(entry.participantId)?.lastName,byId.get(entry.participantId)?.middleName]
          .filter(Boolean).join(' ').toLocaleLowerCase('ru-RU').includes(query))
      ).map(entry=>({
        ...entry,status:'ACTIVE' as const,
        reason:'Подписанный запрет USD. Подробности на основном сервере.',
        participant:byId.get(entry.participantId)??null,
        stage:entry.scope==='STAGE'?stage:null,
        season:entry.scope==='SEASON'?stage.season:null,
        issuedByUser:null,
      }));
    }
    const search = filters?.search?.trim();

    return this.prisma.disqualification.findMany({
      where: {
        AND:[{OR:[{scope:'FORMAT'},{scope:'STAGE',stage:russianStageWhere()},{scope:'SEASON',season:russianSeasonWhere()}]}],
        ...(filters?.participantId
          ? {
              participantId:
                filters.participantId,
            }
          : {}),
        ...(filters?.scope
          ? {
              scope: filters.scope,
            }
          : {}),
        ...(filters?.status
          ? {
              status: filters.status,
            }
          : {}),
        ...(filters?.stageId
          ? {
              stageId: filters.stageId,
            }
          : {}),
        ...(filters?.seasonId
          ? {
              seasonId: filters.seasonId,
            }
          : {}),
        ...(search
          ? {
              OR: [
                {
                  reason: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  participant: {
                    OR: [
                      {
                        firstName: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                      {
                        lastName: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                      {
                        middleName: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                    ],
                  },
                },
                {
                  participant: {
                    team: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: this.detailInclude(),
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async findOne(id: string) {
    const disqualification =
      await this.prisma.disqualification.findUnique({
        where: {
          id,AND:[{OR:[{scope:'FORMAT'},{scope:'STAGE',stage:russianStageWhere()},{scope:'SEASON',season:russianSeasonWhere()}]}],
        },
        include: this.detailInclude(),
      });

    if (!disqualification) {
      throw new NotFoundException(
        'Дисквалификация не найдена',
      );
    }

    return disqualification;
  }

  /**
   * Возвращает активные дисквалификации,
   * действующие для участника на конкретном этапе.
   */
  /** Self-service read-only sanctions. The owner ID comes only from the authenticated session. */
  async listActiveForOwnProfile(participantId?: string | null) {
    if (!participantId) return [];
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const stageId=process.env.VENUE_STAGE_ID??'';
      const stage=await this.prisma.stage.findUnique({
        where:{id:stageId,AND:[russianStageWhere()]},select:{id:true,seasonId:true},
      });
      if(!stage)throw new ServiceUnavailableException('Локальный этап не подтверждён');
      return readSignedVenueDisqualifications(this.prisma,participantId,stage.id,stage.seasonId);
    }
    return this.prisma.disqualification.findMany({
      where: { participantId, status: 'ACTIVE' },
      select: {
        id: true, scope: true, stageId: true, seasonId: true,
        reason: true, createdAt: true, status: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getActiveForParticipantAtStage(
    participantId: string,
    stageId: string,
  ) {
    const stage =
      await this.prisma.stage.findUnique({
        where: {
          id: stageId,AND:[russianStageWhere()],
        },
        select: {
          id: true,
          seasonId: true,
        },
      });

    if (!stage) {
      throw new NotFoundException(
        'Этап не найден',
      );
    }

    if(process.env.USD_VENUE_LAN_MODE==='true')
      return readSignedVenueDisqualifications(this.prisma,participantId,stage.id,stage.seasonId);
    return this.prisma.disqualification.findMany({
      where: {
        participantId,
        status: 'ACTIVE',
        OR: [
          {
            scope: 'FORMAT',
          },
          {
            scope: 'SEASON',
            seasonId: stage.seasonId,
          },
          {
            scope: 'STAGE',
            stageId: stage.id,
          },
        ],
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  /**
   * Проверяет запрет участия.
   */
  async assertParticipantCanRegister(
    participantId: string,
    stageId: string,
  ) {
    const active =
      await this.getActiveForParticipantAtStage(
        participantId,
        stageId,
      );

    if (!active.length) {
      return {
        allowed: true,
        disqualifications: [],
      };
    }

    const format = active.find(
      (item) => item.scope === 'FORMAT',
    );

    if (format) {
      throw new ConflictException({
        message:
          'Участник не может зарегистрироваться: действует дисквалификация FORMAT',
        code:
          'PARTICIPANT_FORMAT_DISQUALIFIED',
        disqualificationId: format.id,
      });
    }

    const season = active.find(
      (item) => item.scope === 'SEASON',
    );

    if (season) {
      throw new ConflictException({
        message:
          'Участник не может зарегистрироваться: действует дисквалификация SEASON на этот сезон',
        code:
          'PARTICIPANT_SEASON_DISQUALIFIED',
        disqualificationId: season.id,
      });
    }

    const stage = active.find(
      (item) => item.scope === 'STAGE',
    );

    if (stage) {
      throw new ConflictException({
        message:
          'Участник не может зарегистрироваться: действует дисквалификация STAGE на этот этап',
        code:
          'PARTICIPANT_STAGE_DISQUALIFIED',
        disqualificationId: stage.id,
      });
    }

    throw new ConflictException(
      'Участник не может зарегистрироваться',
    );
  }

  /**
   * Проверяет, исключён ли результат.
   */
  async isResultDisqualified(
    resultId: string,
  ) {
    const result =
      await this.prisma.result.findUnique({
        where: {
          id: resultId,AND:[russianResultWhere()],
        },
        select: {
          id: true,
          registration: {
            select: {
              participantId: true,
              stageId: true,
              stage: {
                select: {
                  seasonId: true,
                },
              },
            },
          },
        },
      });

    if (!result) {
      throw new NotFoundException(
        'Результат не найден',
      );
    }

    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const active=await readSignedVenueDisqualifications(this.prisma,
        result.registration.participantId,result.registration.stageId,result.registration.stage.seasonId);
      return active.length>0;
    }
    const active =
      await this.prisma.disqualification.findMany({
        where: {
          participantId:
            result.registration.participantId,
          status: 'ACTIVE',
          OR: [
            {
              scope: 'FORMAT',
            },
            {
              scope: 'SEASON',
              seasonId:
                result.registration.stage
                  .seasonId,
            },
            {
              scope: 'STAGE',
              stageId:
                result.registration.stageId,
            },
          ],
        },
      });

    return active.length > 0;
  }

  /**
   * Возвращает активные дисквалификации,
   * исключающие результат.
   */
  async getResultDisqualifications(
    resultId: string,
  ) {
    const result =
      await this.prisma.result.findUnique({
        where: {
          id: resultId,AND:[russianResultWhere()],
        },
        select: {
          id: true,
          registration: {
            select: {
              participantId: true,
              stageId: true,
              stage: {
                select: {
                  seasonId: true,
                },
              },
            },
          },
        },
      });

    if (!result) {
      throw new NotFoundException(
        'Результат не найден',
      );
    }

    if(process.env.USD_VENUE_LAN_MODE==='true')
      return readSignedVenueDisqualifications(this.prisma,
        result.registration.participantId,result.registration.stageId,result.registration.stage.seasonId);
    return this.prisma.disqualification.findMany({
      where: {
        participantId:
          result.registration.participantId,
        status: 'ACTIVE',
        OR: [
          {
            scope: 'FORMAT',
          },
          {
            scope: 'SEASON',
            seasonId:
              result.registration.stage.seasonId,
          },
          {
            scope: 'STAGE',
            stageId:
              result.registration.stageId,
          },
        ],
      },
      include: this.detailInclude(),
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  /**
   * Отзыв дисквалификации.
   *
   * После REVOKED результат снова автоматически
   * участвует в ranking и рекордах.
   */
  async revoke(
    id: string,
    body: {
      revokedByUserId: string;
      revokeReason: string;
    },
  ) {
    const revokeReason =
      body.revokeReason?.trim();

    if (!revokeReason) {
      throw new BadRequestException(
        'Причина отмены дисквалификации обязательна',
      );
    }

    const revokedBy =
      await this.prisma.user.findUnique({
        where: {
          id: body.revokedByUserId,
        },
      });

    if (!revokedBy) {
      throw new NotFoundException(
        'Пользователь не найден',
      );
    }

    if (!revokedBy.isActive) {
      throw new ConflictException(
        'Пользователь деактивирован',
      );
    }

    if (revokedBy.role !== 'ADMIN') {
      throw new ConflictException(
        'Только ADMIN может отменять дисквалификацию',
      );
    }

    const existing =
      await this.prisma.disqualification.findUnique({
        where: {
          id,AND:[{OR:[{scope:'FORMAT'},{scope:'STAGE',stage:russianStageWhere()},{scope:'SEASON',season:russianSeasonWhere()}]}],
        },
      });

    if (!existing) {
      throw new NotFoundException(
        'Дисквалификация не найдена',
      );
    }

    if (existing.status === 'REVOKED') {
      throw new ConflictException(
        'Дисквалификация уже отменена',
      );
    }

    const revoked = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.disqualification.update({
        where: {
          id,AND:[{OR:[{scope:'FORMAT'},{scope:'STAGE',stage:russianStageWhere()},{scope:'SEASON',season:russianSeasonWhere()}]}],
        },
        data: {
          status: 'REVOKED',
          revokedAt: new Date(),
          revokedByUserId:
            body.revokedByUserId,
          revokeReason,
        },
        include: this.detailInclude(),
      });

      await tx.auditLog.create({
        data: {
          userId: body.revokedByUserId,
          action: 'DISQUALIFICATION_REVOKED',
          entity: 'Disqualification',
          entityId: updated.id,
          metadata: {
            participantId: updated.participantId,
            scope: updated.scope,
            stageId: updated.stageId,
            seasonId: updated.seasonId,
            revokeReason: updated.revokeReason,
          },
        },
      });

      return updated;
    });

    /*
     * После REVOKED результат снова становится
     * допустимым. Пересчитываем ranking и records.
     */
    await this.competitionRecalculationService
      .recalculateForDisqualification(
        revoked.scope,
        revoked.stageId,
        revoked.seasonId,
      );

    return revoked;
  }

  private detailInclude() {
    return {
      participant: {
        select: {
          id: true,
          lastName: true,
          firstName: true,
          middleName: true,
          team: true,
          photoUrl: true,
        },
      },
      stage: {
        select: {
          id: true,
          stageNumber: true,
          name: true,
          city: true,
          date: true,
          seasonId: true,
        },
      },
      season: {
        select: {
          id: true,
          name: true,
          year: true,
        },
      },
      issuedByUser: {
        select: {
          id: true,
          name: true,
          role: true,
        },
      },
      revokedByUser: {
        select: {
          id: true,
          name: true,
          role: true,
        },
      },
    };
  }
}