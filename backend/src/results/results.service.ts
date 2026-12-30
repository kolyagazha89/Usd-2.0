import {inspectionTransactionConflict,lockPassedResultInspection,lockInspectionClassTarget,lockClassInspectionRow,freshInspectionEvidence,assertSameInspectionEvidence,setInspectionLockTimeout} from '../common/inspection-concurrency';
import { isBassRaceClass } from '../common/bassrace-class';
import { publishSportLinks } from '../participants/public-sport-links';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import { createPublicSeasonBoard } from './public-season-board';
import { publicationVersion } from '../participants/publication-consent';
import { requireRussianSportScope, russianSeasonWhere, russianStageWhere, russianRegistrationWhere, russianRegistrationClassWhere, russianResultWhere } from '../common/sporting-scope';
import { PrismaService } from '../prisma/prisma.service';
import { redactArchivedResult } from '../participants/car-visibility';
import { recordWriterSeriesOfResult } from '../records/record-writer-scope';
import { filterEmbeddedRussianRecords, withRussianEmbeddedRecords } from '../records/record-series-provenance';
import { RecordsService } from '../records/records.service';
import { ResultsRankingService } from './results-ranking.service';
import {readSignedVenueDisqualifications, readSignedVenueBanSnapshot} from '../stages/venue-disqualification-snapshot';
import { EmailNotificationsService } from '../mail/email-notifications.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import type { CreateResultDto, UpdateResultDto } from './dto/result.dto';

@Injectable()
export class ResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recordsService: RecordsService,
    private readonly rankingService: ResultsRankingService,
    @Optional() private readonly emailNotifications?: EmailNotificationsService,
  ) {}

  /** Keep confirmed results public while redacting private participant and car details. */
  private sanitizePublicResult<T extends { registration?: { car?: any; participant?: any } | null }>(
    result: T,
  ): T;
  private sanitizePublicResult<T extends { registration?: { car?: any; participant?: any } | null }>(
    result: T | null,
  ): T | null;
  private sanitizePublicResult<T extends { registration?: { car?: any; participant?: any } | null }>(
    result: T | null,
  ): T | null {
    if (!result) return result;
    const records=filterEmbeddedRussianRecords(result as Parameters<typeof filterEmbeddedRussianRecords>[0]);
    if(records!==undefined)result={...result,records} as T;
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

  private readonly publicInclude = {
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
            seasonId:true,
            name: true,
            city: true,
            date: true,
            status: true,
            season: {
              select: {
                id: true,
                name: true,
                year: true,
                seriesCode:true,
              },
            },
          },
        },
      },
    },
    registrationClass: {
      select: {
        id: true,
        registrationId:true,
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
    records: {where:{OR:[{seriesCode:'RU'},{seriesCode:null}]}},
  };

  private readonly adminInclude = {
    registration: {
      include: {
        stage: {
          include: {
            season: true,
          },
        },
        participant: {
          select: {
            id: true,
            lastName: true,
            firstName: true,
            middleName: true,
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
            registrationCountry: true,
            registrationNumber: true,
            color: true,
            photoUrl: true,
            isPublic: true,
            isActive: true,
          },
        },
      },
    },
    registrationClass: {
      include: {
        number: true,
        class: {
          include: {
            direction: true,
          },
        },
      },
    },
    createdByUser: {
      select: {
        id: true,
        name: true,
        role: true,
      },
    },
    records: true,
    verifiedByUser: { select: { id: true, name: true, role: true } },
  };

  private validateValue(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new ConflictException(
        'Значение результата должно быть неотрицательным числом',
      );
    }
  }

  private validatePlace(place?: number | null) {
    if (
      place !== undefined &&
      place !== null &&
      (!Number.isInteger(place) || place < 1 || place > 999)
    ) {
      throw new ConflictException(
        'Место должно быть целым числом от 1 до 999',
      );
    }
  }

  private async assertResultAllowed(
    tx: any,
    participantId: string,
    stageId: string,
  ) {
    const stage = await tx.stage.findUnique({
      where: { id: stageId, AND:[russianStageWhere()] },
      select: { id: true, seasonId: true },
    });

    if (!stage) {
      throw new NotFoundException('Этап не найден');
    }

    const active = process.env.USD_VENUE_LAN_MODE==='true'
      ? await readSignedVenueDisqualifications(tx,participantId,stage.id,stage.seasonId)
      : await tx.disqualification.findMany({
      where: {
        participantId,
        status: 'ACTIVE',
        OR: [
          { scope: 'FORMAT' },
          { scope: 'SEASON', seasonId: stage.seasonId },
          { scope: 'STAGE', stageId: stage.id },
        ],
      },
      select: { id: true, scope: true },
    });

    if (active.length === 0) return;

    const scopeMessage: Record<string, string> = {
      FORMAT: 'Участник дисквалифицирован по формату',
      SEASON: 'Участник дисквалифицирован на сезон',
      STAGE: 'Участник дисквалифицирован на этот этап',
    };

    const item = active[0];
    throw new ConflictException({
      message: scopeMessage[item.scope] ?? 'Участник дисквалифицирован',
      code: 'RESULT_DISQUALIFIED',
      disqualificationId: item.id,
    });
  }

  private async getRegistrationContext(tx: any, registrationId: string) {
    const registration = await tx.registration.findUnique({
      where: { id: registrationId, AND:[russianRegistrationWhere()] },
      include: {
        inspection: true,
        stageInspection: true,
        stage: {
          select: {
            id: true,
            status: true,
            isDeleted: true,
            seasonId: true,
          },
        },
      },
    });

    if (!registration) {
      throw new NotFoundException('Регистрация не найдена');
    }

    if (registration.status !== 'ACTIVE') {
      throw new ConflictException(
        'Нельзя внести результат для неактивной регистрации',
      );
    }

    // At offline competition venues judges may record measurements even if the
    // participant has not yet documented the equipment. The original entry-day
    // configuration snapshot is retained and outstanding documentation will
    // block registration at a DIFFERENT, later stage (not today's judging).

    if (
      registration.stage.isDeleted ||
      !['PUBLISHED', 'COMPLETED'].includes(registration.stage.status)
    ) {
      throw new ConflictException(
        'Результат нельзя внести для этого статуса этапа',
      );
    }

    const inspection = registration.stageInspection ?? registration.inspection;
    if (!inspection) {
      throw new ConflictException(
        'Участник не прошёл инспекцию: результат недоступен',
      );
    }

    if (inspection.status !== 'PASSED') {
      throw new ConflictException(
        'Участник не допущен после инспекции: результат недоступен',
      );
    }

    await this.assertResultAllowed(
      tx,
      registration.participantId,
      registration.stageId,
    );

    return registration;
  }

  private assertClassInspectionAllowed(registrationClass: { class: Parameters<typeof isBassRaceClass>[0]; inspection?: { status: string } | null }) {
    // An absent class check remains compatible with the general inspection;
    // a recorded negative BassRace class check must never be overridden by
    // the general admission, exactly as in the official text-import path.
    if (isBassRaceClass(registrationClass.class) && registrationClass.inspection && registrationClass.inspection.status !== 'PASSED') {
      throw new ConflictException('Инспекция класса BassRace не пройдена');
    }
  }

  private async getRegistrationClassContext(
    tx: any,
    registrationId: string,
    registrationClassId: string,
  ) {
    const registrationClass = await tx.registrationClass.findUnique({
      where: { id: registrationClassId, AND:[russianRegistrationClassWhere()] },
      include: {
        class: {
          include: {
            direction: true,
          },
        },
        inspection: { select: { id:true,status: true } },
        number:{select:{id:true,registrationId:true,stageId:true}},
      },
    });

    if (!registrationClass) {
      throw new NotFoundException('Класс регистрации не найден');
    }

    if (registrationClass.registrationId !== registrationId) {
      throw new ConflictException(
        'Указанный класс не принадлежит данной регистрации',
      );
    }

    this.assertClassInspectionAllowed(registrationClass);

    if (!registrationClass.class.isActive) {
      throw new ConflictException(
        'Нельзя внести результат для отключённого класса',
      );
    }

    const {stageId}=await tx.registration.findUniqueOrThrow({
      where:{id:registrationId,AND:[russianRegistrationWhere()]},select:{stageId:true},
    });
    if(registrationClass.number?.id!==registrationClass.numberId||
      registrationClass.number?.registrationId!==registrationId||registrationClass.number?.stageId!==stageId)
      throw new ConflictException('Стартовый номер не принадлежит данной регистрации и этапу');
    const stageClass = await tx.stageClass.findUnique({
      where: {stageId_classId:{stageId,classId:registrationClass.classId},AND:[{stage:russianStageWhere()}]},
      select: { id: true, isActive: true },
    });

    if (!stageClass || !stageClass.isActive) {
      throw new ConflictException(
        'Класс не допущен к данному этапу',
      );
    }

    return registrationClass;
  }

  private async assertPublicStage(stageId: string) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId, AND:[russianStageWhere()] },
      select: { id: true, status: true, isDeleted: true, resultsPublishedAt: true },
    });

    if (!stage || stage.isDeleted) {
      throw new NotFoundException('Этап не найден');
    }

    if (!['PUBLISHED', 'COMPLETED'].includes(stage.status) || !stage.resultsPublishedAt) {
      throw new NotFoundException('Результаты этого этапа пока не опубликованы');
    }

    return stage;
  }

  /** Informational season bests, never the official points or record calculation. */
  async publicSeasonBoard(year?: string, group?: string, offset=0, scope?: unknown) {
    requireRussianSportScope(scope);
    const published = { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] as ('PUBLISHED'|'COMPLETED')[] }, resultsPublishedAt: { not: null } };
    const seasons = await this.prisma.season.findMany({where:{...russianSeasonWhere(),stages:{some:published}},select:{id:true,year:true},orderBy:{year:'desc'}});
    const selected = year === undefined || year === '' ? seasons[0] : seasons.find(s=>String(s.year)===year);
    const empty = {year:selected?.year??null,years:seasons.map(s=>s.year),complete:true,stages:0,statistics:{participants:0,cities:0,teams:0,measurements:0},cityCounts:[],groups:[]};
    if(!selected)return empty;
    const stageWhere={...published,...russianStageWhere(),seasonId:selected.id};
    const [settings,stages] = await Promise.all([
      this.prisma.siteSettings.findUnique({where:{id:'default'},select:{legal:true}}),
      this.prisma.stage.count({where:stageWhere}),
    ]);
    const version=publicationVersion(settings?.legal);
    if(!version)return {...empty,stages};
    const select={
      id:true,value:true,unit:true,registration:{select:{participant:{select:{id:true,firstName:true,lastName:true,middleName:true,city:true,team:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,publicationRestrictions:true}},stage:{select:{id:true,name:true,date:true}}}},
      registrationClass:{select:{class:{select:{id:true,name:true,code:true,direction:{select:{name:true}}}}}},
    } as const;
    const board=createPublicSeasonBoard(version);
    let cursor: string|undefined;
    do {
      const page = await this.prisma.result.findMany({
        where:{registrationClass:russianRegistrationClassWhere(),verificationStatus:{in:['NOT_REQUIRED','VERIFIED']},registration:{status:'ACTIVE',stage:stageWhere,participant:{isPublic:true,mergeAsSource:{is:null}}}},
        orderBy:{id:'asc'},take:1000,select,
        ...(cursor?{cursor:{id:cursor},skip:1}:{}),
      });
      board.add(page);
      cursor=page.length===1000?page.at(-1)?.id:undefined;
    } while(cursor);
    return {...empty,stages,...board.finish(group,offset)};
  }

  async findOne(id: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const result = await this.prisma.result.findFirst({
      where: {
        id,
        registrationClass:russianRegistrationClassWhere(),
        registration: {
          stage: { ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
        },
      },
      include: this.publicInclude,
    }).then(async (row) => {
      await publishSportLinks(this.prisma, [row?.registration]);
      return this.sanitizePublicResult(row);
    });

    if (!result) {
      throw new NotFoundException('Результат не найден');
    }

    const stageId = result.registration?.stage?.id;
    if (!stageId) throw new NotFoundException('Результат не найден');
    await this.assertPublicStage(stageId);

    return result;
  }

  async findOneAdmin(id: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const result = await this.prisma.result.findUnique({
      where: { id, AND:[russianResultWhere()] },
      include: this.adminInclude,
    });

    if (!result) {
      throw new NotFoundException('Результат не найден');
    }

    return redactArchivedResult(withRussianEmbeddedRecords(result));
  }

  async findByRegistration(registrationId: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const registration = await this.prisma.registration.findUnique({
      where: { id: registrationId, AND:[russianRegistrationWhere()] },
      select: { id: true, stageId: true },
    });

    if (!registration) {
      throw new NotFoundException('Регистрация не найдена');
    }

    await this.assertPublicStage(registration.stageId);

    return this.prisma.result.findMany({
      where: {
        registrationId,
        registrationClass:russianRegistrationClassWhere(),
        registration: {
          stage: { ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
        },
      },
      include: this.publicInclude,
      orderBy: [{ place: 'asc' }, { createdAt: 'asc' }],
    }).then(async (rows) => {
      await publishSportLinks(this.prisma, rows.map(row => row.registration));
      return rows.map(row => this.sanitizePublicResult(row));
    });
  }

  async findByRegistrationClass(registrationClassId: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const registrationClass = await this.prisma.registrationClass.findUnique({
      where: { id: registrationClassId, AND:[russianRegistrationClassWhere()] },
      select: {
        id: true,
        registration: { select: { stageId: true } },
      },
    });

    if (!registrationClass) {
      throw new NotFoundException('Класс регистрации не найден');
    }

    await this.assertPublicStage(registrationClass.registration.stageId);

    return this.prisma.result.findMany({
      where: {
        registrationClassId,
        registrationClass:russianRegistrationClassWhere(),
        registration: {
          stage: { ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
        },
      },
      include: this.publicInclude,
      orderBy: [{ place: 'asc' }, { createdAt: 'asc' }],
    }).then(async (rows) => {
      await publishSportLinks(this.prisma, rows.map(row => row.registration));
      return rows.map(row => this.sanitizePublicResult(row));
    });
  }

  /**
   * A published stage makes its imported results visible in the public archive.
   * Historical verification gates record eligibility, not display of the source result;
   * RecordsService continues to require VERIFIED historical results for records.
   */
  async findByStage(stageId: string, scope?: unknown) {
    requireRussianSportScope(scope);
    await this.assertPublicStage(stageId);

    return this.prisma.result.findMany({
      where: {
        registrationClass:russianRegistrationClassWhere(),
        registration: {
          stageId,
          stage: { ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
        },
      },
      include: this.publicInclude,
      orderBy: [
        { registrationClass: { class: { direction: { sortOrder: 'asc' } } } },
        { registrationClass: { class: { sortOrder: 'asc' } } },
        { place: 'asc' },
        { createdAt: 'asc' },
      ],
    }).then(async (rows) => {
      await publishSportLinks(this.prisma, rows.map(row => row.registration));
      return rows.map(row => this.sanitizePublicResult(row));
    });
  }

  /** Local LAN scoreboard: independent of central public-results publication. */
  async findVenueLive(scope?: unknown) {
    requireRussianSportScope(scope);
    const stageId = process.env.VENUE_STAGE_ID ?? '';
    if (process.env.USD_VENUE_LAN_MODE !== 'true'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stageId)) {
      throw new NotFoundException('Локальное табло недоступно');
    }
    const stage = await this.prisma.stage.findFirst({
      where: { id: stageId, ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
      select: { id: true, name: true, city: true, date: true, seasonId: true },
    });
    if (!stage) throw new NotFoundException('Этап для локального табло не найден');
    const banned = await readSignedVenueBanSnapshot(this.prisma, stage.id, stage.seasonId);
    const excluded = [...new Set(banned.map(record => record.participantId))];
    const scores = await this.prisma.result.findMany({
      where: { registrationClass:russianRegistrationClassWhere(), registration: { stageId, ...russianRegistrationWhere(), status: 'ACTIVE', participantId: { notIn: excluded } } },
      select: {
        id: true, value: true, unit: true, place: true,
        registration: {
          select: {
            participantNumber: true,
            participant: { select: { firstName: true, lastName: true, middleName: true, isPublic: true } },
            car: { select: { brand: true, model: true, isPublic: true, isActive: true } },
          },
        },
        registrationClass: {
          select: {
            number: { select: { number: true } },
            class: {
              select: {
                id: true, name: true, code: true, unit: true, sortOrder: true,
                direction: { select: { name: true, sortOrder: true } },
              },
            },
          },
        },
      },
      orderBy: [
        { registrationClass: { class: { direction: { sortOrder: 'asc' } } } },
        { registrationClass: { class: { sortOrder: 'asc' } } },
        { place: 'asc' },
        { createdAt: 'asc' },
      ],
    });
    return {
      stage: { id: stage.id, name: stage.name, city: stage.city, date: stage.date }, updatedAt: new Date().toISOString(),
      rows: scores.filter(score => !isBassRaceClass(score.registrationClass.class)).map((score) => {
        const participant = score.registration.participant, car = score.registration.car;
        const {id, name, unit, sortOrder, direction} = score.registrationClass.class;
        return {
          id: score.id, value: score.value.toString(), unit: score.unit, place: score.place,
          number: score.registrationClass.number?.number ?? score.registration.participantNumber,
          participant: [participant?.lastName,participant?.firstName,participant?.middleName].filter(Boolean).join(' ') || 'Участник USD',
          car: !car || car.isPublic === false || car.isActive === false ? 'Автомобиль скрыт'
            : [car.brand, car.model].filter(Boolean).join(' ') || 'Автомобиль USD',
          class: {id, name, unit, sortOrder, direction},
        };
      }),
    };
  }

  async findByStageAdmin(stageId: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId, AND:[russianStageWhere()] },
      select: { id: true },
    });

    if (!stage) {
      throw new NotFoundException('Этап не найден');
    }

    return this.prisma.result.findMany({
      where: { registrationClass:russianRegistrationClassWhere(), registration: { stageId, ...russianRegistrationWhere() } },
      include: this.adminInclude,
      orderBy: [
        { registrationClass: { class: { direction: { sortOrder: 'asc' } } } },
        { registrationClass: { class: { sortOrder: 'asc' } } },
        { place: 'asc' },
        { createdAt: 'asc' },
      ],
    }).then(results => results.map(result=>redactArchivedResult(withRussianEmbeddedRecords(result))));
  }

  async create(
    data: CreateResultDto,
    request: AuthenticatedRequest,
    scope?:unknown,
  ) {
    requireRussianSportScope(scope,data.scope);
    if (request.user.role !== 'ADMIN' && !request.user.customRoleId) {
      throw new ForbiddenException('Недостаточно прав для внесения результата');
    }

    if (data.confirmed !== true) {
      throw new ConflictException(
        'Перед сохранением результата необходимо подтвердить проверку данных',
      );
    }

    this.validateValue(data.value);
    this.validatePlace(data.place);

    const result = await this.prisma.$transaction(
      async (tx) => {
        await setInspectionLockTimeout(tx);
        // Serialized with registration draft confirmation, so a result can
        // never slip in between the pending check and the final snapshot.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${data.registrationId}))`;
        const registration = await this.getRegistrationContext(
          tx,
          data.registrationId,
        );

        const registrationClass = await this.getRegistrationClassContext(
          tx,
          data.registrationId,
          data.registrationClassId,
        );

        await this.recordsService.lockRecordPair(tx,'RU',registrationClass.classId);
        // Destructive record paths acquire the record pair before locking rows.
        await lockPassedResultInspection(tx,registration.id,registration.stageId,Boolean(registration.stageInspection));
        if(isBassRaceClass(registrationClass.class)){
          await lockInspectionClassTarget(tx,registrationClass.id,registration.id,registration.stageId,false);
          if(registrationClass.inspection)await lockClassInspectionRow(tx,registrationClass.inspection.id,registrationClass.id,false);
          // A class inspection may have been absent from the outer snapshot.
          // Under the existing registration mutex, prove current state too.
          const fresh=await freshInspectionEvidence(this.prisma,current=>this.getRegistrationClassContext(current,data.registrationId,data.registrationClassId));
          assertSameInspectionEvidence(registrationClass,fresh);
        }

        const existing = await tx.result.findFirst({
          where: {
            registrationClassId: data.registrationClassId,
          },
          select: { id: true },
        });

        if (existing) {
          throw new ConflictException(
            'Для этого класса результат уже внесён',
          );
        }

        const result = await tx.result.create({
          data: {
            registrationId: data.registrationId,
            registrationClassId: data.registrationClassId,
            value: data.value,
            unit: registrationClass.class.unit,
            place: data.place ?? null,
            isBest: false,
            notes: data.notes?.trim() || null,
            createdByUserId: request.user.sub,
            isHistorical: false,
            verificationStatus: 'NOT_REQUIRED',
          },
          include: this.adminInclude,
        });

        await tx.auditLog.create({
          data: {
            userId: request.user.sub,
            action: 'RESULT_CREATED',
            entity: 'Result',
            entityId: result.id,
            ipAddress: request.ip,
            metadata: {
              registrationId: data.registrationId,
              registrationClassId: data.registrationClassId,
              value: data.value,
              unit: registrationClass.class.unit,
              place: data.place ?? null,
            },
          },
        });

        return {
          result,
          stageId: registration.stageId,
          classId: registrationClass.classId,
        };
      },
      { isolationLevel: 'Serializable',timeout:12000,maxWait:3000 },
    ).catch(inspectionTransactionConflict);

    await this.recordsService.createFromResultIfEligible(result.result.id);
    await this.rankingService.recalculateByStageClass(
      result.stageId,
      result.classId,
    );
    if (typeof this.emailNotifications?.recordSet === 'function') {
      void Promise.resolve(this.emailNotifications.recordSet(result.result.id)).catch(() => undefined);
    }

    return this.findOneAdmin(result.result.id);
  }

  async update(
    id: string,
    data: UpdateResultDto,
    request: AuthenticatedRequest,
    scope?:unknown,
  ) {
    requireRussianSportScope(scope,data.scope);
    if (request.user.role !== 'ADMIN') {
      throw new ForbiddenException('Изменение и удаление результатов доступно только ADMIN');
    }
    this.validateValue(data.value ?? 0);
    this.validatePlace(data.place);

    const updated = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.result.findUnique({
          where: { id, AND:[russianResultWhere()] },
          include: {
            registration: {
              include: {
                inspection: true,
                stageInspection: true,
                stage:{include:{season:true}},
              },
            },
            registrationClass: {
              include: {
                class: { include: { direction: true } },
                inspection: { select: { status: true } },
                number:{select:{id:true,registrationId:true,stageId:true}},
              },
            },
          },
        });

        if (!existing) {
          throw new NotFoundException('Результат не найден');
        }
        if (existing.isHistorical) {
          throw new ConflictException('Исторический результат редактируется через специальный административный workflow');
        }

        if (existing.registration.status !== 'ACTIVE') {
          throw new ConflictException(
            'Нельзя изменить результат неактивной регистрации',
          );
        }

        if (
          existing.registration.stage.isDeleted ||
          !['PUBLISHED', 'COMPLETED'].includes(
            existing.registration.stage.status,
          )
        ) {
          throw new ConflictException(
            'Нельзя изменить результат для этого статуса этапа',
          );
        }

        // Judging and later corrections must use the same authoritative
        // stage inspection. A historical/legacy vehicle inspection is only a
        // fallback when no participant-stage inspection has been recorded.
        const inspection =
          existing.registration.stageInspection ??
          existing.registration.inspection;
        if (!inspection) {
          throw new ConflictException(
            'Нельзя изменить результат без пройденной инспекции',
          );
        }

        if (inspection.status !== 'PASSED') {
          throw new ConflictException(
            'Нельзя изменить результат участника, не допущенного к соревнованиям',
          );
        }

        this.assertClassInspectionAllowed(existing.registrationClass);
        recordWriterSeriesOfResult(existing);
        await this.recordsService.lockRecordPair(tx,'RU',existing.registrationClass.classId);
        await this.assertResultAllowed(
          tx,
          existing.registration.participantId,
          existing.registration.stageId,
        );

        const before = {
          value: existing.value.toString(),
          unit: existing.unit,
          place: existing.place,
          notes: existing.notes,
        };

        const nextValue = data.value ?? Number(existing.value);
        const nextPlace =
          data.place !== undefined ? data.place : existing.place;
        const nextNotes =
          data.notes !== undefined
            ? data.notes?.trim() || null
            : existing.notes;

        this.validateValue(nextValue);
        this.validatePlace(nextPlace);

        const updated = await tx.result.update({
          where: { id, AND:[russianResultWhere()] },
          data: {
            value: nextValue,
            place: nextPlace,
            notes: nextNotes,
          },
          include: this.adminInclude,
        });

        await tx.auditLog.create({
          data: {
            userId: request.user.sub,
            action: 'RESULT_CORRECTED',
            entity: 'Result',
            entityId: id,
            ipAddress: request.ip,
            metadata: {
              registrationId: existing.registrationId ?? null,
              registrationClassId: existing.registrationClassId ?? null,
              participantId: existing.registration.participantId,
              carId: existing.registration.carId ?? null,
              stageId: existing.registration.stageId,
              className: existing.registrationClass.class.name,
              before,
              after: {
                value: updated.value.toString(),
                unit: updated.unit,
                place: updated.place,
                notes: updated.notes,
              },
            },
          },
        });

        return {
          result: updated,
          stageId: existing.registration.stageId,
          classId: existing.registrationClass.classId,
        };
      },
      { isolationLevel: 'Serializable' },
    );

    await this.recordsService.syncAfterResultUpdate(updated.result.id);
    await this.rankingService.recalculateByStageClass(
      updated.stageId,
      updated.classId,
    );
    if (typeof this.emailNotifications?.recordSet === 'function') {
      void Promise.resolve(this.emailNotifications.recordSet(updated.result.id)).catch(() => undefined);
    }

    return this.findOneAdmin(updated.result.id);
  }
}
