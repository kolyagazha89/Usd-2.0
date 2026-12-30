import {assertRawStageMutationAllowed,lockRawMutationStages} from '../entry-fees/entry-fee-mutation-guard';
import {ensureRussianSeasonByYear} from '../common/season-year-scope';
import {recordWriterSeriesOfSeason} from '../records/record-writer-scope';
import {archiveStageKey,resolveHistoricalStage} from './historical-stage-resolution';
import {historicalProjectKey} from '../common/names/historical-project-labels';
import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { NameNormalizerService } from '../common/names/name-normalizer.service';
import { ImportsService } from './imports.service';
import { ArchivePlan, ArchiveStage, archiveNameKey, buildGlobalHistoricalPlan } from './global-historical-plan';
import { HISTORICAL_2025_TEXT_STAGES } from './historical-2025-text';
import { auditHistoricalDuplicates } from './historical-duplicate-audit';
import { consolidateApprovedHistoricalIdentities, HistoricalIdentityMergeSummary } from './historical-identity-consolidation';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

type Review = { sheet: string; row: number; name: string; reason: string };
type StageProgress = { name: string; year: number; number: number; status: string; sourceRows: number; jobId?: string; imported: number; aliases: number; kept: number; review: Review[]; resultIds: string[]; error?: string };
type Progress = { stages: StageProgress[]; updatedAt: string; consolidation?: HistoricalIdentityMergeSummary };
const ACTIVE_KEY = 'HISTORICAL_XLSX_GLOBAL';
const LEASE_MS = 5 * 60_000;
const asJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));

@Injectable()
export class GlobalHistoricalImportService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GlobalHistoricalImportService.name);
  private readonly running = new Set<string>();
  private stopping = false;
  constructor(private readonly prisma: PrismaService, private readonly imports: ImportsService, private readonly names: NameNormalizerService) {}

  async onModuleInit() {
    try {
      const batch = await this.prisma.historicalImportBatch.findFirst({ where: { activeKey: ACTIVE_KEY, status: 'RUNNING' } });
      if (batch) this.launch(batch.id);
    } catch (error) { this.logger.warn('Global import recovery is unavailable: ' + (error instanceof Error ? error.message : 'database unavailable')); }
  }
  onModuleDestroy() { this.stopping = true; }

  async latest() {
    const batch = await this.prisma.historicalImportBatch.findFirst({ orderBy: { createdAt: 'desc' } });
    return batch ? this.publicStatus(batch) : null;
  }
  async status(id: string) {
    const batch = await this.prisma.historicalImportBatch.findUnique({ where: { id } });
    if (!batch) throw new BadRequestException('Общая задача импорта не найдена');
    return this.publicStatus(batch);
  }
  async report(id: string) {
    const batch = await this.prisma.historicalImportBatch.findUnique({ where: { id } });
    if (!batch) throw new BadRequestException('Общая задача импорта не найдена');
    const plan = batch.plan as unknown as ArchivePlan;
    return { ...this.publicStatus(batch), people: plan.people, duplicateAudit: auditHistoricalDuplicates(plan, this.names), sourceWorkbooks: plan.sourceWorkbooks, sourceRows: plan.stages.map(stage => ({ name: stage.name, sheet: stage.resultsSheet, rows: stage.results })) };
  }

  preflight() {
    const plan = this.loadPlan();
    return { sourceHash: plan.sourceHash, sourceResults: plan.sourceResults, ...auditHistoricalDuplicates(plan, this.names) };
  }

  private loadPlan() {
    const source = readFileSync(join(process.cwd(), 'data', 'historical-xlsx.json'), 'utf8');
    // Read results-only 2025 sources from the deployment itself. There is no
    // Registration workbook for these events, and no fallback to guessing it.
    const resultsOnly = Object.fromEntries(HISTORICAL_2025_TEXT_STAGES.map(stage =>
      [stage.file, readFileSync(join(process.cwd(), 'data', 'historical-2025', stage.file), 'utf8')],
    ));
    return buildGlobalHistoricalPlan(source, this.names, resultsOnly);
  }

  async start(request: AuthenticatedRequest) {
    const plan = this.loadPlan();
    const active = await this.prisma.historicalImportBatch.findUnique({ where: { activeKey: ACTIVE_KEY } });
    if (active) {
      if (active.sourceHash !== plan.sourceHash) throw new BadRequestException('Сначала завершите уже запущенный архив: его исходные файлы отличаются');
      if ((active.plan as unknown as ArchivePlan).identityRulesVersion !== plan.identityRulesVersion)
        throw new BadRequestException('В уже запущенном импорте сохранены старые правила сопоставления ФИО. Дождитесь завершения текущей задачи и повторите запуск.');
      this.launch(active.id); return this.publicStatus(active);
    }
    // Repair source-proven stale aliases before a new preview can see two
    // matching database profiles and freeze that ambiguity into ImportRow.
    const initialConsolidation = await consolidateApprovedHistoricalIdentities(this.prisma, this.names, plan);
    const previous = await this.prisma.historicalImportBatch.findFirst({ where: { sourceHash: plan.sourceHash }, orderBy: { createdAt: 'desc' } });
    if (previous?.status === 'RUNNING') { this.launch(previous.id); return this.publicStatus(previous); }
    const refreshIdentityPlan = Boolean(previous && (previous.plan as unknown as ArchivePlan).identityRulesVersion !== plan.identityRulesVersion);
    if (previous?.status === 'COMPLETED' && await this.isIntact(previous.progress as unknown as Progress, plan)) {
      const consolidation = initialConsolidation;
      if (refreshIdentityPlan || consolidation.profilesMerged || consolidation.namesCorrected || consolidation.skipped.length) {
        const progress = previous.progress as unknown as Progress;
        progress.consolidation = consolidation;
        await this.prisma.historicalImportBatch.update({ where: { id: previous.id }, data: { progress: asJson(progress), ...(refreshIdentityPlan ? { plan: asJson(plan) } : {}), ...(consolidation.skipped.length ? {status:'NEEDS_REVIEW'} : {}) } });
        return { ...this.publicStatus({...previous, plan: refreshIdentityPlan ? plan : previous.plan, progress, status: consolidation.skipped.length ? 'NEEDS_REVIEW' : previous.status}), consolidation };
      }
      return this.publicStatus(previous);
    }
    const progress: Progress = previous ? previous.progress as unknown as Progress : {
      stages: plan.stages.map(stage => ({ name: stage.name, year: stage.year, number: stage.number, status: 'PENDING', sourceRows: stage.results.length, imported: 0, aliases: 0, kept: 0, review: [], resultIds: [] })), updatedAt: new Date().toISOString(),
    };
    if(initialConsolidation.profilesMerged||initialConsolidation.namesCorrected||initialConsolidation.skipped.length)progress.consolidation=initialConsolidation;
    // The 2025 TXT package is additive. Never re-run an intact stage from an
    // older batch if its registration AND results source rows are unchanged.
    // This preserves 2026 imported IDs and the existing 2025 final; only
    // genuinely new 2025 stages are queued for import.
    if (!previous) {
      const candidates = await this.prisma.historicalImportBatch.findMany({
        where: { status: { in: ['COMPLETED', 'NEEDS_REVIEW'] } },
        orderBy: { createdAt: 'desc' }, take: 10,
      });
      for (const oldBatch of candidates) {
        const oldPlan = oldBatch.plan as unknown as ArchivePlan;
        const oldProgress = oldBatch.progress as unknown as Progress;
        if (!Array.isArray(oldPlan?.stages) || !Array.isArray(oldProgress?.stages)) continue;
        for (const stage of progress.stages) {
          if (stage.status === 'DONE') continue;
          const target = plan.stages.find(item => item.year === stage.year && item.number === stage.number);
          const original = oldPlan.stages.find(item => item.year === stage.year && item.number === stage.number);
          const done = oldProgress.stages.find(item => item.year === stage.year && item.number === stage.number);
          if (!target || !original || done?.status !== 'DONE') continue;
          if (JSON.stringify(target.results) !== JSON.stringify(original.results) ||
              JSON.stringify(target.registrations) !== JSON.stringify(original.registrations)) continue;
          if (!await this.stageIntact(done)) continue;
          Object.assign(stage, {
            jobId: done.jobId, status: 'DONE', imported: done.imported,
            resultIds: [...done.resultIds], aliases: done.aliases, kept: done.kept,
            review: [], sourceRows: target.results.length,
          });
        }
      }
    }
    // Recheck completed stages too: a separate test-data reset may have removed
    // results after this batch finished. Do not trust a saved counter alone.
    for (const stage of progress.stages) {
      if (stage.status === 'DONE' && !await this.stageIntact(stage)) {
        stage.status = 'PENDING'; delete stage.jobId; stage.imported = 0; stage.resultIds = []; stage.kept = 0; stage.aliases = 0;
      } else if (stage.status !== 'DONE' && stage.status !== 'NO_RESULTS') stage.status = 'PENDING';
      if (refreshIdentityPlan && stage.status === 'PENDING') {
        // Old ImportJob rows contain a pre-correction preview. Recreate only
        // unfinished jobs; committed stages must never be silently rewritten.
        delete stage.jobId;
        stage.imported = 0;
        stage.resultIds = [];
        stage.kept = 0;
        stage.aliases = 0;
        stage.review = [];
        delete stage.error;
      }
    }
    try {
      let batch;
      if (previous) {
        // Only one request may resume a completed/review batch. Never reset an
        // active worker's lease when two start requests race.
        await this.prisma.historicalImportBatch.updateMany({
          where: { id: previous.id, status: previous.status, activeKey: null },
          data: { status: 'RUNNING', activeKey: ACTIVE_KEY, leaseOwner: null, leaseUntil: null, progress: asJson(progress),
            ...(refreshIdentityPlan ? { plan: asJson(plan) } : {}) },
        });
        batch = await this.prisma.historicalImportBatch.findUniqueOrThrow({ where: { id: previous.id } });
      } else {
        batch = await this.prisma.historicalImportBatch.create({ data: { sourceHash: plan.sourceHash, activeKey: ACTIVE_KEY, status: 'RUNNING', plan: asJson(plan), progress: asJson(progress), createdByUserId: request.user.sub } });
      }
      this.launch(batch.id); return this.publicStatus(batch);
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const existing = await this.prisma.historicalImportBatch.findUnique({ where: { activeKey: ACTIVE_KEY } });
      if (!existing) throw error;
      if (existing.sourceHash !== plan.sourceHash) throw new BadRequestException('Другой архив уже запущен');
      this.launch(existing.id); return this.publicStatus(existing);
    }
  }

  private async stageIntact(stage: StageProgress) {
    if (!stage.jobId || stage.imported !== stage.sourceRows) return false;
    const ids = [...new Set(stage.resultIds)];
    if (!ids.length) return stage.sourceRows === 0;
    return await this.prisma.result.count({ where: { id: { in: ids } } }) === ids.length;
  }
  private async validateCompletedStage(source: ArchiveStage, progress: StageProgress) {
    const target = await this.ensureStage(source);
    const job = progress.jobId ? await this.prisma.importJob.findUnique({where:{id:progress.jobId},select:{stageId:true}}) : null;
    if (!job || job.stageId !== target.id) throw new Error('Сохранённые результаты связаны с другим этапом; автоматическая перепривязка запрещена');
  }
  private async isIntact(progress: Progress, plan: ArchivePlan) {
    for (const stage of progress.stages) {
      if(stage.status === 'NO_RESULTS') continue;
      if(stage.status !== 'DONE' || !await this.stageIntact(stage)) return false;
      const source = plan.stages.find(item=>item.year===stage.year&&item.number===stage.number);
      if(!source)return false;
      try { await this.validateCompletedStage(source,stage); } catch { return false; }
    }
    return true;
  }
  private publicStatus(batch: { id: string; status: string; sourceHash: string; plan: unknown; progress: unknown; createdAt: Date; updatedAt: Date }) {
    const plan = batch.plan as ArchivePlan;
    const progress = batch.progress as Progress;
    const stages = progress.stages.map(({ resultIds: _ids, ...stage }) => stage);
    return { id: batch.id, status: batch.status, sourceHash: batch.sourceHash, createdAt: batch.createdAt, updatedAt: batch.updatedAt,
      sourceResults: plan.sourceResults, peopleInSource: plan.people.length, totalStages: stages.length,
      processedStages: stages.filter(stage => stage.status === 'DONE' || stage.status === 'NO_RESULTS').length,
      imported: stages.reduce((sum, stage) => sum + stage.imported, 0),
      kept: stages.reduce((sum, stage) => sum + stage.kept, 0),
      aliases: stages.reduce((sum, stage) => sum + stage.aliases, 0),
      needsReview: stages.reduce((sum, stage) => sum + (stage.status === 'FAILED' ? Math.max(stage.review.length, stage.sourceRows - stage.imported) : stage.review.length), 0) + (progress.consolidation?.skipped.length??0),
      failedStages: stages.filter(stage => stage.status === 'FAILED').length, consolidation: progress.consolidation ?? null, stages,
    };
  }

  private launch(id: string) {
    if (this.running.has(id) || this.stopping) return;
    this.running.add(id);
    setImmediate(() => { void this.run(id).catch(error => this.logger.error('Global import failed: ' + (error instanceof Error ? error.message : 'unknown error'))).finally(() => this.running.delete(id)); });
  }
  private async run(id: string) {
    const owner = randomUUID();
    const claimed = await this.prisma.historicalImportBatch.updateMany({ where: { id, status: 'RUNNING', OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] }, data: { leaseOwner: owner, leaseUntil: new Date(Date.now() + LEASE_MS) } });
    if (!claimed.count) {
      const current = await this.prisma.historicalImportBatch.findUnique({ where: { id } });
      if (current?.status === 'RUNNING' && current.leaseUntil) {
        const retry = setTimeout(() => this.launch(id), Math.max(1000, current.leaseUntil.getTime() - Date.now() + 100));
        retry.unref();
      }
      return;
    }
    let leaseLost = false;
    const heartbeat = setInterval(() => { void this.prisma.historicalImportBatch.updateMany({ where: { id, leaseOwner: owner }, data: { leaseUntil: new Date(Date.now() + LEASE_MS) } }).then(result => { if (!result.count) leaseLost = true; }).catch(() => { leaseLost = true; }); }, 30_000);
    heartbeat.unref();
    try {
      const batch = await this.prisma.historicalImportBatch.findUniqueOrThrow({ where: { id } });
      const plan = batch.plan as unknown as ArchivePlan;
      const progress = batch.progress as unknown as Progress;
      for (let index = 0; index < plan.stages.length; index += 1) {
        if (this.stopping || leaseLost) return;
        const stage = plan.stages[index]; const current = progress.stages[index];
        if (current.status === 'NO_RESULTS') continue;
        if (current.status === 'DONE') {
          try { await this.validateCompletedStage(stage,current); delete current.error; }
          catch(error) { current.status='FAILED';current.error=error instanceof Error?error.message:'Не удалось проверить привязку этапа'; }
          await this.saveProgress(id,owner,progress);continue;
        }
        current.status = 'RUNNING'; delete current.error;
        await this.saveProgress(id, owner, progress);
        try {
          if (!stage.results.length) { current.status = 'NO_RESULTS'; await this.saveProgress(id, owner, progress); continue; }
          await this.importStage(batch, stage, current, () => this.stopping || leaseLost);
        } catch (error) {
          current.status = 'FAILED'; current.error = error instanceof Error ? error.message : 'Неизвестная ошибка';
        }
        await this.saveProgress(id, owner, progress);
      }
      if (!leaseLost && !this.stopping) {
        const consolidation = await consolidateApprovedHistoricalIdentities(this.prisma, this.names, plan);
        const earlier=progress.consolidation;
        progress.consolidation = {...consolidation,groupsMerged:consolidation.groupsMerged+(earlier?.groupsMerged??0),profilesMerged:consolidation.profilesMerged+(earlier?.profilesMerged??0),namesCorrected:consolidation.namesCorrected+(earlier?.namesCorrected??0)};
        if (consolidation.profilesMerged)
          this.logger.log('Unified ' + consolidation.profilesMerged + ' duplicate archival profiles across ' + consolidation.groupsMerged + ' identity groups');
        if (consolidation.skipped.length)
          this.logger.warn('Historical identity merges need review: ' + JSON.stringify(consolidation.skipped));
        const complete = progress.stages.every(stage => stage.status === 'DONE' || stage.status === 'NO_RESULTS') && !consolidation.skipped.length;
        await this.prisma.historicalImportBatch.updateMany({ where: { id, leaseOwner: owner }, data: { status: complete ? 'COMPLETED' : 'NEEDS_REVIEW', activeKey: null, leaseOwner: null, leaseUntil: null, progress: asJson(progress) } });
      }
    } finally {
      clearInterval(heartbeat);
      await this.prisma.historicalImportBatch.updateMany({ where: { id, leaseOwner: owner }, data: { leaseOwner: null, leaseUntil: null } });
    }
  }
  private async saveProgress(id: string, owner: string, progress: Progress) {
    progress.updatedAt = new Date().toISOString();
    const saved = await this.prisma.historicalImportBatch.updateMany({ where: { id, leaseOwner: owner }, data: { progress: asJson(progress), leaseUntil: new Date(Date.now() + LEASE_MS) } });
    if (!saved.count) throw new Error('Право выполнения задачи передано другому процессу');
  }

  private async ensureStage(stage: ArchiveStage) {
    const season = await ensureRussianSeasonByYear(this.prisma,{year:stage.year,name:'USD '+stage.year,status:stage.year<2026?'ARCHIVED':'ACTIVE',isActive:true});
    recordWriterSeriesOfSeason(season);
    let target = await resolveHistoricalStage(this.prisma, stage, season.id);
    return this.prisma.$transaction(async tx=>{
      if (target) {
        await lockRawMutationStages(tx,[target.id]);
        await assertRawStageMutationAllowed(tx,target.id);
        const freshTarget=await tx.stage.findUnique({where:{id:target.id}});
        if(!freshTarget)throw new Error('Этап не найден');
        target=freshTarget;
        const live = await tx.result.count({ where: { registration: { stageId: target.id }, isHistorical: false } });
        const ordinary = await tx.registration.count({ where: { stageId: target.id, source: { not: 'IMPORT' } } });
        const isTestStage = target.legacyId?.startsWith('USD_TEST_') ?? false;
        const blocked: string[] = [];
        if (live) blocked.push('неисторических результатов: ' + live);
        if (ordinary) blocked.push('обычных регистраций: ' + ordinary);
        if (target.registrationOpen) blocked.push('открыта регистрация');
        if (target.isDeleted) blocked.push('этап удалён');
        if (target.date.toISOString().slice(0, 10) !== stage.date)
          blocked.push('дата этапа ' + target.date.toISOString().slice(0, 10) + ' не совпадает с архивом ' + stage.date);

        // A USD_TEST_ marker by itself is not data. A genuinely empty test
        // stage can become its matching historical stage, but never recycle a
        // stage that has participants or other competition-linked records.
        if (isTestStage) {
          const [registrations, results, records, disqualifications, inspections, numbers] = await Promise.all([
            tx.registration.count({ where: { stageId: target.id } }),
            tx.result.count({ where: { registration: { stageId: target.id } } }),
            tx.record.count({ where: { stageId: target.id } }),
            tx.disqualification.count({ where: { stageId: target.id } }),
            tx.participantStageInspection.count({ where: { stageId: target.id } }),
            tx.registrationNumber.count({ where: { stageId: target.id } }),
          ]);
          const occupied = [
            ['регистрации', registrations],
            ['результаты', results],
            ['рекорды', records],
            ['дисквалификации', disqualifications],
            ['техосмотры', inspections],
            ['номера', numbers],
          ].filter(([, count]) => Number(count) > 0).map(([name, count]) => name + ': ' + count);
          if (occupied.length) blocked.push('тестовый этап не пуст (' + occupied.join(', ') + ')');
        }
        if (blocked.length) {
          throw new Error('Этап содержит обычные данные или отличается от архива; изменение запрещено: ' + blocked.join('; '));
        }

        if (isTestStage) {
          // Guard the actual write against a registration being created after
          // the emptiness checks. No related competition data is removed.
          const converted = await tx.stage.updateMany({
            where: {
              id: target.id,
              legacyId: target.legacyId,
              registrationOpen: false,
              isDeleted: false,
              date: target.date,
              registrations: { none: {} },
              records: { none: {} },
              disqualifications: { none: {} },
              participantInspections: { none: {} },
              registrationNumbers: { none: {} },
            },
            data: { legacyId: null, name: stage.name, city: stage.city, status: 'PUBLISHED' },
          });
          if (!converted.count) {
            throw new Error('Состав тестового этапа изменился во время проверки; повторите импорт');
          }
          target = await tx.stage.findUniqueOrThrow({ where: { id: target.id } });
          await assertRawStageMutationAllowed(tx,target.id);
        }
      }
      const classes = await tx.class.findMany({ where: { isActive: true } });
      const classKey = (value: string) => value.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9+]/g, '');
      for (const label of new Set(stage.results.map(row => this.imports.historicalClassName(String(row['Класс'] ?? ''))))) {
        const match = classes.find(item => classKey(item.name) === classKey(label));
        if (match) await tx.stageClass.upsert({ where: { stageId_classId: { stageId: target.id, classId: match.id } }, update: {}, create: { stageId: target.id, classId: match.id } });
      }

      return target;
    },{isolationLevel:'ReadCommitted'});
  }

  private async importStage(batch: { id: string; sourceHash: string; createdByUserId: string | null }, stage: ArchiveStage, progress: StageProgress, stopped: () => boolean) {
    const target = await this.ensureStage(stage);
    let job = progress.jobId ? await this.prisma.importJob.findUnique({ where: { id: progress.jobId }, include: { rows: { orderBy: [{ type: 'asc' }, { rowNumber: 'asc' }] } } }) : null;
    if (job && job.stageId !== target.id) {
      if (job.rows.some(row => row.status === 'COMMITTED')) throw new Error('Сохранённый импорт связан с другим этапом; требуется проверка привязки, результаты не изменены');
      job = null; delete progress.jobId;
    }
    if (!job) {
      const preview = await this.imports.previewStage({ stageId: target.id, registrations: stage.registrations, results: stage.results, historicalResults: true, strictHistoricalNames: true });
      const updated = await this.prisma.importJob.update({ where: { id: preview.importJobId }, data: { metadata: asJson({ source: 'GLOBAL_HISTORICAL_XLSX', archiveStageKey: archiveStageKey(stage), globalBatchId: batch.id, sourceHash: batch.sourceHash, historicalResults: true, carMetadataPolicy: 'REGISTRATION_NAME_REQUIRED_V1', workbookRegistrationSheet: stage.registrationSheet, workbookResultSheet: stage.resultsSheet }) }, include: { rows: { orderBy: [{ type: 'asc' }, { rowNumber: 'asc' }] } } });
      job = updated; progress.jobId = updated.id;
      // Persist the job ID before any commit. Recovery reuses the same rows.
      const current = await this.prisma.historicalImportBatch.findUniqueOrThrow({ where: { id: batch.id } });
      const saved = current.progress as unknown as Progress;
      const entry = saved.stages.find(item => item.year === stage.year && item.number === stage.number)!;
      entry.jobId = job.id;
      await this.prisma.historicalImportBatch.update({ where: { id: batch.id }, data: { progress: asJson(saved) } });
    }
    const protectedPeople = await this.prisma.participant.findMany({ where: { OR: [{ user: { isNot: null } }, { legacyId: { startsWith: 'USD_TEST_' } }] }, select: { id: true, lastName: true, firstName: true, middleName: true } });
    const protectedIds = new Set(protectedPeople.map(person => person.id));
    const protectedNames = new Set(protectedPeople.map(person => archiveNameKey([person.lastName, person.firstName, person.middleName].filter(Boolean).join(' '), this.names)));
    progress.review = [];
    for (const row of job.rows) {
      if (stopped()) return;
      if (row.type !== 'RESULT' || row.status === 'COMMITTED') continue;
      const normalized = row.normalizedData as any; const raw = row.rawData as any;
      const label = String(raw._archiveOriginalName ?? raw['ФИО'] ?? normalized?.participant?.rawName ?? '');
      const matches = Array.isArray(normalized?.participant?.matches) ? normalized.participant.matches : [];
      let reason = '';
      if (protectedNames.has(archiveNameKey(raw['ФИО'], this.names)) || matches.some((person: any) => protectedIds.has(person.id))) reason = 'Профиль с аккаунтом или тестовый профиль защищён';
      else if (row.status === 'RESOLVED') continue; // Preserve an explicit administrator decision on resume.
      else if (this.names.inspect(String(raw['ФИО']??label)).needsReview && !historicalProjectKey(String(raw['ФИО']??label))) reason = 'Непроверенное написание ФИО: требуется подтверждение, автоматическое создание псевдонима запрещено';
      else if (!normalized?.class?.classId) reason = 'Класс отсутствует в справочнике';
      else if (typeof normalized?.result !== 'number' || !Number.isFinite(normalized.result)) reason = 'Значение результата требует проверки';
      else if (!Number.isInteger(normalized?.participantNumber) || normalized.participantNumber <= 0) reason = 'Не удалось безопасно назначить номер участника';
      else if (normalized?.participant?.source === 'DATABASE' && normalized?.participant?.status === 'AMBIGUOUS') reason = 'Несколько разных карточек человека: нельзя выбрать автоматически';
      else if (normalized?.existingResult?.state === 'CONFLICT') reason = 'Существующий результат отличается: сохранены обе версии в отчёте';
      if (reason) {
        progress.review.push({ sheet: String(raw._archiveSheet ?? stage.resultsSheet), row: Number(raw._archiveRow ?? row.rowNumber), name: label, reason });
        await this.prisma.importRow.update({ where: { id: row.id }, data: { status: 'WARNING', resolution: Prisma.JsonNull, warnings: asJson([reason]) } });
        continue;
      }
      const inspected = this.names.inspect(String(raw['ФИО'] ?? label));
      const databaseMatch = normalized?.participant?.source === 'DATABASE' && matches.length === 1 && typeof matches[0]?.id === 'string' ? matches[0] : null;
      const resolution: Parameters<ImportsService['resolveImportRow']>[2] = {
        participant: inspected.needsReview ? { action: 'CREATE_ALIAS', fullName: String(raw['ФИО'] ?? label) }
          : databaseMatch ? { action: 'USE_EXISTING', participantId: databaseMatch.id }
          : { action: 'CREATE', fullName: inspected.normalized, team: normalized?.historicalTeam ?? null,
              email: normalized?.registration?.status === 'MATCHED' && normalized.registration.matchType === 'NAME'
                ? normalized.registration.email ?? null : null },
        registration: { action: 'CREATE', participantNumber: normalized.participantNumber, primaryParticipantNumber: normalized.participantNumber },
        car: { action: 'CREATE', brand: 'Не указано', model: normalized?.car?.model || 'Не указано', registrationNumber: normalized?.car?.plateNumber || undefined, registrationCountry: 'RU' },
        classId: normalized.class.classId, value: normalized.result, place: normalized.place ?? null,
        ...(normalized?.existingResult?.state === 'SAME' ? { existingResultAction: 'KEEP_EXISTING' } : {}),
        notes: inspected.needsReview ? 'Исходное архивное обозначение сохранено; личность не подтверждена. ' + label : undefined,
      };
      // The shared resolver accepts review rows only. A READY preview is still
      // uncommitted; move it through the same validated resolution path.
      if (row.status === 'READY') {
        await this.prisma.importRow.update({ where: { id: row.id }, data: { status: 'WARNING', warnings: asJson([]) } });
      }
      await this.imports.resolveImportRow(job.id, row.id, resolution);
    }
    if (stopped()) return;
    const fresh = await this.prisma.importJob.findUniqueOrThrow({ where: { id: job.id }, include: { rows: true } });
    const executable = fresh.rows.filter(row => row.type === 'RESULT' && (row.status === 'READY' || row.status === 'RESOLVED'));
    if (executable.length) {
      const request = batch.createdByUserId ? { user: { sub: batch.createdByUserId, role: 'ADMIN' }, ip: 'global-historical-import' } as AuthenticatedRequest : undefined;
      await this.imports.commitImport(job.id, request, { allowHistoricalPartial: true });
    }
    const completed = await this.prisma.importJob.findUniqueOrThrow({ where: { id: job.id }, include: { rows: true } });
    const rows = completed.rows.filter(row => row.type === 'RESULT');
    const committed = rows.filter(row => row.status === 'COMMITTED');
    progress.imported = committed.length;
    progress.aliases = committed.filter(row => (row.resolution as any)?.participant?.action === 'CREATE_ALIAS').length;
    progress.kept = committed.filter(row => (row.resolution as any)?.existingResultAction === 'KEEP_EXISTING').length;
    const ids = committed.map(row => row.classId && row.registrationId ? { registrationId: row.registrationId, classId: row.classId } : null).filter((item): item is { registrationId: string; classId: string } => item !== null);
    const results = ids.length ? await this.prisma.result.findMany({ where: { OR: ids.map(item => ({ registrationId: item.registrationId, registrationClass: { classId: item.classId } })) }, select: { id: true } }) : [];
    progress.resultIds = results.map(result => result.id);
    progress.status = progress.imported === stage.results.length ? 'DONE' : 'REVIEW';
    if (progress.imported + progress.review.length !== stage.results.length) throw new Error('Контроль строк не сошёлся: исходные строки сохранены, требуется проверка');
  }
}
