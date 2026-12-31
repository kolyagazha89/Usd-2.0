import {assertNationalFormatSanctionReconciled,isNationalSanctionReconciliationError,nationalSanctionReconciliationConflict} from './national-sanction-reconciliation';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {russianStageWhere,russianSeasonWhere,russianResultWhere} from '../common/sporting-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
    this.assertCentralMutation();
    const reason = typeof body.reason==='string' ? body.reason.trim() : '';
    if (!reason||reason.length>2000) throw new BadRequestException('Укажите причину дисквалификации (до 2000 символов)');
    if (!this.validId(body.issuedByUserId)) throw new BadRequestException('Не указан пользователь, выдавший дисквалификацию');
    if (!this.validId(body.participantId)) throw new BadRequestException('Не указан участник');
    const {scope,stageId,seasonId}=this.validateTarget(body);

    const disqualification = await this.runSerializable(async tx=>{
      // Resolve both current authority and sporting provenance inside the
      // same transaction as the duplicate guard, insert and audit.
      await this.requireCurrentAdmin(tx,body.issuedByUserId,'выдавать');
      const participant=await tx.participant.findUnique({where:{id:body.participantId},select:{id:true}});
      if(!participant||participant.id!==body.participantId)throw new NotFoundException('Участник не найден');
      await this.requireTarget(tx,scope,stageId,seasonId);
      if(scope==='FORMAT')await assertNationalFormatSanctionReconciled(tx,body.participantId);
      // Keep the duplicate check and insert in one serializable transaction.
      // This avoids database-specific advisory-lock calls while still
      // preventing two concurrent requests from creating the same active DQ.
      const existing = await tx.disqualification.findFirst({
        where: {
          participantId: body.participantId,
          scope,
          status: 'ACTIVE',
          ...(scope === 'STAGE' ? {stageId} : {}),
          ...(scope === 'SEASON' ? {seasonId} : {}),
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
          scope,
          status: 'ACTIVE',
          stageId,
          seasonId,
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

    return this.sanitizeTargets(disqualification);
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
    if(filters?.scope&&!['STAGE','SEASON','FORMAT'].includes(filters.scope))throw new BadRequestException('Неизвестный тип дисквалификации');
    if(filters?.status&&!['ACTIVE','REVOKED'].includes(filters.status))throw new BadRequestException('Неизвестный статус дисквалификации');
    if([filters?.participantId,filters?.stageId,filters?.seasonId,filters?.search].some(value=>value!==undefined&&typeof value!=='string'))throw new BadRequestException('Некорректный фильтр дисквалификаций');
    if(process.env.USD_VENUE_LAN_MODE==='true')return this.readVenueList(filters);
    const search = filters?.search?.trim();

    return this.prisma.disqualification.findMany({
      where: {
        AND:[this.staffSanctionWhere(),
          ...(filters?.stageId?[{scope:'STAGE' as const,stageId:filters.stageId}]:[]),
          ...(filters?.seasonId?[{scope:'SEASON' as const,seasonId:filters.seasonId}]:[]),
        ],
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
    }).then(rows=>rows.map(row=>this.sanitizeTargets(row)));
  }

  async findOne(id: string) {
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const [row]=await this.readVenueList(undefined,id);
      if(!row)throw new NotFoundException('Дисквалификация не найдена');
      return row;
    }
    const disqualification =
      await this.prisma.disqualification.findUnique({
        where: {
          id,AND:[this.staffSanctionWhere()],
        },
        include: this.detailInclude(),
      });

    if (!disqualification) {
      throw new NotFoundException(
        'Дисквалификация не найдена',
      );
    }

    return this.sanitizeTargets(disqualification);
  }

  /**
   * Возвращает активные дисквалификации,
   * действующие для участника на конкретном этапе.
   */
  /** Self-service read-only sanctions. The owner ID comes only from the authenticated session. */
  async listActiveForOwnProfile(participantId?: string | null) {
    if (!participantId) return [];
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const stage=await this.readVenueStage();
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
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const stage=await this.readVenueStage();
      if(stage.id!==stageId)throw new NotFoundException('Этап не найден');
      return readSignedVenueDisqualifications(this.prisma,participantId,stage.id,stage.seasonId);
    }
    const stage=await this.prisma.stage.findUnique({where:{id:stageId,AND:[russianStageWhere()]},select:this.stageProofSelect});
    if(!this.isRussianStage(stage,stageId))throw new NotFoundException('Этап не найден');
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
    }).then(rows=>rows.map(row=>this.sanitizeTargets(row)));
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
    const result=await this.loadResultContext(resultId);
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
    const result=await this.loadResultContext(resultId);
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
    }).then(rows=>rows.map(row=>this.sanitizeTargets(row)));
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
    this.assertCentralMutation();
    const revokeReason=typeof body.revokeReason==='string'?body.revokeReason.trim():'';
    if(!revokeReason||revokeReason.length>2000)throw new BadRequestException('Укажите причину отмены дисквалификации (до 2000 символов)');
    if(!this.validId(body.revokedByUserId))throw new BadRequestException('Не указан пользователь, отзывающий дисквалификацию');
    if(!this.validId(id))throw new NotFoundException('Дисквалификация не найдена');
    const revoked=await this.runSerializable(async tx=>{
      await this.requireCurrentAdmin(tx,body.revokedByUserId,'отменять');
      const existing=await tx.disqualification.findUnique({
        where:{id,AND:[this.staffSanctionWhere()]},
        select:{id:true,status:true,participantId:true,scope:true,stageId:true,seasonId:true,stage:{select:this.stageProofSelect},season:{select:{id:true,seriesCode:true}}},
      });
      if(!existing||existing.id!==id||!this.isStoredTargetRussian(existing))throw new NotFoundException('Дисквалификация не найдена');
      if(existing.status!=='ACTIVE')throw new ConflictException('Дисквалификация уже отменена');
      if(existing.scope==='FORMAT')await assertNationalFormatSanctionReconciled(tx,existing.participantId);
      const updated = await tx.disqualification.update({
        where: {
          id,status:'ACTIVE',AND:[this.staffSanctionWhere()],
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
    },true);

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

    return this.sanitizeTargets(revoked);
  }

  private readonly stageProofSelect={id:true,seasonId:true,season:{select:{id:true,seriesCode:true}}} as const satisfies Prisma.StageSelect;

  private validId(value:unknown):value is string {
    return typeof value==='string'&&value.length>0&&value.trim()===value;
  }
  private isRussianSeason(row:{id:string;seriesCode:string|null}|null|undefined,expectedId:string):row is {id:string;seriesCode:'RU'|null} {
    return !!row&&this.validId(expectedId)&&row.id===expectedId&&(row.seriesCode==='RU'||row.seriesCode===null);
  }
  private isRussianStage<T extends {id:string;seasonId:string;season:{id:string;seriesCode:string|null}}>(row:T|null|undefined,expectedId:string):row is T {
    return !!row&&row.id===expectedId&&this.validId(expectedId)&&this.isRussianSeason(row.season,row.seasonId);
  }
  private assertCentralMutation() {
    if(process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Дисквалификации изменяются только на основном сервере');
  }
  private validateTarget(body:{scope:unknown;stageId?:unknown;seasonId?:unknown}):{scope:DisqualificationScope;stageId:string|null;seasonId:string|null} {
    const stageId=body.stageId??null,seasonId=body.seasonId??null;
    if((stageId!==null&&!this.validId(stageId))||(seasonId!==null&&!this.validId(seasonId)))throw new BadRequestException('Некорректный идентификатор этапа или сезона');
    if(body.scope==='STAGE'&&stageId!==null&&seasonId===null)return {scope:body.scope,stageId,seasonId};
    if(body.scope==='SEASON'&&seasonId!==null&&stageId===null)return {scope:body.scope,stageId,seasonId};
    if(body.scope==='FORMAT'&&stageId===null&&seasonId===null)return {scope:body.scope,stageId,seasonId};
    throw new BadRequestException('Укажите ровно соответствующую типу дисквалификации цель: STAGE — этап, SEASON — сезон, FORMAT — без цели');
  }
  private async requireCurrentAdmin(tx:Prisma.TransactionClient,userId:string,action:string) {
    const user=await tx.user.findUnique({where:{id:userId},select:{id:true,isActive:true,role:true,sportAuthorityMode:true,emailVerifiedAt:true}});
    if(!user||user.id!==userId)throw new NotFoundException('Пользователь не найден');
    if(!user.isActive||!user.emailVerifiedAt)throw new ConflictException('Пользователь деактивирован или не подтверждён');
    if(user.role!=='ADMIN'||user.sportAuthorityMode!=='LEGACY_RU')throw new ConflictException(`Только ADMIN может ${action} дисквалификацию`);
  }
  private async requireTarget(tx:Prisma.TransactionClient,scope:DisqualificationScope,stageId:string|null,seasonId:string|null) {
    if(scope==='STAGE'){
      const stage=await tx.stage.findUnique({where:{id:stageId!,AND:[russianStageWhere()]},select:this.stageProofSelect});
      if(!this.isRussianStage(stage,stageId!))throw new NotFoundException('Этап не найден');
    }else if(scope==='SEASON'){
      const season=await tx.season.findUnique({where:{id:seasonId!,AND:[russianSeasonWhere()]},select:{id:true,seriesCode:true}});
      if(!this.isRussianSeason(season,seasonId!))throw new NotFoundException('Сезон не найден');
    }
    // FORMAT has no geographical target; the participant identity is global.
  }
  private staffSanctionWhere():Prisma.DisqualificationWhereInput {
    return {OR:[{scope:'FORMAT'},{scope:'STAGE',stage:russianStageWhere()},{scope:'SEASON',season:russianSeasonWhere()}]};
  }
  private isStoredTargetRussian(row:{scope:DisqualificationScope;stageId:string|null;seasonId:string|null;stage:{id:string;seasonId:string;season:{id:string;seriesCode:string|null}}|null;season:{id:string;seriesCode:string|null}|null}):boolean {
    // Existing legacy FORMAT rows remain global even if historical ancillary
    // fields are malformed. Leave stored data untouched, evaluate only scope's
    // actual target, and redact irrelevant links in outbound staff responses.
    if(row.scope==='FORMAT')return true;
    if(row.scope==='STAGE')return this.validId(row.stageId)&&this.isRussianStage(row.stage,row.stageId);
    if(row.scope==='SEASON')return this.validId(row.seasonId)&&this.isRussianSeason(row.season,row.seasonId);
    return false;
  }
  private sanitizeTargets<T extends {scope:DisqualificationScope;stageId:string|null;seasonId:string|null;stage?:unknown;season?:unknown}>(row:T):T {
    return {...row,
      ...(row.scope!=='STAGE'?{stageId:null,...('stage' in row?{stage:null}:{})}:{}),
      ...(row.scope!=='SEASON'?{seasonId:null,...('season' in row?{season:null}:{})}:{}),
    };
  }
  private async runSerializable<T>(work:(tx:Prisma.TransactionClient)=>Promise<T>,revoking=false):Promise<T> {
    try{return await this.prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
    catch(error){
      if(isNationalSanctionReconciliationError(error))throw nationalSanctionReconciliationConflict();
      const code=typeof error==='object'&&error!==null&&'code' in error?error.code:undefined;
      if(isPrismaWriteConflict(error)||(revoking&&code==='P2025'))throw new ConflictException('Состояние дисквалификации изменилось. Обновите список.');
      throw error;
    }
  }

  private async readVenueStage() {
    const stageId=process.env.VENUE_STAGE_ID??'';
    const unavailable=()=>new ServiceUnavailableException('Локальный этап не подтверждён');
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(stageId))throw unavailable();
    let pointer:{stageId:string}[];
    try{pointer=await this.prisma.$queryRaw<{stageId:string}[]>`SELECT stage_id AS "stageId" FROM venue_private.active_stage WHERE singleton=true`;}
    catch{throw unavailable();}
    if(!Array.isArray(pointer)||pointer.length!==1||pointer[0]?.stageId!==stageId)throw unavailable();
    const stage=await this.prisma.stage.findUnique({where:{id:stageId,AND:[russianStageWhere()]},
      select:{id:true,seasonId:true,stageNumber:true,name:true,city:true,season:{select:{id:true,name:true,year:true,seriesCode:true}}}});
    if(!this.isRussianStage(stage,stageId))throw unavailable();
    const {seriesCode:_proof,...season}=stage.season;
    return {...stage,season};
  }
  private async readVenueList(filters?:{participantId?:string;scope?:DisqualificationScope;status?:DisqualificationStatus;stageId?:string;seasonId?:string;search?:string},id?:string) {
    const stage=await this.readVenueStage();
    const signed=await readSignedVenueBanSnapshot(this.prisma,stage.id,stage.seasonId);
    const selected=signed.filter(entry=>(id===undefined||entry.id===id)&&
      (!filters?.participantId||entry.participantId===filters.participantId)&&(!filters?.scope||entry.scope===filters.scope)&&
      (!filters?.status||filters.status==='ACTIVE')&&(!filters?.stageId||entry.stageId===filters.stageId)&&(!filters?.seasonId||entry.seasonId===filters.seasonId));
    const ids=[...new Set(selected.map(entry=>entry.participantId))];
    const people=ids.length?await this.prisma.participant.findMany({where:{id:{in:ids}},select:{id:true,firstName:true,lastName:true,middleName:true,team:true}}):[];
    const byId=new Map(people.map(person=>[person.id,person]));
    const query=filters?.search?.trim().toLocaleLowerCase('ru-RU')??'';
    return selected.filter(entry=>!query||[byId.get(entry.participantId)?.firstName,byId.get(entry.participantId)?.lastName,byId.get(entry.participantId)?.middleName].filter(Boolean).join(' ').toLocaleLowerCase('ru-RU').includes(query))
      .map(entry=>({...entry,status:'ACTIVE' as const,
        // This is a fixed local UX notice, not an actual disciplinary reason.
        reason:'Подписанный запрет USD. Подробности на основном сервере.',participant:byId.get(entry.participantId)??null,
        stage:entry.scope==='STAGE'?stage:null,season:entry.scope==='SEASON'?stage.season:null,issuedByUser:null}));
  }
  private async loadResultContext(resultId:string) {
    const result=await this.prisma.result.findUnique({where:{id:resultId,AND:[russianResultWhere()]},select:{
      id:true,registrationId:true,registrationClassId:true,
      registration:{select:{id:true,participantId:true,stageId:true,stage:{select:this.stageProofSelect}}},
      registrationClass:{select:{id:true,registrationId:true,numberId:true,number:{select:{id:true,registrationId:true,stageId:true}}}},
    }});
    if(!result||result.id!==resultId||!this.validId(result.registrationId)||!this.validId(result.registrationClassId)||result.registration?.id!==result.registrationId||
      result.registrationClass?.id!==result.registrationClassId||result.registrationClass.registrationId!==result.registrationId||
      !this.validId(result.registrationClass.numberId)||result.registrationClass.number?.id!==result.registrationClass.numberId||result.registrationClass.number.registrationId!==result.registrationId||
      result.registrationClass.number.stageId!==result.registration.stageId||!this.isRussianStage(result.registration.stage,result.registration.stageId))throw new NotFoundException('Результат не найден');
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const stage=await this.readVenueStage();
      if(stage.id!==result.registration.stageId||stage.seasonId!==result.registration.stage.seasonId)throw new NotFoundException('Результат не найден');
    }
    return result;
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