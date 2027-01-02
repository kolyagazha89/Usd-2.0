import {isBassRaceClass} from '../common/bassrace-class';
import {freshInspectionEvidence,inspectionConflict,inspectionTransactionConflict,setInspectionLockTimeout,lockInspectionClassTarget} from '../common/inspection-concurrency';
import {assertFreshRawStageMutationAllowed,lockRawMutationStages} from '../entry-fees/entry-fee-mutation-guard';
import { russianStageWhere } from '../common/sporting-scope';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { parseBassRaceText, type BassRaceTextRow } from './bassrace-text-parser';
import {readSignedVenueBanSnapshot} from '../stages/venue-disqualification-snapshot';

type PreviewRow = BassRaceTextRow & {
  classId: string | null;
  previousClassId: string | null;
  previousClassName: string | null;
  registrationId: string | null;
  registrationClassId: string | null;
  resultRegistrationClassId: string | null;
  numberId: string | null;
  participant: string | null;
  status: 'READY' | 'ALREADY_IMPORTED' | 'BLOCKED';
  issue: string | null;
};

type ClassUpdate = { id: string; data: { classId: string } | { numberId: string } };

type Preview = {
  stageId: string;
  previewHash: string;
  rows: PreviewRow[];
  classUpdates: ClassUpdate[];
  errors: string[];
  readyCount: number;
  alreadyCount: number;
  classChangeCount: number;
  canCommit: boolean;
};

const markPattern = (mark: number) => new RegExp('(?:^|\\D)' + String(mark).replace('.', '[.,]') + '(?:\\D|$)');

@Injectable()
export class BassRaceTextImportService {
  constructor(private readonly prisma: PrismaService) {}

  private async snapshot(tx: Prisma.TransactionClient, stageId: string, text: string): Promise<Preview> {
    const venue=process.env.USD_VENUE_LAN_MODE==='true';
    // The local stage status remains PUBLISHED until the central return.
    // Only the pinned active stage may accept a final protocol, never an archive.
    if(venue&&(!process.env.VENUE_STAGE_ID||stageId!==process.env.VENUE_STAGE_ID))throw new ForbiddenException('Импорт BassRace разрешён только на активный этап офлайн-сервера');
    let parsed: BassRaceTextRow[];
    try {
      parsed = parseBassRaceText(text);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Неверный формат протокола BassRace');
    }

    const stage = await tx.stage.findUnique({
      where: { id: stageId,AND:[russianStageWhere()] },
      select: { id: true, seasonId: true, status: true, isDeleted: true },
    });
    if (!stage || stage.isDeleted) throw new NotFoundException('Этап не найден');
    if (venue?stage.status!=='PUBLISHED':stage.status!=='COMPLETED') {
      throw new ConflictException('Импорт BassRace доступен после завершения этапа (статус «Завершён»).');
    }

    const [stageClasses, registrations, disqualifications] = await Promise.all([
      tx.stageClass.findMany({
        where: { stageId },
        select: { classId: true, isActive: true, class: { select: { id: true, name: true, code: true, direction: { select: { name: true } } } } },
      }),
      tx.registration.findMany({
        where: { stageId, status: 'ACTIVE' },
        select: {
          id: true, stageId: true, participantId: true,
          participant: { select: { firstName: true, lastName: true, middleName: true } },
          stageInspection: { select: { status: true } },
          inspection: { select: { status: true } },
          classes: {
            select: {
              id: true, classId: true, registrationId: true, numberId: true,
              number: { select: { id: true, registrationId: true, stageId: true, number: true } },
              inspection: { select: { status: true } },
              results: { select: { id: true, registrationId: true, registrationClassId: true, place: true, value: true, isHistorical: true } },
            },
          },
        },
      }),
      venue?readSignedVenueBanSnapshot(tx,stageId,stage.seasonId):tx.disqualification.findMany({
        where: {
          status: 'ACTIVE',
          OR: [{ scope: 'FORMAT' }, { scope: 'SEASON', seasonId: stage.seasonId }, { scope: 'STAGE', stageId }],
        },
        select: { participantId: true },
      }),
    ]);

    const blockedParticipants = new Set(disqualifications.map(item => item.participantId));
    const errors: string[] = [];
    const bassClasses = new Map(stageClasses.filter(item => isBassRaceClass(item.class)).map(item => [item.classId, item]));
    const numberCounts = new Map<number, number>();
    for (const entry of parsed) numberCounts.set(entry.number, (numberCounts.get(entry.number) ?? 0) + 1);
    const rows: PreviewRow[] = parsed.map(entry => {
      const targets = [...bassClasses.values()].filter(item =>
        markPattern(entry.classMark).test(item.class.name) || markPattern(entry.classMark).test(item.class.code),
      );
      const stageClass = targets.length === 1 ? targets[0] : null;
      // The sticker is unique within the stage; a BassRace entry can share
      // its primary sticker with other disciplines. Never move those rows.
      const matches = stageClass
        ? registrations.flatMap(registration => registration.classes
          .filter(cls => bassClasses.has(cls.classId) && cls.number?.number === entry.number)
          .map(cls => ({ registration, cls })))
        : [];
      const matching = matches.length === 1 ? matches[0] : null;
      const previousClass = matching && stageClass && matching.cls.classId !== stageClass.classId
        ? bassClasses.get(matching.cls.classId) : null;
      const participant = matching
        ? [matching.registration.participant.lastName, matching.registration.participant.firstName, matching.registration.participant.middleName].filter(Boolean).join(' ')
        : null;
      let issue: string | null = null;
      let status: PreviewRow['status'] = 'READY';

      if ((numberCounts.get(entry.number) ?? 0) > 1) issue = 'Один номер указан в нескольких классах протокола BassRace';
      else if (targets.length > 1) issue = 'Неоднозначный класс BassRace ' + entry.classMark;
      else if (!stageClass) issue = 'Класс BassRace ' + entry.classMark + ' отсутствует на этапе';
      else if (!stageClass.isActive) issue = 'Класс BassRace ' + entry.classMark + ' отключён';
      else if (matches.length !== 1) issue = matches.length ? 'Неоднозначный стартовый номер BassRace' : 'Номер не найден среди регистраций BassRace';
      // Individual foreign keys do not prove the sporting lineage. The
      // sticker, class and every existing result must belong to this exact
      // registration and stage (the stage above is already scoped to RU).
      else if (matching!.registration.stageId !== stage.id
        || matching!.cls.registrationId !== matching!.registration.id
        || !matching!.cls.numberId || matching!.cls.number?.id !== matching!.cls.numberId
        || matching!.cls.number.registrationId !== matching!.registration.id
        || matching!.cls.number.stageId !== stage.id
        || matching!.cls.results.some(result => result.registrationId !== matching!.registration.id
          || result.registrationClassId !== matching!.cls.id)) {
        issue = 'Нарушена связь спортивного номера, регистрации или результата. Требуется проверка в админке';
      }
      else if (blockedParticipants.has(matching!.registration.participantId)) issue = 'Участник дисквалифицирован';
      else if ((matching!.registration.stageInspection ?? matching!.registration.inspection)?.status !== 'PASSED') issue = 'Нет успешной общей инспекции';
      else if (matching!.cls.inspection && matching!.cls.inspection.status !== 'PASSED') issue = 'Инспекция класса BassRace не пройдена';
      else if (previousClass && matching!.cls.results.length) issue = 'В исходном классе уже существует результат. Исправьте его отдельно в админке';
      else if (matching!.cls.results.length > 1) issue = 'Несколько существующих результатов';
      else if (matching!.cls.results.length === 1) {
        const existing = matching!.cls.results[0];
        if (!existing.isHistorical && Number(existing.value) === entry.value && existing.place === entry.place) {
          status = 'ALREADY_IMPORTED';
        } else {
          issue = 'Результат уже существует и отличается. Исправьте его отдельно в админке';
        }
      }
      if (issue) {
        errors.push('Строка ' + entry.line + ': ' + issue);
        status = 'BLOCKED';
      }
      return {
        ...entry,
        classId: stageClass?.classId ?? null,
        previousClassId: previousClass?.classId ?? null,
        previousClassName: previousClass?.class.name ?? null,
        registrationId: matching?.registration.id ?? null,
        registrationClassId: matching?.cls.id ?? null,
        resultRegistrationClassId: matching?.cls.id ?? null,
        numberId: matching?.cls.numberId ?? null,
        participant,
        status,
        issue,
      };
    });

    // Two different stickers of the same registration must not converge
    // on one class (unique registrationId/classId in the database).
    const targetCounts = new Map<string, number>();
    for (const row of rows) {
      if (row.registrationId && row.classId) {
        const key = row.registrationId + ':' + row.classId;
        targetCounts.set(key, (targetCounts.get(key) ?? 0) + 1);
      }
    }
    for (const row of rows) {
      if (row.status !== 'BLOCKED' && (targetCounts.get(row.registrationId + ':' + row.classId) ?? 0) > 1) {
        row.issue = 'Несколько номеров одной регистрации претендуют на один итоговый класс';
        row.status = 'BLOCKED';
        errors.push('Строка ' + row.line + ': ' + row.issue);
      }
    }

    // Validate the final assignment, not each intermediate assignment. An
    // occupied target is legal only when its current sticker also moves
    // in this same confirmed protocol. Propagate blocked dependencies.
    const keyOf = (registrationId: string | null, classId: string | null) => registrationId + ':' + classId;
    const occupied = new Map(registrations.flatMap(registration => registration.classes.map(cls =>
      [keyOf(registration.id, cls.classId), cls.id] as const,
    )));
    const byEntry = new Map(rows.filter(row => row.registrationClassId !== null).map(row => [row.registrationClassId, row]));
    let changed = true;
    while (changed) {
      changed = false;
      for (const row of rows) {
        if (row.status !== 'READY' || !row.previousClassId) continue;
        const occupantId = occupied.get(keyOf(row.registrationId, row.classId));
        if (!occupantId) continue;
        const occupant = byEntry.get(occupantId);
        if (occupant?.status === 'READY' && occupant.previousClassId) continue;
        row.issue = 'Итоговый класс уже занят другим номером этой регистрации, который не переносится по протоколу';
        row.status = 'BLOCKED';
        errors.push('Строка ' + row.line + ': ' + row.issue);
        changed = true;
      }
    }

    const classUpdates: ClassUpdate[] = [];
    if (!errors.length) {
      const pending = rows.filter(row => row.status === 'READY' && row.previousClassId !== null);
      // A chain ending at a free class can be applied backwards, keeping
      // the original entry and its inspection. The unique constraint is
      // enforced at every individual UPDATE.
      while (pending.length) {
        const freeIndex = pending.findIndex(row => !occupied.has(keyOf(row.registrationId, row.classId)));
        if (freeIndex < 0) break;
        const [row] = pending.splice(freeIndex, 1);
        classUpdates.push({ id: row.registrationClassId!, data: { classId: row.classId! } });
        occupied.delete(keyOf(row.registrationId, row.previousClassId));
        occupied.set(keyOf(row.registrationId, row.classId), row.registrationClassId!);
      }
      // With unique final targets, the remainder consists solely of cycles.
      // Keep each class row (and its class-specific inspection) intact and
      // rotate its existing sticker FK instead of violating class uniqueness.
      // numberId is not unique: the same primary sticker can serve SPL too.
      for (const row of pending) {
        const targetId = occupied.get(keyOf(row.registrationId, row.classId));
        if (!targetId || !row.numberId) throw new ConflictException('Невозможно безопасно обменять номера BassRace');
        classUpdates.push({ id: targetId, data: { numberId: row.numberId } });
        row.resultRegistrationClassId = targetId;
      }
    }

    const previewHash = createHash('sha256').update(JSON.stringify({ stageId, text, rows, classUpdates })).digest('hex');
    return {
      stageId, previewHash, rows, errors, classUpdates,
      readyCount: rows.filter(row => row.status === 'READY').length,
      alreadyCount: rows.filter(row => row.status === 'ALREADY_IMPORTED').length,
      classChangeCount: rows.filter(row => row.status === 'READY' && row.previousClassId !== null).length,
      canCommit: errors.length === 0,
    };
  }

  async preview(stageId: string, text: string) {
    if (!stageId || typeof text !== 'string') throw new BadRequestException('Укажите этап и текст протокола');
    return this.snapshot(this.prisma, stageId, text);
  }

  async commit(stageId: string, text: string, previewHash: string, request: AuthenticatedRequest) {
    if (request.user.role !== 'ADMIN') throw new ForbiddenException('Импорт BassRace доступен только ADMIN');
    if (!/^[0-9a-f]{64}$/i.test(previewHash ?? '')) throw new BadRequestException('Сначала проверьте текст протокола');

    return this.prisma.$transaction(async tx => {
      await setInspectionLockTimeout(tx);
      // Serializes concurrent imports of the same stage, then rechecks all registrations/results.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bassrace-import:' + stageId}))`;
      await lockRawMutationStages(tx,[stageId]);
      const preview = await this.snapshot(tx, stageId, text);
      if (preview.previewHash !== previewHash) {
        throw new ConflictException('Данные изменились после предварительной проверки. Проверьте протокол заново.');
      }
      if (!preview.canCommit) throw new ConflictException('Протокол содержит ошибки. Ничего не импортировано.');
      // Same BassRace -> stage -> sorted registration ordering as inspection.
      // A Serializable snapshot acquired before a mutex wait can be stale.
      // Rebuild the exact preview independently under these held mutexes, before writes.
      const matchedRows=preview.rows.filter(r=>r.status==='READY'||r.status==='ALREADY_IMPORTED');
      const targetIds=[...new Set(matchedRows.map(r=>r.registrationId!))].sort();
      for(const registrationId of targetIds){
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${registrationId}))`;
        // Protect actual registration/stage/season attribution against raw
        // topology changes, not just writers honoring the advisory locks.
        const locked=await tx.$queryRaw<{id:string}[]>`SELECT r.id FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE r.id=${registrationId} AND st.id=${stageId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR SHARE OF r,st,se`;
        if(locked.length!==1||locked[0].id!==registrationId)throw inspectionConflict();
      }
      // Cycles can exchange sticker FKs only between classes already proved
      // to belong to the same registration. Lock every matched class and its
      // current number before obtaining independent fresh evidence.
      for(const row of [...matchedRows].sort((a,b)=>a.registrationClassId!.localeCompare(b.registrationClassId!))){
        // FOR UPDATE even on results-only imports: new Result inserts and
        // raw reparenting to this class need its FK KEY SHARE lock. Existing
        // Result rows are separately locked because changing their direct
        // registrationId does not need to touch the original class FK.
        await lockInspectionClassTarget(tx,row.registrationClassId!,row.registrationId!,stageId,true);
        const existing=await tx.$queryRaw<{id:string;registrationId:string;registrationClassId:string;place:number|null;value:unknown;isHistorical:boolean}[]>`SELECT id,"registrationId","registrationClassId",place,value,"isHistorical" FROM "Result" WHERE "registrationClassId"=${row.registrationClassId!} FOR SHARE`;
        if(row.status==='READY'?existing.length!==0:existing.length!==1
          ||existing[0].registrationId!==row.registrationId
          ||existing[0].registrationClassId!==row.registrationClassId
          ||existing[0].isHistorical||Number(existing[0].value)!==row.value||existing[0].place!==row.place)throw inspectionConflict();
      }
      if(targetIds.length){
        const fresh=await freshInspectionEvidence(this.prisma,current=>this.snapshot(current,stageId,text));
        if(!fresh.canCommit||fresh.previewHash!==preview.previewHash)throw inspectionConflict();
      }


      if(preview.classUpdates.length)await assertFreshRawStageMutationAllowed(this.prisma,tx,stageId);
      // Apply the complete assignment before writing any result.
      for (const update of preview.classUpdates) {
        await tx.registrationClass.update({ where: { id: update.id }, data: update.data });
      }
      for (const row of preview.rows) {
        if (row.status !== 'READY') continue;
        // No place recalculation: this is the authoritative order printed by the measuring program.
        await tx.result.create({
          data: {
            registrationId: row.registrationId!,
            registrationClassId: row.resultRegistrationClassId!,
            value: row.value,
            unit: 'DB',
            place: row.place,
            isBest: false,
            isHistorical: false,
            verificationStatus: 'NOT_REQUIRED',
            createdByUserId: request.user.sub,
            notes: 'Импорт BassRace из протокола замера',
          },
        });
      }
      if (preview.readyCount > 0) {
        await tx.auditLog.create({
          data: {
            userId: request.user.sub,
            action: 'BASSRACE_TEXT_RESULTS_IMPORTED',
            entity: 'Stage',
            entityId: stageId,
            ipAddress: request.ip,
            metadata: {
              imported: preview.readyCount, unchanged: preview.alreadyCount,
              sourceSha256: createHash('sha256').update(text).digest('hex'),
              classChanges: preview.rows.filter(row => row.status === 'READY' && row.previousClassId !== null).map(row => ({
                registrationClassId: row.registrationClassId, number: row.number, fromClassId: row.previousClassId, toClassId: row.classId,
                ...(row.resultRegistrationClassId !== row.registrationClassId ? { resultRegistrationClassId: row.resultRegistrationClassId } : {}),
              })),
            },
          },
        });
      }
      return { success: true, importedCount: preview.readyCount, unchangedCount: preview.alreadyCount, classChangeCount: preview.classChangeCount };
    }, { isolationLevel: 'Serializable', timeout: 30000 }).catch(inspectionTransactionConflict);
  }
}
