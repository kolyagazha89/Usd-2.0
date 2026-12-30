import {lockRawMutationStages,freshRawMutationFeeProtected,refuseRawFeeMutation} from '../entry-fees/entry-fee-mutation-guard';
import {requireRussianSportScope,russianResultWhere,russianSeasonWhere,russianStageWhere} from '../common/sporting-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {Prisma} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RecordsService } from '../records/records.service';
import { redactArchivedResult } from '../participants/car-visibility';
import { withRussianEmbeddedRecords } from '../records/record-series-provenance';
import { ResultsRankingService } from '../results/results-ranking.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import type {
  CreateHistoricalResultDto,
  UpdateHistoricalResultDto,
} from './dto/historical-result.dto';

@Injectable()
export class HistoricalResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recordsService: RecordsService,
    private readonly rankingService: ResultsRankingService,
  ) {}

  private validateValue(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new ConflictException('Значение результата должно быть неотрицательным числом');
    }
  }

  private validatePlace(place?: number | null) {
    if (place !== undefined && place !== null && (!Number.isInteger(place) || place < 1 || place > 999)) {
      throw new ConflictException('Место должно быть целым числом от 1 до 999');
    }
  }

  /** Keep verified history visible without exposing details of private cars. */
  private sanitizePublicResult<T extends { registration?: { car?: any; participant?: any } | null }>(result: T): T {
    const car = result.registration?.car;
    const participant = result.registration?.participant;
    const hideCar = Boolean(car && (car.isPublic === false || car.isActive === false || participant?.isPublic === false));
    const hideParticipant = Boolean(participant && participant.isPublic === false);
    if (!hideCar && !hideParticipant) return result;
    return {
      ...result,
      registration: {
        ...result.registration,
        ...(hideCar ? {
          car: { ...car, brand: 'Автомобиль скрыт', model: '', color: null, photoUrl: null },
        } : {}),
        ...(hideParticipant ? {
          participant: {
            ...participant,
            // The official protocol still displays the athlete's full name.
            // Privacy controls hide other profile details, not the event result.
            team: null,
            city: null,
            photoUrl: null,
          },
        } : {}),
      },
    } as T;
  }

  private include() {
    return {
      registration: {
        include: {
          participant: true,
          car: true,
          stage: { include: { season: true } },
        },
      },
      registrationClass: {
        include: {
          number: true,
          class: { include: { direction: true } },
        },
      },
      createdByUser: { select: { id: true, name: true, role: true } },
      verifiedByUser: { select: { id: true, name: true, role: true } },
      records: true,
    };
  }

  private publicInclude() {
    return {
      registration: {
        select: {
          id: true,
          participantNumber: true,
          participant: {
            select: {
              id: true,
              lastName: true,
              firstName: true,
              middleName: true,
              historicalAlias: true,
              team: true,
              city: true,
              photoUrl: true,
              isPublic: true,
            },
          },
          car: {
            select: {
              id: true,
              brand: true,
              model: true,
              color: true,
              photoUrl: true,
              isPublic: true,
              isActive: true,
            },
          },
          stage: {
            select: {
              id: true,
              stageNumber: true,
              name: true,
              city: true,
              date: true,
              status: true,
              season: {
                select: {
                  id: true,
                  name: true,
                  year: true,
                },
              },
            },
          },
        },
      },
      registrationClass: {
        select: {
          id: true,
          number: true,
          class: {
            select: {
              id: true,
              code: true,
              name: true,
              unit: true,
              sortOrder: true,
              direction: {
                select: {
                  id: true,
                  name: true,
                  sortOrder: true,
                },
              },
            },
          },
        },
      },
    };
  }

  async findPublic(stageId?: string,scope?:unknown) {
    requireRussianSportScope(scope);
    if (stageId) {
      const stage = await this.prisma.stage.findUnique({
        where: { id: stageId,AND:[russianStageWhere()] },
        select: { id: true, status: true, isDeleted: true },
      });
      if (!stage || stage.isDeleted || !['PUBLISHED', 'COMPLETED'].includes(stage.status)) {
        throw new NotFoundException('Результаты этого этапа пока не опубликованы');
      }
    }

    return this.prisma.result.findMany({
      where: {
        AND:[russianResultWhere()],
        isHistorical: true,
        verificationStatus: 'VERIFIED',
        registration: {
          ...(stageId ? { stageId } : {}),
          stage: { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
        },
      },
      include: this.publicInclude(),
      orderBy: [
        { registrationClass: { class: { sortOrder: 'asc' } } },
        { place: 'asc' },
        { createdAt: 'asc' },
      ],
    }).then((results) => results.map((result) => this.sanitizePublicResult(result)));
  }

  async findPublicOne(id: string,scope?:unknown) {
    requireRussianSportScope(scope);
    const result = await this.prisma.result.findFirst({
      where: {
        id,
        AND:[russianResultWhere()],
        isHistorical: true,
        verificationStatus: 'VERIFIED',
        registration: {
          stage: { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
        },
      },
      include: this.publicInclude(),
    });

    if (!result) {
      throw new NotFoundException('Исторический результат не найден');
    }

    return this.sanitizePublicResult(result);
  }

  async findPending(query: {season?:string;page?:string;limit?:string;scope?:unknown} = {}) {
    return this.findAllAdmin({...query,status:'PENDING'});
  }

  private listSelect() {
    return {
      id:true,value:true,unit:true,place:true,notes:true,verificationStatus:true,isHistorical:true,
      registration:{select:{id:true,stageId:true,participantNumber:true,participant:{select:{id:true,lastName:true,firstName:true,middleName:true}},stage:{select:{id:true,name:true,city:true,stageNumber:true,date:true,season:{select:{id:true,year:true,name:true}}}}}},
      registrationClass:{select:{id:true,classId:true,class:{select:{id:true,name:true,code:true,unit:true}}}},
    } satisfies Prisma.ResultSelect;
  }
  async findAllAdmin(query: {season?:string;page?:string;limit?:string;status?:string;scope?:unknown} = {}) {
    requireRussianSportScope(query.scope);
    if(query.season!==undefined&&!/^\d{4}$/.test(query.season))throw new BadRequestException('Укажите год сезона из четырёх цифр');
    const page=Number(query.page??1),limit=Number(query.limit??50);
    if(!Number.isInteger(page)||page<1||page>1000000||!Number.isInteger(limit)||limit<1||limit>100)throw new BadRequestException('Размер страницы должен быть от 1 до 100, номер страницы — положительное целое число');
    if(query.status!==undefined&&!['PENDING','VERIFIED'].includes(query.status))throw new BadRequestException('Некорректный статус проверки');
    const scope:Prisma.ResultWhereInput={AND:[russianResultWhere()],isHistorical:true,...(query.season?{registration:{stage:{season:{year:Number(query.season)}}}}:{})};
    const where:Prisma.ResultWhereInput={...scope,...(query.status?{verificationStatus:query.status as 'PENDING'|'VERIFIED'}:{})};
    const [items,total,pending,seasons]=await Promise.all([
      this.prisma.result.findMany({where,select:this.listSelect(),take:limit,skip:(page-1)*limit,orderBy:[{createdAt:'desc'},{id:'asc'}]}),
      this.prisma.result.count({where}),
      this.prisma.result.count({where:{...scope,verificationStatus:'PENDING'}}),
      this.prisma.season.findMany({where:{...russianSeasonWhere(),stages:{some:{registrations:{some:{results:{some:{isHistorical:true}}}}}}},select:{year:true},orderBy:{year:'desc'}}),
    ]);
    return {items,total,pending,page,limit,seasons:seasons.map(s=>String(s.year))};
  }

  async findOneAdmin(id: string,scope?:unknown) {
    requireRussianSportScope(scope);
    const result = await this.prisma.result.findFirst({
      where: { id, AND:[russianResultWhere()],isHistorical: true },
      include: this.include(),
    });

    if (!result) throw new NotFoundException('Исторический результат не найден');
    return redactArchivedResult(withRussianEmbeddedRecords(result));
  }

  private async getOrCreateCar(tx: any, data: CreateHistoricalResultDto) {
    if (data.carId) {
      const car = await tx.car.findUnique({
        where: { id: data.carId },
        select: { id: true, participantId: true },
      });
      if (!car) throw new NotFoundException('Автомобиль не найден');
      if (car.participantId !== data.participantId) {
        throw new ConflictException('Автомобиль не принадлежит выбранному участнику');
      }
      return car.id;
    }

    if (!data.carBrand?.trim() || !data.carModel?.trim() || !data.registrationNumber?.trim()) {
      throw new ConflictException(
        'Для создания архивного автомобиля укажите марку, модель и регистрационный номер',
      );
    }

    const car = await tx.car.create({
      data: {
        participantId: data.participantId,
        brand: data.carBrand.trim(),
        model: data.carModel.trim(),
        registrationNumber: data.registrationNumber.trim(),
        registrationCountry: data.registrationCountry ?? 'RU',
        isActive: false,
        isPublic: true,
      },
      select: { id: true },
    });

    return car.id;
  }

  private async getConfigurationVersion(tx: any, carId: string) {
    const existing = await tx.carConfigurationVersion.findFirst({
      where: { configuration: { carId } },
      orderBy: [{ createdAt: 'asc' }, { version: 'asc' }],
      select: { id: true },
    });

    if (existing) return existing.id;

    const configuration = await tx.carConfiguration.create({
      data: {
        carId,
        name: 'Архивная конфигурация',
        currentVersion: 1,
        isActive: false,
      },
      select: { id: true },
    });

    const version = await tx.carConfigurationVersion.create({
      data: {
        configurationId: configuration.id,
        version: 1,
        additionalDescription: 'Создано для исторического результата',
      },
      select: { id: true },
    });

    return version.id;
  }

  async create(data: CreateHistoricalResultDto, request: AuthenticatedRequest,scope?:unknown) {
    requireRussianSportScope(scope);
    if (request.user.role !== 'ADMIN') {
      throw new ForbiddenException('Исторические результаты может вносить только администратор');
    }

    this.validateValue(data.value);
    this.validatePlace(data.place);

    const result = await this.prisma.$transaction(async (tx) => {
      await lockRawMutationStages(tx,[data.stageId]);
      const stage = await tx.stage.findUnique({
        where: { id: data.stageId,AND:[russianStageWhere()] },
        include: { season: true },
      });
      if (!stage || stage.isDeleted) throw new NotFoundException('Этап не найден');
      if (!['PUBLISHED', 'COMPLETED'].includes(stage.status)) {
        throw new ConflictException('Исторический результат можно привязать только к опубликованному или завершённому этапу');
      }

      const participant = await tx.participant.findUnique({
        where: { id: data.participantId },
        select: { id: true },
      });
      if (!participant) throw new NotFoundException('Участник не найден');

      const cls = await tx.class.findUnique({
        where: { id: data.classId },
        include: { direction: true },
      });
      if (!cls || !cls.isActive) throw new NotFoundException('Класс не найден или отключён');

      const stageClass = await tx.stageClass.findUnique({
        where: { stageId_classId: { stageId: data.stageId, classId: data.classId } },
        select: { id: true, isActive: true },
      });
      if (!stageClass || !stageClass.isActive) {
        throw new ConflictException('Класс не подключён к выбранному этапу');
      }

      const protectedStage=await freshRawMutationFeeProtected(this.prisma,tx,data.stageId);
      if(protectedStage&&!data.carId)refuseRawFeeMutation();
      const carId = await this.getOrCreateCar(tx, data);
      const configurationVersionId = protectedStage?null:await this.getConfigurationVersion(tx, carId);

      let registration = await tx.registration.findUnique({
        where: { stageId_carId: { stageId: data.stageId, carId } },
        select: { id: true, participantId: true, participantNumber: true, status: true, configurationVersionId: true, configurationSnapshot: true },
      });

      if (registration && registration.participantId !== data.participantId) {
        throw new ConflictException('Регистрация автомобиля на этом этапе принадлежит другому участнику');
      }

      if (registration && registration.participantNumber !== data.participantNumber) {
        throw new ConflictException('Номер участника не совпадает с существующей регистрацией этого автомобиля на этапе');
      }

      if (!registration) {
        if(protectedStage||!configurationVersionId)refuseRawFeeMutation();
        const snapshot = await tx.carConfigurationVersion.findUnique({
          where: { id: configurationVersionId },
          include: {
            configuration: true,
            headUnits: true,
            audioComponents: true,
            amplifiers: true,
            batteries: true,
            generators: true,
          },
        });

        registration = await tx.registration.create({
          data: {
            stageId: data.stageId,
            participantId: data.participantId,
            carId,
            configurationVersionId,
            configurationSnapshot: snapshot ?? {},
            participantNumber: data.participantNumber,
            source: 'IMPORT',
            status: 'ACTIVE',
          },
          select: { id: true, participantId: true, participantNumber: true, status: true, configurationVersionId: true, configurationSnapshot: true },
        });

        if (!registration) {
          throw new ConflictException('Не удалось создать архивную регистрацию');
        }

        await tx.registrationNumber.create({
          data: {
            stageId: data.stageId,
            registrationId: registration.id,
            number: data.participantNumber,
            isPrimary: true,
          },
        });

        await tx.inspection.create({
          data: {
            registrationId: registration.id,
            status: 'PASSED',
            checkedByUserId: request.user.sub,
            checkedByName: 'Архивная историческая запись',
            notes: 'Архивная инспекция для исторического результата',
          },
        });
      }

      if (registration.status !== 'ACTIVE') {
        throw new ConflictException('Регистрация автомобиля отменена и не может использоваться для исторического результата');
      }

      const isBassRace = cls.name.trim().toLowerCase().startsWith('bassrace');
      const classNumber = data.participantNumber;

      if (!isBassRace && classNumber !== registration.participantNumber) {
        throw new ConflictException(
          'Обычный класс не может использовать дополнительный номер регистрации',
        );
      }

      const registrationNumber = await tx.registrationNumber.findUnique({
        where: {
          stageId_number: {
            stageId: data.stageId,
            number: classNumber,
          },
        },
      });

      let numberRecord = registrationNumber;
      if (numberRecord && numberRecord.registrationId !== registration.id) {
        throw new ConflictException(
          'Номер участника ' + classNumber + ' уже зарезервирован другой регистрацией на этом этапе',
        );
      }

      if (!numberRecord) {
        if(protectedStage)refuseRawFeeMutation();
        numberRecord = await tx.registrationNumber.create({
          data: {
            stageId: data.stageId,
            registrationId: registration.id,
            number: classNumber,
            isPrimary: classNumber === registration.participantNumber,
          },
        });
      }

      const protectedClass=protectedStage?await tx.registrationClass.findUnique({where:{registrationId_classId:{registrationId:registration.id,classId:data.classId}},select:{id:true,numberId:true}}):null;
      if(protectedStage&&(!protectedClass||protectedClass.numberId!==numberRecord.id))refuseRawFeeMutation();
      if(protectedClass){
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${registration.id}))`;
        const exact=await tx.$queryRaw<{id:string}[]>`SELECT rc.id FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" JOIN "RegistrationNumber" n ON n.id=rc."numberId" WHERE rc.id=${protectedClass.id} AND rc."classId"=${data.classId} AND rc."numberId"=${numberRecord.id} AND r.id=${registration.id} AND r."stageId"=${data.stageId} AND r.status='ACTIVE' AND n."registrationId"=r.id AND n."stageId"=r."stageId" FOR SHARE OF rc,r,n`;
        if(exact.length!==1)refuseRawFeeMutation();
      }
      const registrationClass = protectedClass??await tx.registrationClass.upsert({
        where: {
          registrationId_classId: {
            registrationId: registration.id,
            classId: data.classId,
          },
        },
        update: { numberId: numberRecord.id },
        create: {
          registrationId: registration.id,
          classId: data.classId,
          numberId: numberRecord.id,
        },
        select: { id: true },
      });

      const existing = await tx.result.findUnique({
        where: { registrationClassId: registrationClass.id },
        select: { id: true, isHistorical: true },
      });
      if (existing) {
        throw new ConflictException('Для этого класса и этой регистрации результат уже существует');
      }

      const created = await tx.result.create({
        data: {
          registrationId: registration.id,
          registrationClassId: registrationClass.id,
          value: data.value,
          unit: cls.unit,
          place: data.place ?? null,
          notes: data.notes?.trim() || null,
          createdByUserId: request.user.sub,
          isHistorical: true,
          verificationStatus: 'PENDING',
        },
        include: this.include(),
      });

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'HISTORICAL_RESULT_CREATED',
          entity: 'Result',
          entityId: created.id,
          ipAddress: request.ip,
          metadata: {
            stageId: data.stageId,
            participantId: data.participantId,
            carId,
            classId: data.classId,
            value: data.value,
            competitionDate: stage.date.toISOString(),
            verificationStatus: 'PENDING',
          },
        },
      });

      return created;
    }, { isolationLevel: 'Serializable' });

    return result;
  }

  async verifyAll(request: AuthenticatedRequest, season?: string,scope?:unknown) {
    requireRussianSportScope(scope);
    if (request.user.role !== 'ADMIN') {
      throw new ForbiddenException('Подтверждать исторические результаты может только администратор');
    }

    if (season !== undefined && !/^\d{4}$/.test(season)) {
      throw new BadRequestException('Укажите год сезона из четырёх цифр');
    }
    // Confirm pending historical rows in one short transaction. The previous
    // implementation recalculated records/rankings for every row, repeatedly
    // touching the same classes and often exceeding the proxy request timeout.
    const pending = await this.prisma.result.findMany({
      where: { AND:[russianResultWhere()],isHistorical: true, verificationStatus: 'PENDING', ...(season ? { registration: { stage: { season: { year: Number(season) } } } } : {}) },
      select: {
        id: true,
        createdByUserId: true,
        registration: { select: { stageId: true } },
        registrationClass: { select: { classId: true } },
      },
      take:100,
      orderBy: [{registrationClass:{classId:'asc'}},{registration:{stageId:'asc'}},{createdAt:'asc'},{id:'asc'}],
    });

    if (pending.length === 0) {
      return { success: true, processed: 0, total: 0, remaining: 0 };
    }

    const now = new Date();
    const ids = pending.map((item) => item.id);
    await this.prisma.$transaction(async (tx) => {
      for(const classId of [...new Set(pending.map(row=>row.registrationClass.classId))].sort())await this.recordsService.lockRecordPair(tx,'RU',classId);
      await tx.result.updateMany({
        where: {
          id: { in: ids },
          AND:[russianResultWhere()],
          isHistorical: true,
          verificationStatus: 'PENDING',
        },
        data: {
          verificationStatus: 'VERIFIED',
          verifiedByUserId: request.user.sub,
          verifiedAt: now,
        },
      });

      await tx.auditLog.createMany({
        data: pending.map((item) => ({
          userId: request.user.sub,
          action: 'HISTORICAL_RESULT_VERIFIED',
          entity: 'Result',
          entityId: item.id,
          ipAddress: request.ip,
          metadata: {
            createdByUserId: item.createdByUserId,
            verifiedByUserId: request.user.sub,
            bulk: true,
          },
        })),
      });
    });

    // Recalculate once per distinct class/stage pair, rather than once per
    // result. This keeps the request bounded even for large imported finals.
    const classIds = [...new Set(pending.map((item) => item.registrationClass.classId))];
    const rankingKeys = new Map<string, { stageId: string; classId: string }>();
    for (const item of pending) {
      const key = `${item.registration.stageId}:${item.registrationClass.classId}`;
      rankingKeys.set(key, {
        stageId: item.registration.stageId,
        classId: item.registrationClass.classId,
      });
    }

    let recordErrors = 0;
    for (const classId of classIds) {
      try {
        await this.recordsService.recalculateCurrentRecord('RU',classId);
      } catch (error) {
        // Keep verification durable even if a concurrent record update races.
        // A later recalculation can safely rebuild the current record.
        recordErrors++;
      }
    }

    for (const item of rankingKeys.values()) {
      try {
        await this.rankingService.recalculateByStageClass(item.stageId, item.classId);
      } catch {
        // Do not roll back verified historical results because of a ranking
        // recalculation issue; it can be recalculated independently.
      }
    }

    return {
      success: true,
      processed: pending.length,
      total: pending.length,
      remaining: await this.prisma.result.count({where:{AND:[russianResultWhere()],isHistorical:true,verificationStatus:'PENDING',...(season?{registration:{stage:{season:{year:Number(season)}}}}:{})}}),
      recordRecalculationWarnings: recordErrors,
    };
  }

  async verify(id: string, request: AuthenticatedRequest,scope?:unknown) {
    requireRussianSportScope(scope);
    if (request.user.role !== 'ADMIN') {
      throw new ForbiddenException('Подтверждать исторические результаты может только администратор');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.result.findUnique({
        where: { id,AND:[russianResultWhere()] },
        select: {
          id: true,
          isHistorical: true,
          verificationStatus: true,
          createdByUserId: true,
          registrationClass:{select:{classId:true}},
        },
      });

      if (!existing || !existing.isHistorical) {
        throw new NotFoundException('Исторический результат не найден');
      }
      if (existing.verificationStatus !== 'PENDING') {
        throw new ConflictException('Исторический результат не ожидает подтверждения');
      }
      await this.recordsService.lockRecordPair(tx,'RU',existing.registrationClass.classId);
      const updated = await tx.result.update({
        where: { id,AND:[russianResultWhere()] },
        data: {
          verificationStatus: 'VERIFIED',
          verifiedByUserId: request.user.sub,
          verifiedAt: new Date(),
        },
        include: this.include(),
      });

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'HISTORICAL_RESULT_VERIFIED',
          entity: 'Result',
          entityId: id,
          ipAddress: request.ip,
          metadata: {
            createdByUserId: existing.createdByUserId,
            verifiedByUserId: request.user.sub,
          },
        },
      });

      return updated;
    }, { isolationLevel: 'Serializable' });

    await this.recordsService.createFromResultIfEligible(result.id);
    await this.rankingService.recalculateByStageClass(
      result.registration.stageId,
      result.registrationClass.classId,
    );
    return this.findOneAdmin(result.id);
  }

  async update(id: string, data: UpdateHistoricalResultDto, request: AuthenticatedRequest,scope?:unknown) {
    requireRussianSportScope(scope);
    if (request.user.role !== 'ADMIN') {
      throw new ForbiddenException('Исправлять исторические результаты может только администратор');
    }

    this.validateValue(data.value ?? 0);
    this.validatePlace(data.place);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.result.findUnique({
        where: { id,AND:[russianResultWhere()] },
        include: {
          registration: { include: { stage: true } },
          registrationClass:{select:{classId:true}},
        },
      });

      if (!existing || !existing.isHistorical) {
        throw new NotFoundException('Исторический результат не найден');
      }

      if (existing.verificationStatus !== 'VERIFIED') {
        throw new ConflictException('Редактировать можно только подтверждённый исторический результат');
      }

      await this.recordsService.lockRecordPair(tx,'RU',existing.registrationClass.classId);
      const before = {
        value: existing.value.toString(),
        place: existing.place,
        notes: existing.notes,
      };

      const updated = await tx.result.update({
        where: { id,AND:[russianResultWhere()] },
        data: {
          value: data.value ?? existing.value,
          place: data.place !== undefined ? data.place : existing.place,
          notes: data.notes !== undefined ? data.notes?.trim() || null : existing.notes,
          verificationStatus: 'PENDING',
          verifiedByUserId: null,
          verifiedAt: null,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'HISTORICAL_RESULT_CORRECTED',
          entity: 'Result',
          entityId: id,
          ipAddress: request.ip,
          metadata: {
            before,
            after: {
              value: updated.value.toString(),
              place: updated.place,
              notes: updated.notes,
            },
            verificationStatus: 'PENDING',
          },
        },
      });
    }, { isolationLevel: 'Serializable' });

    await this.recordsService.syncAfterResultUpdate(id);
    const refreshed = await this.prisma.result.findUniqueOrThrow({
      where: { id,AND:[russianResultWhere()] },
      select: { registration: { select: { stageId: true } }, registrationClass: { select: { classId: true } } },
    });
    await this.rankingService.recalculateByStageClass(
      refreshed.registration.stageId,
      refreshed.registrationClass.classId,
    );
    return this.findOneAdmin(id);
  }
}
