import {russianStageWhere,russianRegistrationWhere,russianRegistrationClassWhere,russianResultWhere} from '../common/sporting-scope';
import {sportStageProofSelect,sportClassProofSelect,sportResultProofSelect,isRussianRegistrationProof,isCanonicalSportClass,isCanonicalSportResult} from './sport-registration-proof';
import {sessionAuthority} from '../auth/sport-authority-session';
import {filledEquipmentZones} from '../registrations/equipment-admission';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

import { randomBytes } from 'node:crypto';
import { consentMatchesPublicationDocument, mayPublish, publicationVersion, readPublicationConsent, validatePublicationConsent } from './publication-consent';
import { Prisma } from '../generated/prisma/client';
import { normalizePlateNumber,canonicalPlateIdentity,plateAdvisoryKey } from './plate-identity';
import { normalizeHistoricalLinkEmail } from '../auth/profile-link-diagnostics';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { PrismaService } from '../prisma/prisma.service';
import { RegistrationCountry } from '../generated/prisma/enums';
import { isValidInternationalPhone, isValidRegistrationPlate } from './profile-validation';
import {queryPublicDirectory,type DirectoryQuery} from './public-directory';
import { assertVehicleCatalogSelection } from './vehicle-catalog-validation';
import { publicOwnedStudios } from './public-studio-ownership';
import {athleteCountryFeatureEnabled,athleteCountryRepresentationSelect,ownAthleteCountry,publicAthleteCountry} from './athlete-country-representation';
import {readOwnAthleteCountry,changeOwnAthleteCountry} from './athlete-country-owner';

const publicDirectorySelect = {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        team: true,
        city: true,
        photoUrl: true,
        isPublic: true,
        publicationConsent: true,
        publicationConsentAt: true,
        publicationConsentVersion: true,
          publicationRestrictions: true,

        cars: {
          where: {
            isActive: true,
            isPublic: true,
          },
          orderBy: [
            {
              brand: 'asc',
            },
            {
              model: 'asc',
            },
          ],
          select: {
            id: true,
            brand: true,
            model: true,
            registrationCountry: true,

            color: true,
            photoUrl: true,
          },
        },
      } satisfies Prisma.ParticipantSelect;

@Injectable()
export class ParticipantsService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // =========================================================
  // REGISTRATION NUMBER
  // =========================================================

  private validatePhone(value: string | null | undefined): string | null {
    const phone = this.optionalText(value);
    if (!phone) return null;
    if (!isValidInternationalPhone(phone)) {
      throw new BadRequestException(
        'Некорректный номер телефона. Укажите международный номер с кодом страны, например +7 999 123-45-67',
      );
    }
    return phone;
  }

  private async ensurePlateUnique(
    country:RegistrationCountry,number:string,excludeCarId?:string,
    db:PrismaService|Prisma.TransactionClient=this.prisma,
  ):Promise<void> {
    const candidates=await db.car.findMany({
      where:{registrationCountry:country,...(excludeCarId?{id:{not:excludeCarId}}:{})},
      select:{id:true,registrationNumber:true},
    });
    const identity=canonicalPlateIdentity(country,number);
    const duplicate=candidates.find(car=>canonicalPlateIdentity(country,car.registrationNumber)===identity);
    if(duplicate){
      throw new ConflictException(
        'Автомобиль с таким госномером уже существует. Проверьте свои автомобили или обратитесь к судье.'
      );
    }
  }

  private validateRegistrationNumber(
    country: RegistrationCountry,
    value: string,
  ): string {
    const number = normalizePlateNumber(country, value);
    if (!isValidRegistrationPlate(country, number)) {
      throw new BadRequestException(
        `Некорректный регистрационный номер для страны ${country}`,
      );
    }
    return number;
  }

  // =========================================================
  // ADMIN PARTICIPANTS
  // =========================================================

  async findAllAdmin(request: AuthenticatedRequest) {
    const actor = await this.requireAdmin(request);

    const profiles = await this.prisma.participant.findMany({
      where: { mergeAsSource: { is: null } },
      orderBy: [
        { lastName: 'asc' },
        { firstName: 'asc' },
      ],
      select: {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        team: true,
        phone: actor.role === 'ADMIN',
        birthDate: true,
        city: true,
        photoUrl: true,
        isPublic: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            email: actor.role === 'ADMIN',
            role: true,
            isActive: true,
            emailVerifiedAt: true,
          },
        },
        _count: {
          select: {
            cars: { where: { isActive: true } },
            registrations: {where:russianRegistrationWhere()},
          },
        },
      },
    });
    // Delegated roles retain the existing redacted list. Only ADMIN can
    // inspect archived contact addresses and associated account email.
    if (actor.role !== 'ADMIN') return profiles;
    const historical = await this.prisma.participantLegacyEmail.findMany({
      where: { participantId: { in: profiles.map((profile) => profile.id) } },
      select: { participantId: true, email: true },
    });
    const historicalById = new Map<string, string | null>(historical.map((entry) => [
      entry.participantId, entry.email?.trim() || null,
    ] as const));
    return profiles.map((profile) => ({
      ...profile,
      email: profile.user?.email || historicalById.get(profile.id) || null,
      emailSource: profile.user?.email ? 'ACCOUNT' : historicalById.get(profile.id) ? 'HISTORICAL' : null,
    }));
  }

  async findTeams(request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    if (!['ADMIN', 'PARTICIPANT'].includes(user.role)) {
      throw new ForbiddenException('Нет доступа к справочнику команд');
    }
    const [rows, settings] = await Promise.all([
      this.prisma.participant.findMany({
        where: { team: { not: null } },
        distinct: ['team'],
        orderBy: { team: 'asc' },
        select: { team: true },
      }),
      this.prisma.siteSettings.findUnique({ where: { id: 'default' }, select: { catalogs: true } }),
    ]);
    const catalog = (settings?.catalogs as any)?.teams;
    const names = [
      ...rows.map((row) => row.team?.trim()).filter((team): team is string => Boolean(team)),
      ...(Array.isArray(catalog) ? catalog.map((team: unknown) => String(team).trim()) : []),
    ];
    const canonical = new Map<string, string>();
    for (const raw of names) {
      const name = raw.replace(/\s+/g, ' ').trim();
      const key = name.toLocaleLowerCase('ru');
      if (name && !canonical.has(key)) canonical.set(key, name);
    }
    return [...canonical.values()]
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .map((name) => ({ name }));
  }

  private async validateTeam(value: string | null | undefined): Promise<string | null> {
    const team = this.optionalText(value);
    if (!team) return null;

    const [rows, settings] = await Promise.all([
      this.prisma.participant.findMany({
        where: { team: { not: null } },
        distinct: ['team'],
        select: { team: true },
      }),
      this.prisma.siteSettings.findUnique({
        where: { id: 'default' },
        select: { catalogs: true },
      }),
    ]);
    const catalog = (settings?.catalogs as any)?.teams;
    const names = [
      ...rows.map((row) => row.team?.trim()).filter((name): name is string => Boolean(name)),
      ...(Array.isArray(catalog) ? catalog.map((name: unknown) => String(name).trim()) : []),
    ];
    const key = team.replace(/\s+/g, ' ').toLocaleLowerCase('ru');
    const match = names.find((name) => name.replace(/\s+/g, ' ').toLocaleLowerCase('ru') === key);
    if (!match) {
      throw new BadRequestException('Выберите команду из справочника или укажите «Без команды»');
    }
    return match.replace(/\s+/g, ' ').trim();
  }

  async findAllForOperations(request: AuthenticatedRequest) {
    await this.requireAdminOrCustomRole(request);
    return this.prisma.participant.findMany({
      where: { mergeAsSource: { is: null } },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        team: true,
        city: true,
        isPublic: true,
      },
    });
  }

  // =========================================================
  // PUBLIC PARTICIPANTS
  // =========================================================

  private async activePublicationVersion(): Promise<string | null> {
    const settings = await this.prisma.siteSettings.findUnique({
      where: { id: 'default' },
      select: { legal: true },
    });
    return publicationVersion(settings?.legal);
  }

  private directoryRows(rows: Array<Prisma.ParticipantGetPayload<{select: typeof publicDirectorySelect}>>, version: string | null) {
    return rows.filter(row => mayPublish(row, 'identity', version)).map(row => {
      const { publicationConsent: _c, publicationConsentAt: _at,
        publicationConsentVersion: _v, publicationRestrictions: _restrictions,
        isPublic: _public, ...person } = row;
      return {
        ...person,
        city: mayPublish(row, 'city', version) ? row.city : null,
        team: mayPublish(row, 'team', version) ? row.team : null,
        photoUrl: mayPublish(row, 'profilePhoto', version) ? row.photoUrl : null,
        cars: mayPublish(row, 'car', version) ? row.cars.map(car => ({
          ...car, photoUrl: mayPublish(row, 'carPhoto', version) ? car.photoUrl : null,
        })) : [],
      };
    });
  }

  async findAll() {
    const [rows, version] = await Promise.all([
      this.prisma.participant.findMany({
        where: {isPublic: true, mergeAsSource: {is: null}},
        orderBy: [{lastName: 'asc'}, {firstName: 'asc'}, {id: 'asc'}],
        select: publicDirectorySelect,
      }),
      this.activePublicationVersion(),
    ]);
    return this.directoryRows(rows, version);
  }

  async findPublicDirectory(query: DirectoryQuery) {
    const version = await this.activePublicationVersion();
    if (!version) return {data: [], nextCursor: null};
    const limit=24;
    return this.prisma.$transaction(async tx=>{
      const matches=await queryPublicDirectory(tx,version,query,limit+1);
      const page=matches.slice(0,limit);
      if(!page.length)return {data:[],nextCursor:null};
      const people=await tx.participant.findMany({where:{id:{in:page.map(row=>row.id)}},select:publicDirectorySelect});
      const visible=new Map(this.directoryRows(people,version).map(person=>[person.id,person]));
      const data=page.flatMap(row=>{
        const person=visible.get(row.id);
        return person?[{...person,hasUsdAppearances:row.hasUsdAppearances}]:[];
      });
      return {data,nextCursor:matches.length>limit?page.at(-1)!.id:null};
    },{isolationLevel:'RepeatableRead'});
  }

  // =========================================================
  // PUBLIC PARTICIPANT PROFILE
  // =========================================================

  async findOne(id: string) {
    const countryEnabled=athleteCountryFeatureEnabled();
    // Canonicalize historical public IDs without recursion or disclosing the alias row.
    const alias=await this.prisma.participantMergeRedirect?.findUnique({
      where:{sourceId:id},select:{targetId:true},
    });
    const canonicalId=alias?.targetId??id;
    const participant =
      await this.prisma.participant.findUnique({
        where: {
          id: canonicalId,
        },
        select: {
          id: true,
          lastName: true,
          firstName: true,
          middleName: true,
          team: true,
          city: true,
          photoUrl: true,
          isPublic: true,
          publicationConsent: true,
          publicationConsentAt: true,
          publicationConsentVersion: true,
          publicationRestrictions: true,
          mergeAsSource: { select: { targetId: true } },
          ...(countryEnabled?{birthDate:true,athleteCountryRepresentation:{select:athleteCountryRepresentationSelect}}:{}),
          user: {select: {isActive:true,...(countryEnabled?{id:true,emailVerifiedAt:true}:{}),studioApplications:{where:{state:'ACCEPTED',partnerId:{not:null}},take:1,select:{id:true}}}},
          disqualifications: {where: {status: 'ACTIVE'}, select: {scope: true, stageId: true, seasonId: true}},

          cars: {
            where: {
              isActive: true,
              isPublic: true,
            },
            orderBy: [
              {
                brand: 'asc',
              },
              {
                model: 'asc',
              },
            ],
            select: {
              id: true,
              brand: true,
              model: true,
              registrationCountry: true,
              color: true,
              photoUrl: true,

              configurations: {
              where: { isActive: true },
              orderBy: {
                  updatedAt: 'desc',
                },
                select: {
                  id: true,
                  carId: true,
                  name: true,
                  currentVersion: true,
                  createdAt: true,
                  updatedAt: true,

                  versions: {
                    orderBy: {
                      version: 'desc',
                    },
                    take: 1,
                    select: {
                      id: true,
                      version: true,
                      vibrationIsolation: true,
                      additionalDescription: true,

                      headUnits: {
                        select: {
                          id: true,
                          brand: true,
                          model: true,
                          direction: true,
                        },
                        orderBy: [
                          {
                            direction: 'asc',
                          },
                          {
                            brand: 'asc',
                          },
                        ],
                      },

                      audioComponents: {
                        select: {
                          id: true,
                          brand: true,
                          model: true,
                          quantity: true,
                          type: true,
                          direction: true,
                        },
                        orderBy: [
                          {
                            direction: 'asc',
                          },
                          {
                            type: 'asc',
                          },
                          {
                            brand: 'asc',
                          },
                        ],
                      },

                      amplifiers: {
                        select: {
                          id: true,
                          brand: true,
                          model: true,
                          quantity: true,
                          direction: true,

                          componentLinks: {
                            select: {
                              quantity: true,

                              component: {
                                select: {
                                  id: true,
                                  brand: true,
                                  model: true,
                                  quantity: true,
                                  type: true,
                                  direction: true,
                                },
                              },
                            },
                          },
                        },
                        orderBy: [
                          {
                            direction: 'asc',
                          },
                          {
                            brand: 'asc',
                          },
                        ],
                      },

                      batteries: {
                        select: {
                          id: true,
                          brand: true,
                          model: true,
                          quantity: true,
                        },
                        orderBy: {
                          brand: 'asc',
                        },
                      },

                      generators: {
                        select: {
                          id: true,
                          brand: true,
                          model: true,
                          quantity: true,
                        },
                        orderBy: {
                          brand: 'asc',
                        },
                      },
                    },
                  },
                },
              },
            },
          },

          registrations: {
            where: {
              status: 'ACTIVE',
              stage: { ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
            },
            orderBy: {
              registeredAt: 'desc',
            },
            select: {
              id: true,
              stageId: true,
              participantNumber: true,
              registeredAt: true,
              source: true,
              rulesVersion: true,
              configurationConfirmation: {select: {versionId: true}},
              configurationVersion: {select: {id: true, version: true, configurationId: true}},

              stage: {
                select: {
                  ...sportStageProofSelect,
                  stageNumber: true,
                  name: true,
                  city: true,
                  date: true,

                  season: {
                    select: {
                      id: true,
                      name: true,
                      year: true,
                      seriesCode: true,
                    },
                  },
                },
              },

              car: {
                select: {
                  isPublic: true,
                  isActive: true,
                  id: true,
                  brand: true,
                  model: true,
                  registrationCountry: true,
                  color: true,
                  photoUrl: true,
                },
              },

              // Only official published measurements; never expose notes, judge IDs or snapshots.
              results: {
                where: {
                  AND:[russianResultWhere()],
                  registration: { stage: { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } } },
                  OR: [{verificationStatus:'VERIFIED'}, {isHistorical:false, verificationStatus:'NOT_REQUIRED'}],
                },
                select: {
                  ...sportResultProofSelect, value: true, unit: true, place: true,
                  registrationClass: { select: { ...sportClassProofSelect, class: { select: {
                    id: true, code: true, name: true, unit: true, direction: { select: { name: true } },
                  } } } },
                },
              },
              classes: {
                where:russianRegistrationClassWhere(),
                select: {
                  ...sportClassProofSelect,
                  class: {
                    select: {
                      id: true,
                      code: true,
                      name: true,

                      direction: {
                        select: {
                          id: true,
                          name: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

    const version = await this.activePublicationVersion();
    if (!mayPublish(participant, 'identity', version)) {
      throw new NotFoundException('Участник не найден');
    }

    const { mergeAsSource: _mergedAlias, publicationConsent: _c,
      publicationConsentAt: _at, publicationConsentVersion: _v,
      publicationRestrictions: _restrictions, disqualifications, user, birthDate: _birthDate, athleteCountryRepresentation: _representation, registrations: _rawRegistrations, ...publicParticipant } = participant!;
    const ownedStudios = user?.isActive && user.studioApplications.length
      ? await publicOwnedStudios(this.prisma, canonicalId) : [];
    const showCars = mayPublish(participant, 'car', version);
    const showCarPhotos = mayPublish(participant, 'carPhoto', version);
    const sportAwardsVisible = mayPublish(participant, 'results', version);
    return {
      ...publicParticipant,
      ...(countryEnabled?{representedCountry:publicAthleteCountry(participant,version)}:{}),
      ownedStudios,
      sportAwardsVisible,
      team: mayPublish(participant, 'team', version) ? participant!.team : null,
      city: mayPublish(participant, 'city', version) ? participant!.city : null,
      photoUrl: mayPublish(participant, 'profilePhoto', version) ? participant!.photoUrl : null,
      cars: showCars ? participant!.cars.map(car => ({
        ...car, photoUrl: showCarPhotos ? car.photoUrl : null,
      })) : [],
      registrations: sportAwardsVisible
        ? (participant!.registrations ?? []).filter(isRussianRegistrationProof).map(registration => {
          const {source, configurationVersion, configurationConfirmation, stage} = registration;
          const carVisible = showCars && registration.car?.isPublic && registration.car?.isActive;
          const blocked = (disqualifications ?? []).some(item => item.scope === 'FORMAT' ||
            (item.scope === 'STAGE' && item.stageId === stage.id) ||
            (item.scope === 'SEASON' && item.seasonId === stage.season.id));
          const knownVersion = source !== 'IMPORT' || configurationConfirmation?.versionId === configurationVersion?.id;
          const classes=(registration.classes ?? []).filter(row=>isCanonicalSportClass(registration,row));
          const classIds=new Set(classes.map(row=>row.id));
          const results=blocked?[]:(registration.results ?? []).filter(row=>
            classIds.has(row.registrationClassId)&&isCanonicalSportResult(registration,row));
          // Keep the established public response contract: none of the internal
          // scope/relationship proof is sent to clients.
          return {
            id:registration.id,participantNumber:registration.participantNumber,registeredAt:registration.registeredAt,rulesVersion:registration.rulesVersion,
            stage:{id:stage.id,stageNumber:stage.stageNumber,name:stage.name,city:stage.city,date:stage.date,
              season:{id:stage.season.id,name:stage.season.name,year:stage.season.year}},
            classes:classes.map(row=>({class:row.class})),
            results:results.map(row=>({id:row.id,value:row.value,unit:row.unit,place:row.place,registrationClass:{class:row.registrationClass.class}})),
            configurationVersion: carVisible && knownVersion ? configurationVersion : null,
            car: carVisible ? {...registration.car, photoUrl: showCarPhotos ? registration.car.photoUrl : null} : null,
          };
        }) : [],
    };
  }

  /** Public QR lookup respects the same privacy boundary as /participants/:id. */
  async findPublicByUsdId(token: string) {
    if (!/^[a-f0-9]{48}$/.test(token)) throw new NotFoundException('Профиль не найден');
    const participant = await this.prisma.participant.findUnique({
      where: { usdIdToken: token }, select: { id: true, isPublic: true, mergeAsSource: { select: { targetId: true } } },
    });
    if (!participant) throw new NotFoundException('Профиль не найден');
    if (participant.mergeAsSource?.targetId) return this.findOne(participant.mergeAsSource.targetId);
    if (!participant.isPublic) throw new NotFoundException('Профиль не найден');
    return this.findOne(participant.id);
  }

  private requireCentralPassportIssuer():void {
    if(process.env.USD_VENUE_LAN_MODE==='true')throw new ConflictException({
      code:'USD_ID_CENTRAL_ONLY',
      message:'Локальная площадка не выпускает USD ID. Покажите сохранённый USD ID или спортивный офлайн-пропуск.',
    });
  }

  /** A USD ID is an opaque public locator, never a login credential.
   * Provision lazily for historical participants without rewriting their data.
   * updateMany's null predicate makes simultaneous first reads idempotent.
   */
  async getMyUsdId(request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    this.requireCentralPassportIssuer();
    const id = this.requireParticipantId(user.participantId);
    const existing = await this.prisma.participant.findUnique({
      where: { id }, select: { usdIdToken: true },
    });
    if (!existing) throw new NotFoundException('Профиль участника не найден');
    if (!existing.usdIdToken) {
      await this.prisma.participant.updateMany({
        where: { id, usdIdToken: null },
        data: { usdIdToken: randomBytes(24).toString('hex') },
      });
    }
    const current = await this.prisma.participant.findUniqueOrThrow({
      where: { id }, select: { usdIdToken: true },
    });
    if (!current.usdIdToken) throw new ConflictException('Не удалось создать USD ID');
    return { token: current.usdIdToken, path: '/usd-id/' + current.usdIdToken };
  }

  /** Revocation immediately invalidates every previously printed USD ID QR. */
  async rotateMyUsdId(request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    this.requireCentralPassportIssuer();
    const id = this.requireParticipantId(user.participantId);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.participant.update({
        where: { id }, data: { usdIdToken: randomBytes(24).toString('hex') },
        select: { usdIdToken: true },
      });
      await tx.auditLog.create({
        data: { userId: user.id, action: 'USD_ID_ROTATED', entity: 'Participant', entityId: id },
      });
      return { token: updated.usdIdToken, path: '/usd-id/' + updated.usdIdToken };
    });
  }

  // =========================================================
  // CURRENT USER
  // =========================================================

  async findMe(request: AuthenticatedRequest) {
    const countryEnabled=athleteCountryFeatureEnabled();
    const user =
      await this.getAuthenticatedUser(request);

    if (!user.participantId) {
      return {
        hasProfile: false,
        participant: null,
      };
    }

    const participant =
      await this.prisma.participant.findUnique({
        where: {
          id: user.participantId,
        },
        select: {
          id: true,
          lastName: true,
          firstName: true,
          middleName: true,
          team: true,
          phone: true,
          photoUrl: true,
          birthDate: true,
          city: true,
          isPublic: true,
          ...(countryEnabled?{athleteCountryRepresentation:{select:athleteCountryRepresentationSelect}}:{}),

          user: {
            select: {
              id: true,
              email: true,
            },
          },

          cars: {
            where: {
              isActive: true,
            },
            orderBy: [
              {
                brand: 'asc',
              },
              {
                model: 'asc',
              },
            ],
            select: {
              id: true,
              brand: true,
              model: true,
              registrationCountry: true,
              color: true,
              photoUrl: true,
              isPublic: true,
              isActive: true,

              configurations: {
              where: { isActive: true },
              orderBy: {
                  updatedAt: 'desc',
                },
                select: {
                  id: true,
                  name: true,
                  currentVersion: true,
                  createdAt: true,
                  updatedAt: true,

                  versions: {
                    orderBy: {
                      version: 'desc',
                    },
                    take: 1,
                    select: {
                      id: true,
                      version: true,
                      vibrationIsolation: true,
                      additionalDescription: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

    if (!participant) {
      throw new NotFoundException(
        'Профиль участника не найден',
      );
    }

    const {athleteCountryRepresentation: _representation,...privateParticipant}=participant;
    return {
      hasProfile: true,
      participant:{...privateParticipant,...(countryEnabled?{representedCountry:ownAthleteCountry(participant,user.id)}:{})},
    };
  }

  // =========================================================
  // CREATE CURRENT PARTICIPANT
  // =========================================================

  async createMe(
    request: AuthenticatedRequest,
    body: {
      lastName: string;
      firstName: string;
      middleName?: string | null;
      birthDate?: string | null;
      city?: string | null;
      team?: string | null;
      phone?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    if (user.participantId) {
      throw new ConflictException(
        'Профиль участника уже существует',
      );
    }

    const lastName =
      this.requiredText(
        body.lastName,
        'Фамилия обязательна',
      );

    const firstName =
      this.requiredText(
        body.firstName,
        'Имя обязательно',
      );

    const middleName =
      this.optionalText(body.middleName);

    const birthDate =
      this.parseBirthDate(body.birthDate);

    const city =
      this.optionalText(body.city);

    const team =
      await this.validateTeam(body.team);

    const phone =
      this.validatePhone(body.phone);

    const photoUrl =
      this.optionalText(body.photoUrl);

    return this.prisma.$transaction(
      async (tx) => {
        // The signed session has a verified address. Confirm it still belongs to
        // this account in the transaction before checking archive ownership.
        const email = user.email;
        if (email) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'claimant-user:'+user.id}))`;
          const account = await tx.user.findUnique({
            where: {id: user.id}, select: {email: true, emailVerifiedAt: true, isActive: true, participantId: true},
          });
          if (!account?.isActive || !account.emailVerifiedAt || account.participantId ||
              normalizeHistoricalLinkEmail(account.email) !== normalizeHistoricalLinkEmail(email)) {
            throw new ConflictException('Профиль или данные аккаунта уже изменились. Войдите повторно.');
          }
          const existing = await tx.$queryRaw<Array<{found: boolean}>>`
            SELECT EXISTS (
              SELECT 1 FROM "_ParticipantLegacyEmail" archived
              JOIN "Participant" athlete ON athlete.id = archived."participantId"
              WHERE lower(btrim(archived.email)) = ${normalizeHistoricalLinkEmail(email)}
                AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" x WHERE x."sourceId" = athlete.id)
            ) AS found
          `;
          if (existing[0]?.found) {
            throw new ConflictException({
              code: 'ARCHIVE_PROFILE_EXISTS',
              message: 'У этого аккаунта есть спортивная история. Найдите свою карточку по имени и привяжите её или отправьте заявку администратору.',
            });
          }
          const claim = await tx.profileLinkRequest.findFirst({where: {claimantUserId: user.id, status: 'PENDING'}, select: {id: true}});
          if (claim) throw new ConflictException('Дождитесь решения по заявке на привязку архивного профиля.');
        }
        const participant =
          await tx.participant.create({
            data: {
              lastName,
              firstName,
              middleName,
              birthDate,
              city,
              team,
              phone,
              photoUrl,
              isPublic:
                body.isPublic ?? false,
            },
          });

        const linked = await tx.user.updateMany({
          where: {
            id: user.id,
            ...(email ? {email, emailVerifiedAt: {not: null}} : {}),
            participantId: null,
            isActive: true,
          },
          data: {
            participantId: participant.id,
            name: `${firstName} ${lastName}`,
          },
        });
        if (linked.count !== 1) {
          throw new ConflictException('Профиль уже привязан или аккаунт изменился. Обновите страницу.');
        }

        return tx.participant.findUniqueOrThrow({
          where: {
            id: participant.id,
          },
          select: {
            id: true,
            lastName: true,
            firstName: true,
            middleName: true,
            team: true,
            phone: true,
            photoUrl: true,
            birthDate: true,
            city: true,
            isPublic: true,

            user: {
              select: {
                id: true,
                email: true,
                role: true,
              },
            },

            cars: {
              where: {
                isActive: true,
              },
              orderBy: [
                {
                  brand: 'asc',
                },
                {
                  model: 'asc',
                },
              ],
            },
          },
        });
      },
    );
  }

  // =========================================================
  // UPDATE CURRENT PARTICIPANT
  // =========================================================

  readMyRepresentedCountry(request:AuthenticatedRequest){return readOwnAthleteCountry(this.prisma,request);}
  changeMyRepresentedCountry(request:AuthenticatedRequest,body:unknown){return changeOwnAthleteCountry(this.prisma,request,body);}

  /** The account owner makes nine independent, versioned opt-in decisions. */
  async getPublicationConsent(request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    const participantId = this.requireParticipantId(user.participantId);
    const [participant, settings] = await Promise.all([
      this.prisma.participant.findUnique({
        where: { id: participantId },
        select: { isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true, mergeAsSource: { select: { targetId: true } } },
      }),
      this.prisma.siteSettings.findUnique({ where: { id: 'default' }, select: { legal: true } }),
    ]);
    if (!participant) throw new NotFoundException('Профиль участника не найден');
    const version = publicationVersion(settings?.legal);
    const confirmed = Boolean(participant.publicationConsentAt && consentMatchesPublicationDocument(participant.publicationConsentVersion, version));
    return {
      choices: confirmed ? readPublicationConsent(participant.publicationConsent) : readPublicationConsent(null),
      currentVersion: version,
      confirmed,
      recordedAt: confirmed ? participant.publicationConsentAt : null,
      restrictions: confirmed ? participant.publicationRestrictions ?? '' : '',
      publicationPendingReview: Boolean(confirmed && participant.publicationRestrictions?.trim()),
      participantId,
      publicProfileEnabled: !participant.mergeAsSource && mayPublish(participant, 'identity', version),
    };
  }

  async updatePublicationConsent(request: AuthenticatedRequest, body: unknown) {
    const user = await this.getAuthenticatedUser(request);
    const participantId = this.requireParticipantId(user.participantId);
    const choices = validatePublicationConsent((body as { choices?: unknown } | null)?.choices);
    const suppliedRestrictions = (body as { restrictions?: unknown } | null)?.restrictions ?? '';
    if (typeof suppliedRestrictions !== 'string' || suppliedRestrictions.length > 4000) {
      throw new BadRequestException('Условия распространения должны быть текстом длиной до 4000 символов');
    }
    const restrictions = suppliedRestrictions.trim();
    const identityVisibility = (body as { identityVisibility?: unknown } | null)?.identityVisibility;
    const expectedVersion = (body as { expectedVersion?: unknown } | null)?.expectedVersion;
    const expectedPublicProfileEnabled = (body as { expectedPublicProfileEnabled?: unknown } | null)?.expectedPublicProfileEnabled;
    const expectedRecordedAt = (body as { expectedRecordedAt?: unknown } | null)?.expectedRecordedAt;
    const compareSnapshot = expectedPublicProfileEnabled !== undefined || expectedRecordedAt !== undefined;
    if (compareSnapshot && (typeof expectedPublicProfileEnabled !== 'boolean' || (expectedRecordedAt !== null && typeof expectedRecordedAt !== 'string')))
      throw new BadRequestException('Укажите актуальное состояние согласий');
    if ((identityVisibility === true || expectedVersion !== undefined) && typeof expectedVersion !== 'string')
      throw new BadRequestException('Укажите редакцию документа о публикации');
    if (identityVisibility !== undefined && (typeof identityVisibility !== 'boolean' || identityVisibility !== choices.identity))
      throw new BadRequestException('Изменение видимости должно соответствовать выбранному разрешению на публикацию ФИО');
    return this.prisma.$transaction(async tx => {
      // Publication and social writes share the active legal-document lock.
      // Profile linking/merging uses the same claim lock: a decision must never
      // be written to a historical participant which no longer owns this account.
      await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'participant-claim:'+participantId}))`;
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${user.id} FOR SHARE`;
      const account = await tx.user.findUnique({ where: { id: user.id }, select: { isActive: true, participantId: true } });
      if (!account?.isActive || account.participantId !== participantId)
        throw new ForbiddenException('Привязка профиля изменилась. Обновите личный кабинет.');
      const settings = await tx.siteSettings.findUnique({ where: { id: 'default' }, select: { legal: true } });
      const version = publicationVersion(settings?.legal);
      if (!version) throw new BadRequestException('Документ о публикации не утверждён организатором USD');
      if (expectedVersion !== undefined && expectedVersion !== version)
        throw new ConflictException('Документ о публикации изменился. Обновите согласия и повторите выбор.');
      await tx.$queryRaw`SELECT id FROM "Participant" WHERE id=${participantId} FOR UPDATE`;
      const person = await tx.participant.findUnique({ where: { id: participantId }, select: { id: true, birthDate: true, isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true, mergeAsSource: { select: { targetId: true } } } });
      if (!person || person.mergeAsSource) throw new NotFoundException('Профиль участника не найден');
      // A newer tab/organizer may change visibility between the UI's fresh GET
      // and the PATCH. Compare the effective snapshot with the row locked. Old
      // clients can still withdraw permissions without these optional fields.
      const currentRecordedAt = person.publicationConsentAt && consentMatchesPublicationDocument(person.publicationConsentVersion, version)
        ? person.publicationConsentAt.toISOString() : null;
      if (compareSnapshot && (expectedPublicProfileEnabled !== mayPublish(person, 'identity', version) || expectedRecordedAt !== currentRecordedAt))
        throw new ConflictException('Настройки видимости изменились. Обновите согласия и повторите выбор.');
      const recordedAt = new Date();
      // Explicit publication consent must be the participant's own adult act.
      // Under-age or unverified age requires a representative, not a self-check.
      // Revoking every optional permission must remain possible at any age.
      if (Object.values(choices).some(Boolean)) {
        if (!person.birthDate)
          throw new BadRequestException('Для отдельного согласия укажите дату рождения в личных данных профиля');
        const born=new Date(person.birthDate),now=new Date();
        const age=now.getUTCFullYear()-born.getUTCFullYear()-
          (now.getUTCMonth()<born.getUTCMonth()||
           (now.getUTCMonth()===born.getUTCMonth()&&now.getUTCDate()<born.getUTCDate())?1:0);
        if (!Number.isFinite(born.getTime())||age<18)
          throw new BadRequestException('Разрешение несовершеннолетнего оформляет законный представитель через организатора');
      }
      // Identity permission is the participant's single public-profile control.
      // Keep isPublic as a real server-side privacy gate, atomically synchronized
      // with the signed choice. Restrictions suspend all optional publication.
      // Existing/legacy full-choice saves must never silently open a raw-private
      // profile. The updated consent UI sends explicit identityVisibility=true
      // only for a deliberate opt-in; identity withdrawal/restrictions always close.
      const publicProfileEnabled = choices.identity === true && !restrictions && (mayPublish(person, 'identity', version) || identityVisibility === true);
      await tx.participant.update({
        where: { id: participantId },
        data: { isPublic: publicProfileEnabled, publicationConsent: choices, publicationConsentAt: recordedAt,
          publicationConsentVersion: version, publicationRestrictions: restrictions },
      });
      await tx.auditLog.create({
        data: { userId: user.id, action: 'PARTICIPANT_PUBLICATION_CONSENT',
          entity: 'Participant', entityId: participantId,
          metadata: { version, choices, restrictions, publicProfileEnabled, identityVisibility: identityVisibility ?? null, recordedAt: recordedAt.toISOString(), source: 'participant-profile' } },
      });
      return { participantId, publicProfileEnabled, choices, restrictions, currentVersion: version, confirmed: true, recordedAt, publicationPendingReview: Boolean(restrictions) };
    });
  }

  async updateMe(
    request: AuthenticatedRequest,
    body: {
      lastName?: string;
      firstName?: string;
      middleName?: string | null;
      birthDate?: string | null;
      city?: string | null;
      team?: string | null;
      phone?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    const participantId =
      this.requireParticipantId(
        user.participantId,
      );

    // Legacy clients may still close a profile. Opening requires explicit,
    // current publication consent, never a stale ordinary personal-data save.
    const validatedBody = { ...body, isPublic: body.isPublic === false ? false : undefined };
    if (Object.prototype.hasOwnProperty.call(body, 'team') && body.team !== undefined) {
      validatedBody.team = await this.validateTeam(body.team);
    }
    return this.updateParticipantInternal(
      participantId,
      validatedBody,
    );
  }

  // =========================================================
  // ADMIN CREATE PARTICIPANT
  // =========================================================

  async createParticipant(
    request: AuthenticatedRequest,
    body: {
      lastName: string;
      firstName: string;
      middleName?: string | null;
      birthDate?: string | null;
      city?: string | null;
      team?: string | null;
      phone?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    const actor = await this.requireAdmin(request);

    const lastName =
      this.requiredText(
        body.lastName,
        'Фамилия обязательна',
      );

    const firstName =
      this.requiredText(
        body.firstName,
        'Имя обязательно',
      );

    const created = await this.prisma.participant.create({
      data: {
        lastName,
        firstName,
        middleName:
          this.optionalText(body.middleName),
        birthDate:
          this.parseBirthDate(body.birthDate),
        city:
          this.optionalText(body.city),
        team:
          this.optionalText(body.team),
        phone:
          this.validatePhone(body.phone),
        photoUrl:
          this.optionalText(body.photoUrl),
        isPublic:
          body.isPublic ?? true,
      },
    });
    if (actor.role === 'ADMIN') return created;
    // Delegated profile management does not grant access to another person's contacts.
    const { phone: _phone, ...withoutContacts } = created;
    return withoutContacts;
  }

  // =========================================================
  // ADMIN UPDATE PARTICIPANT
  // =========================================================

  async updateParticipant(
  request: AuthenticatedRequest,
  id: string,
  body: {
    lastName?: string;
    firstName?: string;
    middleName?: string | null;
    birthDate?: string | null;
    city?: string | null;
    team?: string | null;
    phone?: string | null;
    photoUrl?: string | null;
    isPublic?: boolean;
  },
) {
  const user =
    await this.getAuthenticatedUser(request);

  // ADMIN может редактировать любого участника.
  if (user.role === 'ADMIN') {
    return this.updateParticipantInternal(
      id,
      body,
    );
  }


  // PARTICIPANT может редактировать только собственный профиль.
  if (
    user.role === 'PARTICIPANT' &&
    user.participantId !== id
  ) {
    throw new ForbiddenException(
      'Нет доступа к этому профилю',
    );
  }

  return this.updateParticipantInternal(
    id,
    user.role === 'PARTICIPANT' ? { ...body, isPublic: body.isPublic === false ? false : undefined } : body,
  );
}

  private async updateParticipantInternal(
    id: string,
    body: {
      lastName?: string;
      firstName?: string;
      middleName?: string | null;
      birthDate?: string | null;
      city?: string | null;
      team?: string | null;
      phone?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    await this.ensureParticipantExists(id);

    const data: {
      lastName?: string;
      firstName?: string;
      middleName?: string | null;
      birthDate?: Date | null;
      city?: string | null;
      team?: string | null;
      phone?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    } = {};

    if (body.lastName !== undefined) {
      data.lastName =
        this.requiredText(
          body.lastName,
          'Фамилия не может быть пустой',
        );
    }

    if (body.firstName !== undefined) {
      data.firstName =
        this.requiredText(
          body.firstName,
          'Имя не может быть пустым',
        );
    }

    if (body.middleName !== undefined) {
      data.middleName =
        this.optionalText(body.middleName);
    }

    if (body.birthDate !== undefined) {
      data.birthDate =
        this.parseBirthDate(body.birthDate);
    }

    if (body.city !== undefined) {
      data.city =
        this.optionalText(body.city);
    }

    if (body.team !== undefined) {
      data.team =
        this.optionalText(body.team);
    }

    if (body.phone !== undefined) {
      data.phone =
        this.validatePhone(body.phone);
    }

    if (body.photoUrl !== undefined) {
      data.photoUrl =
        this.optionalText(body.photoUrl);
    }

    if (body.isPublic !== undefined) {
      data.isPublic = body.isPublic;
    }

    const updated =
      await this.prisma.participant.update({
        where: {
          id,
        },
        data,
      });

    await this.prisma.user.updateMany({
      where: {
        participantId: id,
      },
      data: {
        name: `${updated.firstName} ${updated.lastName}`,
      },
    });

    return this.getPrivateParticipant(updated.id);
  }

  // =========================================================
  // ADMIN REMOVE PARTICIPANT
  // =========================================================

  async removeParticipant(
    request: AuthenticatedRequest,
    id: string,
  ) {
    await this.requireAdmin(request);

    await this.ensureParticipantExists(id);

    const registrationsCount =
      await this.prisma.registration.count({
        where: {
          participantId: id,
        },
      });

    if (registrationsCount > 0) {
      throw new ConflictException(
        'Нельзя удалить участника: у него есть регистрации на этапы',
      );
    }

    await this.prisma.$transaction([
      this.prisma.car.updateMany({
        where: {
          participantId: id,
        },
        data: {
          isActive: false,
        },
      }),

      this.prisma.participant.update({
        where: {
          id,
        },
        data: {
          isPublic: false,
        },
      }),
    ]);

    return {
      success: true,
      message: 'Участник деактивирован',
    };
  }

  // =========================================================
  // CURRENT PARTICIPANT CARS
  // =========================================================

  async findMyCars(
    request: AuthenticatedRequest,
    visibility: 'active' | 'hidden' = 'active',
  ) {
    const user = await this.getAuthenticatedUser(request);
    const participantId = this.requireParticipantId(user.participantId);

    // The private archive is scoped to the authenticated participant only.
    // Normal garage and registration requests continue to return active cars.
    if (visibility !== 'active' && visibility !== 'hidden') {
      throw new BadRequestException('Некорректная категория автомобилей');
    }
    return this.findCarsInternal(participantId, visibility === 'active');
  }

  async createMyCar(
    request: AuthenticatedRequest,
    body: {
      brand: string;
      model: string;
      registrationCountry: RegistrationCountry;
      registrationNumber: string;
      color?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    const participantId =
      this.requireParticipantId(
        user.participantId,
      );

    return this.createCarInternal(
      participantId,
      body,
    );
  }

  // =========================================================
  // ADMIN / CUSTOM ROLE CARS OF PARTICIPANT
  // =========================================================

  async findCars(
    request: AuthenticatedRequest,
    participantId: string,
  ) {
    await this.requireAdminOrCustomRole(request);

    // Operator car selections must never include archived vehicles.
    return this.findCarsInternal(participantId, true);
  }

  // =========================================================
  // ALL CARS FOR ADMIN / CUSTOM ROLE
  // =========================================================

  async findAllCars(
    request: AuthenticatedRequest,
    visibility: 'active' | 'hidden' = 'active',
  ) {
    const user = await this.requireAdminOrCustomRole(request);
    if (!['active', 'hidden'].includes(visibility)) {
      throw new BadRequestException('Некорректная категория автомобилей');
    }
    if (visibility === 'hidden' && user.role !== 'ADMIN') {
      throw new ForbiddenException('Скрытые автомобили доступны только администратору');
    }

    return this.prisma.car.findMany({
      where: { isActive: visibility === 'active' },

      orderBy: [
        {
          isActive: 'desc',
        },
        {
          brand: 'asc',
        },
        {
          model: 'asc',
        },
      ],

      select: {
        id: true,
        participantId: true,
        brand: true,
        model: true,
        registrationCountry: true,
        registrationNumber: true,
        color: true,
        photoUrl: true,
        isPublic: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,

        participant: {
          select: {
            id: true,
            lastName: true,
            firstName: true,
            middleName: true,
            team: true,
            city: true,
            photoUrl: true,
          },
        },

        configurations: {
              where: { isActive: true },
              orderBy: {
            updatedAt: 'desc',
          },
          select: {
            id: true,
            name: true,
            currentVersion: true,
            createdAt: true,
            updatedAt: true,

            versions: {
              orderBy: {
                version: 'desc',
              },
              take: 1,
              select: {
                id: true,
                version: true,
                vibrationIsolation: true,
                additionalDescription: true,
              },
            },
          },
        },
      },
    });
  }

  private async findCarsInternal(
    participantId: string,
    isActive: boolean,
  ) {
    await this.ensureParticipantExists(
      participantId,
    );

    const cars=await this.prisma.car.findMany({
      where: {
        participantId,
        isActive,
      },

      orderBy: [
        {
          isActive: 'desc',
        },
        {
          brand: 'asc',
        },
        {
          model: 'asc',
        },
      ],

      select: {
        id: true,
        participantId: true,
        brand: true,
        model: true,
        registrationCountry: true,
        registrationNumber: true,
        color: true,
        photoUrl: true,
        isPublic: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,

        configurations: {
              where: { isActive: true },
              orderBy: {
            updatedAt: 'desc',
          },
          select: {
            id: true,
            name: true,
            currentVersion: true,
            createdAt: true,
            updatedAt: true,

            versions: {
              orderBy: {
                version: 'desc',
              },
              take: 1,
              select: {
                id: true,
                version: true,
                vibrationIsolation: true,
                additionalDescription: true,
                // The member garage needs the latest equipment summary to show
                // direction readiness. Only return the minimal public fields.
                audioComponents: {
                  select: {
                    id: true,
                    brand: true,
                    model: true,
                    quantity: true,
                    type: true,
                    direction: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    return cars.map(car=>({...car,configurations:car.configurations.map(configuration=>({
      ...configuration,versions:configuration.versions.map(version=>({
        ...version,registrationEquipmentZones:filledEquipmentZones(version.audioComponents),
      })),
    }))}));
  }

  // =========================================================
  // ADMIN CREATE CAR
  // =========================================================

  async createCar(
    request: AuthenticatedRequest,
    participantId: string,
    body: {
      brand: string;
      model: string;
      registrationCountry: RegistrationCountry;
      registrationNumber: string;
      color?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    await this.requireAdmin(request);

    return this.createCarInternal(
      participantId,
      body,
    );
  }

  private async createCarInternal(
    participantId: string,
    body: {
      brand: string;
      model: string;
      registrationCountry: RegistrationCountry;
      registrationNumber: string;
      color?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
    },
  ) {
    await this.ensureParticipantExists(
      participantId,
    );

    const brand =
      this.requiredText(
        body.brand,
        'Марка автомобиля обязательна',
      );

    const model =
      this.requiredText(
        body.model,
        'Модель автомобиля обязательна',
      );

    // New cars must use the active, administratively managed vehicle catalog.
    // Return canonical display spelling instead of trusting arbitrary text.
    const settings = await this.prisma.siteSettings.findUnique({
      where: { id: 'default' }, select: { catalogs: true },
    });
    const selectedVehicle = assertVehicleCatalogSelection(settings?.catalogs,brand,model);

    const registrationNumber =
      this.requiredText(
        body.registrationNumber,
        'Госномер автомобиля обязателен',
      );

    const registrationCountry =
      body.registrationCountry;

    if (!registrationCountry) {
      throw new BadRequestException(
        'Страна регистрации автомобиля обязательна',
      );
    }

    const normalizedRegistrationNumber =
      this.validateRegistrationNumber(
        registrationCountry,
        registrationNumber,
      );

    return this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${plateAdvisoryKey(registrationCountry,normalizedRegistrationNumber)}))`;
      await this.ensurePlateUnique(registrationCountry,normalizedRegistrationNumber,undefined,tx);
      return tx.car.create({
      data: {
        participantId,
        brand: selectedVehicle.brand,
        model: selectedVehicle.model,
        registrationCountry,
        registrationNumber:
          normalizedRegistrationNumber,
        color:
          this.optionalText(body.color),
        photoUrl:
          this.optionalText(body.photoUrl),
        isPublic:
          body.isPublic ?? true,
      },

      select: {
        id: true,
        participantId: true,
        brand: true,
        model: true,
        registrationCountry: true,
        registrationNumber: true,
        color: true,
        photoUrl: true,
        isPublic: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
      });
    });
  }

  // =========================================================
  // PUBLIC CAR
  // =========================================================

  async findCar(id: string) {
    const car =
      await this.prisma.car.findUnique({
        where: {
          id,
        },
        select: {
          id: true,
          brand: true,
          model: true,
          registrationCountry: true,
          color: true,
          photoUrl: true,
          isPublic: true,
          isActive: true,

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
              publicationConsent: true,
              publicationConsentAt: true,
              publicationConsentVersion: true,
          publicationRestrictions: true,
            },
          },

          configurations: {
              where: { isActive: true },
              orderBy: {
              updatedAt: 'desc',
            },
            select: {
              id: true,
              name: true,
              currentVersion: true,
              createdAt: true,
              updatedAt: true,

              versions: {
                orderBy: {
                  version: 'desc',
                },
                take: 1,
                select: {
                  id: true,
                  version: true,
                  vibrationIsolation: true,
                  additionalDescription: true,

                  headUnits: {
                    select: {
                      id: true,
                      brand: true,
                      model: true,
                      direction: true,
                    },
                  },

                  audioComponents: {
                    select: {
                      id: true,
                      brand: true,
                      model: true,
                      quantity: true,
                      type: true,
                      direction: true,
                    },
                  },

                  amplifiers: {
                    select: {
                      id: true,
                      brand: true,
                      model: true,
                      quantity: true,
                      direction: true,

                      componentLinks: {
                        select: {
                          quantity: true,

                          component: {
                            select: {
                              id: true,
                              brand: true,
                              model: true,
                              quantity: true,
                              type: true,
                              direction: true,
                            },
                          },
                        },
                      },
                    },
                  },

                  batteries: {
                    select: {
                      id: true,
                      brand: true,
                      model: true,
                      quantity: true,
                    },
                  },

                  generators: {
                    select: {
                      id: true,
                      brand: true,
                      model: true,
                      quantity: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

    const version = await this.activePublicationVersion();
    if (!car || !car.isActive || !car.isPublic ||
        !mayPublish(car.participant, 'identity', version) ||
        !mayPublish(car.participant, 'car', version)) {
      throw new NotFoundException('Автомобиль не найден');
    }
    const { publicationConsent: _c, publicationConsentAt: _at,
      publicationConsentVersion: _v, publicationRestrictions: _restrictions, ...owner } = car.participant;
    return {
      ...car,
      photoUrl: mayPublish(car.participant, 'carPhoto', version) ? car.photoUrl : null,
      participant: {
        ...owner,
        city: mayPublish(car.participant, 'city', version) ? owner.city : null,
        team: mayPublish(car.participant, 'team', version) ? owner.team : null,
        photoUrl: mayPublish(car.participant, 'profilePhoto', version) ? owner.photoUrl : null,
      },
    };
  }

  // =========================================================
  // UPDATE CAR
  // =========================================================

  async updateCar(
    request: AuthenticatedRequest,
    id: string,
    body: {
      brand?: string;
      model?: string;
      registrationCountry?: RegistrationCountry;
      registrationNumber?: string;
      color?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
      isActive?: boolean;
    },
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    const car =
      await this.ensureCarExists(id);

    const isAdmin =
      user.role === 'ADMIN';

    if (
      !isAdmin &&
      car.participantId !==
        user.participantId
    ) {
      throw new ForbiddenException(
        'Нет доступа к этому автомобилю',
      );
    }

    const data: {
      brand?: string;
      model?: string;
      registrationCountry?: RegistrationCountry;
      registrationNumber?: string;
      color?: string | null;
      photoUrl?: string | null;
      isPublic?: boolean;
      isActive?: boolean;
    } = {};

    if (body.brand !== undefined) {
      data.brand =
        this.requiredText(
          body.brand,
          'Марка автомобиля не может быть пустой',
        );
    }

    if (body.model !== undefined) {
      data.model =
        this.requiredText(
          body.model,
          'Модель автомобиля не может быть пустой',
        );
    }

    if (body.brand !== undefined || body.model !== undefined) {
      const settings = await this.prisma.siteSettings.findUnique({
        where: { id: 'default' }, select: { catalogs: true },
      });
      // Existing historic cars may remain unchanged. A modified make/model
      // pair must resolve to a currently active catalog entry on the server.
      const selectedVehicle = assertVehicleCatalogSelection(
        settings?.catalogs,
        data.brand ?? car.brand,
        data.model ?? car.model,
        { brand: car.brand, model: car.model },
      );
      data.brand = selectedVehicle.brand;
      data.model = selectedVehicle.model;
    }

    const countryChanged =
      body.registrationCountry !== undefined;

    const numberChanged =
      body.registrationNumber !== undefined;

    if (
      countryChanged ||
      numberChanged
    ) {
      const finalCountry =
        body.registrationCountry ??
        car.registrationCountry;

      const finalNumber =
        body.registrationNumber ??
        car.registrationNumber;

      const requiredNumber =
        this.requiredText(
          finalNumber,
          'Госномер автомобиля не может быть пустым',
        );

      data.registrationCountry =
        finalCountry;

      data.registrationNumber =
        this.validateRegistrationNumber(
          finalCountry,
          requiredNumber,
        );
      // Check the latest car state while holding the same lock as car creation.
    }

    if (body.color !== undefined) {
      data.color =
        this.optionalText(body.color);
    }

    if (body.photoUrl !== undefined) {
      data.photoUrl =
        this.optionalText(body.photoUrl);
    }

    if (body.isPublic !== undefined) {
      data.isPublic = body.isPublic;
    }

    if (body.isActive !== undefined) {
      // ADMIN may archive any permitted historical car; a participant may
      // archive or restore only a car they own (ownership checked above).
      if (body.isActive === false) {
        // Historical registrations remain ACTIVE for their published results.
        // Only a registration for today's or a future published stage blocks
        // hiding. The stage day is interpreted in USD's UTC+05:00 timezone.
        const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Yekaterinburg', year: 'numeric',
          month: '2-digit', day: '2-digit',
        }).formatToParts(new Date()).map(part => [part.type, part.value]));
        const competitionDayStart = new Date(
          `${todayParts.year}-${todayParts.month}-${todayParts.day}T00:00:00+05:00`,
        );
        const activeRegistrations = await this.prisma.registration.count({
          where: {
            carId: id,
            status: 'ACTIVE',
            stage: {
              isDeleted: false,
              status: 'PUBLISHED',
              date: { gte: competitionDayStart },
            },
          },
        });

        if (activeRegistrations > 0) {
          throw new ConflictException(
            'Нельзя деактивировать автомобиль: он участвует в активной регистрации',
          );
        }
      }

      data.isActive = body.isActive;
      // A hidden car must never become public merely because it was published
      // previously. Restoring it does NOT automatically republish its details.
      if (body.isActive === false) data.isPublic = false;
    }

    const save=async(db:PrismaService|Prisma.TransactionClient)=>db.car.update({
      where: {
        id,
      },
      data,

      select: {
        id: true,
        participantId: true,
        brand: true,
        model: true,
        registrationCountry: true,
        registrationNumber: true,
        color: true,
        photoUrl: true,
        isPublic: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,

        configurations: {
              where: { isActive: true },
              orderBy: {
            updatedAt: 'desc',
          },
          select: {
            id: true,
            name: true,
            currentVersion: true,
            createdAt: true,
            updatedAt: true,

            versions: {
              orderBy: {
                version: 'desc',
              },
              take: 1,
              select: {
                id: true,
                version: true,
                vibrationIsolation: true,
                additionalDescription: true,
              },
            },
          },
        },
      },
    });
    if(countryChanged||numberChanged){
      return this.prisma.$transaction(async tx=>{
        // Serialize two edits of the same car before resolving its current
        // plate. This also prevents two simultaneous edits overwriting one
        // another's country/number and bypassing the uniqueness check.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'vehicle-car:'+id}))`;
        const current=await tx.car.findUnique({
          where:{id},
          select:{participantId:true,registrationCountry:true,registrationNumber:true},
        });
        if(!current)throw new NotFoundException('Автомобиль не найден');
        if(!isAdmin&&current.participantId!==user.participantId)
          throw new ForbiddenException('Нет доступа к этому автомобилю');
        const country=body.registrationCountry??current.registrationCountry;
        const number=this.validateRegistrationNumber(
          country,this.requiredText(body.registrationNumber??current.registrationNumber,'Госномер автомобиля не может быть пустым')
        );
        data.registrationCountry=country;
        data.registrationNumber=number;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${plateAdvisoryKey(country,number)}))`;
        await this.ensurePlateUnique(country,number,id,tx);
        return save(tx);
      });
    }
    return save(this.prisma);
  }

  // =========================================================
  // REMOVE CAR
  // =========================================================

  async removeCar(
    request: AuthenticatedRequest,
    id: string,
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    const car =
      await this.ensureCarExists(id);

    const isAdmin =
      user.role === 'ADMIN';

    if (
      !isAdmin &&
      car.participantId !==
        user.participantId
    ) {
      throw new ForbiddenException(
        'Нет доступа к этому автомобилю',
      );
    }

    const registrationsCount =
      await this.prisma.registration.count({
        where: {
          carId: id,
        },
      });

    if (registrationsCount > 0) {
      throw new ConflictException(
        'Нельзя удалить автомобиль: он использовался в регистрациях',
      );
    }

    await this.prisma.car.update({
      where: {
        id,
      },
      data: {
        isActive: false,
      },
    });

    return {
      success: true,
      message: 'Автомобиль деактивирован',
    };
  }

  // =========================================================
  // PRIVATE PARTICIPANT
  // =========================================================

  private async getPrivateParticipant(
    id: string,
  ) {
    const participant =
      await this.prisma.participant.findUnique({
        where: {
          id,
        },
        select: {
          id: true,
          lastName: true,
          firstName: true,
          middleName: true,
          team: true,
          phone: true,
          photoUrl: true,
          birthDate: true,
          city: true,
          isPublic: true,

          user: {
            select: {
              id: true,
              email: true,
              role: true,
            },
          },

          cars: {
            where: {
              isActive: true,
            },
            orderBy: [
              {
                brand: 'asc',
              },
              {
                model: 'asc',
              },
            ],
          },
        },
      });

    if (!participant) {
      throw new NotFoundException(
        'Участник не найден',
      );
    }

    return participant;
  }

  // =========================================================
  // AUTHORIZATION
  // =========================================================

  private async getAuthenticatedUser(
    request: AuthenticatedRequest,
  ) {
    const userId =
      request.user?.sub;

    if (!userId) {
      throw new UnauthorizedException(
        'Пользователь не определён',
      );
    }

    const user =
      await this.prisma.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
          participantId: true,
          customRoleId: true,
          sportAuthorityMode:true,
        },
      });

    if (!user) {
      throw new UnauthorizedException(
        'Пользователь не найден',
      );
    }

    if (!user.isActive) {
      throw new ForbiddenException(
        'Пользователь деактивирован',
      );
    }

    return {...user,...sessionAuthority(user)};
  }

  private async requireAdmin(
    request: AuthenticatedRequest,
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    if (user.role !== 'ADMIN' && !user.customRoleId) {
      throw new ForbiddenException(
        'Недостаточно прав для выполнения операции',
      );
    }

    return user;
  }

  private async requireAdminOrCustomRole(
    request: AuthenticatedRequest,
  ) {
    const user =
      await this.getAuthenticatedUser(request);

    if (
      user.role !== 'ADMIN' &&
      !user.customRoleId
    ) {
      throw new ForbiddenException(
        'Требуются права администратора или назначенная операционная роль',
      );
    }

    return user;
  }

  // =========================================================
  // VALIDATION / HELPERS
  // =========================================================

  private requireParticipantId(
    participantId: string | null,
  ) {
    if (!participantId) {
      throw new NotFoundException(
        'Профиль участника ещё не создан',
      );
    }

    return participantId;
  }

  private requiredText(
    value: string | null | undefined,
    message: string,
  ) {
    const result =
      value?.trim();

    if (!result) {
      throw new BadRequestException(
        message,
      );
    }

    return result;
  }

  private optionalText(
    value:
      | string
      | null
      | undefined,
  ) {
    const result =
      value?.trim();

    return result || null;
  }

  private parseBirthDate(
    value:
      | string
      | null
      | undefined,
  ) {
    if (
      value === undefined ||
      value === null ||
      value.trim() === ''
    ) {
      return null;
    }

    const date =
      new Date(value);

    if (
      Number.isNaN(
        date.getTime(),
      )
    ) {
      throw new BadRequestException(
        'Некорректная дата рождения',
      );
    }

    return date;
  }

  private async ensureParticipantExists(
    id: string,
  ) {
    const participant =
      await this.prisma.participant.findUnique({
        where: { id },
        include: { mergeAsSource: { select: { targetId: true } } },
      });

    if (participant?.mergeAsSource) throw new ConflictException('Профиль объединён. Используйте основной профиль.');
    if (!participant) {
      throw new NotFoundException(
        'Участник не найден',
      );
    }

    return participant;
  }

  private async ensureCarExists(
    id: string,
  ) {
    const car =
      await this.prisma.car.findUnique({
        where: {
          id,
        },
      });

    if (!car) {
      throw new NotFoundException(
        'Автомобиль не найден',
      );
    }

    return car;
  }
}
