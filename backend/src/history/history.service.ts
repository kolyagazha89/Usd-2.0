import { russianRegistrationWhere, russianRegistrationClassWhere, russianResultWhere } from '../common/sporting-scope';
import { readRussianRecordIds } from '../common/sporting-projection-scope';
import {Prisma} from '../generated/prisma/client';
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { redactArchivedRegistration } from '../participants/car-visibility';

@Injectable()
export class HistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async getAuditLogs(options: { limit?: number; action?: string; entity?: string; entityId?: string }) {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    return this.prisma.auditLog.findMany({
      where: {
        ...(options.action ? { action: options.action } : {}),
        ...(options.entity ? { entity: options.entity } : {}),
        ...(options.entityId ? { entityId: options.entityId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        action: true,
        entity: true,
        entityId: true,
        metadata: true,
        ipAddress: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            role: true,
          },
        },
      },
    });
  }

  async getParticipantHistory(participantId: string, role: 'ADMIN' | 'PARTICIPANT') {
    const participant = await this.prisma.participant.findUnique({
      where: { id: participantId },
      select: {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        team: true,
        city: true,
        photoUrl: true,
        isPublic: true,
        cars: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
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
    });

    if (!participant) {
      throw new NotFoundException('Участник не найден');
    }

    const registrations = await this.prisma.registration.findMany({
      where: { participantId, ...russianRegistrationWhere() },
      select: {
        id: true,
        participantNumber: true,
        status: true,
        registeredAt: true,
        source: true,
        configurationVersionId: true,
        configurationSnapshot: true,
        stage: {
          select: {
            id: true,
            stageNumber: true,
            name: true,
            city: true,
            date: true,
            season: {
              select: {
                id: true,
                name: true,
                year: true,
              },
            },
          },
        },
        car: {
          select: {
            id: true,
            brand: true,
            model: true,
            registrationCountry: true,
            ...(role === 'ADMIN' ? { registrationNumber: true } : {}),
            color: true,
            photoUrl: true,
            isActive: true,
          },
        },
        classes: {
          where:russianRegistrationClassWhere(),
          select: {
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
        inspection: {
          select: {
            id: true,
            status: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        results: {
          where:russianResultWhere(),
          select: {
            id: true,
            value: true,
            unit: true,
            place: true,
            notes: true,
            isBest: true,
            createdAt: true,
            registrationClass: {
              select: {
                id: true,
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
          orderBy: [
            { registrationClassId: 'asc' },
            { createdAt: 'asc' },
          ],
        },
      },
      orderBy: { registeredAt: 'desc' },
    });

    const records = await this.prisma.$transaction(async tx=>{
      const ids=await readRussianRecordIds(tx,{participantId});
      return tx.record.findMany({
      where: { participantId,id:{in:ids} },
      select: {
        id: true,
        value: true,
        unit: true,
        achievedAt: true,
        isCurrent: true,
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
        stage: {
          select: {
            id: true,
            stageNumber: true,
            name: true,
            city: true,
            date: true,
            season: {
              select: {
                id: true,
                name: true,
                year: true,
              },
            },
          },
        },
        result: {
          select: {
            id: true,
            value: true,
            unit: true,
            place: true,
            createdAt: true,
          },
        },
      },
      orderBy: [
        { achievedAt: 'desc' },
        { value: 'desc' },
      ],
      });
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});

    const currentRecords = records.filter(
      (record) => record.isCurrent,
    );

    return {
      participant,
      cars: participant.cars,
      registrations: registrations.map(entry => {
        const row = redactArchivedRegistration(entry);
        const snapshot = row.configurationSnapshot;
        if (row.source !== 'ON_SITE' || !snapshot || typeof snapshot !== 'object' ||
            Array.isArray(snapshot) || snapshot.configurationPending !== true ||
            snapshot.additionalDescription !== 'USD_ON_SITE_DRAFT_PENDING') return row;
        // The legacy technical FK is not proof of equipment on the day. Keep
        // the stored record intact and return later documentation separately.
        return { ...row, configurationVersionId: null, configurationSnapshot: {
          configurationPending: true, entryEquipmentNotProvided: true,
          ...(snapshot.postStageCompletion ? {postStageCompletion: snapshot.postStageCompletion} : {}),
        }};
      }),
      records,
      currentRecords,
      statistics: {
        registrationsCount: registrations.length,
        recordsCount: records.length,
        currentRecordsCount: currentRecords.length,
      },
    };
  }
}
