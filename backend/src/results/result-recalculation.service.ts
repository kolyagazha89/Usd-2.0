import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RecordsService } from '../records/records.service';
import { ResultsRankingService } from './results-ranking.service';

type Pair = { stageId: string; classId: string };
type Job = Pair & {
  generation: number;
  recordsGeneration: number;
  rankingGeneration: number;
  recordsAttempts: number;
  rankingAttempts: number;
  recordsDue: boolean;
  rankingDue: boolean;
};
type Work = 'records' | 'ranking';
class SupersededRecalculation extends Error {}

/** PostgreSQL can reject the raw obligation INSERT inside the transaction
 * with SQLSTATE 40001. Prisma's JavaScript PG adapter wraps that raw SQL error
 * in P2010 rather than translating it to P2034. Only that exact transaction
 * conflict shape proves a rollback; generic P2010 can mean connection failure,
 * invalid SQL, or other conditions that must never resubmit a measurement. */
function isDefinitiveResultMutationRollback(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  if (error.code === 'P2034') return true;
  if (error.code !== 'P2010' || !('meta' in error)) return false;
  const meta = error.meta;
  if (!meta || typeof meta !== 'object' || !('driverAdapterError' in meta)) return false;
  const adapter = meta.driverAdapterError;
  if (!adapter || typeof adapter !== 'object' || !('cause' in adapter)) return false;
  const cause = adapter.cause;
  return Boolean(cause && typeof cause === 'object' && 'originalCode' in cause &&
    cause.originalCode === '40001' && 'kind' in cause && cause.kind === 'TransactionWriteConflict');
}

/** Retrying only a definitive serialization rollback cannot duplicate a
 * committed measurement (never retry connection/timeout/unknown commit). */
export async function runResultMutation<T>(
  prisma: PrismaService, fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt=0;;attempt++) {
    try { return await prisma.$transaction(fn,{isolationLevel:'Serializable'}); }
    catch (error) {
      if(attempt>=2 || !isDefinitiveResultMutationRollback(error))throw error;
      await new Promise(resolve=>setTimeout(resolve,20*(attempt+1)));
    }
  }
}

/** Shared by direct result writers, exclusive for result publication. */
export async function lockResultPublication(tx: Prisma.TransactionClient, stageId: string, shared: boolean) {
  if (shared) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-result-publication'), hashtext(${stageId}))`;
  } else {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-result-publication'), hashtext(${stageId}))`;
  }
}

export async function hasPendingResultRecalculation(tx: Prisma.TransactionClient, stageId: string) {
  const rows = await tx.$queryRaw<{ pending: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM "ResultRecalculationJob" WHERE "stageId"=${stageId}
      AND ("recordsGeneration"<"generation" OR "rankingGeneration"<"generation")) AS pending
  `;
  return rows[0]?.pending === true;
}

@Injectable()
export class ResultRecalculationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ResultRecalculationService.name);
  private timer?: ReturnType<typeof setInterval>;
  private scanning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly records: RecordsService,
    private readonly ranking: ResultsRankingService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.scan(); }, 15000);
    this.timer.unref();
    void this.scan();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Enqueue BEFORE the first result/record row mutation, in that same transaction. */
  async enqueue(tx: Prisma.TransactionClient, pair: Pair) {
    await lockResultPublication(tx, pair.stageId, true);
    await tx.$executeRaw`
      INSERT INTO "ResultRecalculationJob" ("stageId", "classId")
      VALUES (${pair.stageId}, ${pair.classId})
      ON CONFLICT ("stageId","classId") DO UPDATE SET
        "generation"="ResultRecalculationJob"."generation"+1,
        "recordsAttempts"=0,"rankingAttempts"=0,
        "recordsDueAt"=CURRENT_TIMESTAMP,"rankingDueAt"=CURRENT_TIMESTAMP,
        "updatedAt"=CURRENT_TIMESTAMP
    `;
  }

  private async processOne(pair: Pair, work: Work) {
    const claimed: { job?: Job } = {};
    try {
      await this.prisma.$transaction(async tx => {
        // Scope locks serialize derived workers. Do not hold the obligation
        // row lock through all-time record calculation: a judge should be
        // able to commit a newer generation while an older worker computes.
        // Lock/CAS the obligation only at ack, rolling the entire derived
        // transaction back if a newer generation won.
        if (work === 'records') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-result-records'),hashtext(${pair.classId}))`;
        } else {
          await this.ranking.lockStageClass(tx, pair.stageId, pair.classId);
        }

        const rows = await tx.$queryRaw<Job[]>`
          SELECT *, "recordsDueAt"<=CURRENT_TIMESTAMP AS "recordsDue",
            "rankingDueAt"<=CURRENT_TIMESTAMP AS "rankingDue"
          FROM "ResultRecalculationJob"
          WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId}
        `;
        const job = rows[0];
        if (!job) return;
        const acknowledged = work === 'records' ? job.recordsGeneration : job.rankingGeneration;
        // Compare timestamps in PostgreSQL. Prisma's raw timestamptz decoding
        // can lose session timezone offsets; app/DB clocks can also differ.
        const due = work === 'records' ? job.recordsDue : job.rankingDue;
        if (acknowledged >= job.generation || !due) return;
        claimed.job = job;

        if (work === 'records') {
          // A class may have been removed after enqueue; no possible current
          // record remains. For a removed stage the class record still needs repair.
          if (await tx.class.findUnique({ where: { id: pair.classId }, select: { id:true } })) {
            await this.records.recalculateCurrentRecordForClass(tx, pair.classId);
          }
          await this.assertCurrentGeneration(tx,pair,job.generation);
          await tx.$executeRaw`UPDATE "ResultRecalculationJob" SET
            "recordsGeneration"=${job.generation},"recordsAttempts"=0,"updatedAt"=CURRENT_TIMESTAMP
            WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId} AND "generation"=${job.generation}`;
        } else {
          if (await tx.stageClass.findUnique({ where:{stageId_classId:{stageId:pair.stageId,classId:pair.classId}}, select:{id:true} })) {
            await this.ranking.recalculateInTransaction(tx, pair.stageId, pair.classId);
          }
          await this.assertCurrentGeneration(tx,pair,job.generation);
          await tx.$executeRaw`UPDATE "ResultRecalculationJob" SET
            "rankingGeneration"=${job.generation},"rankingAttempts"=0,"updatedAt"=CURRENT_TIMESTAMP
            WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId} AND "generation"=${job.generation}`;
        }
      }, { isolationLevel: work === 'records' ? 'Serializable' : 'ReadCommitted', timeout: 30000 });
    } catch (error) {
      if (error instanceof SupersededRecalculation) return;
      // The failed transaction rolls back BOTH derived writes and its ack.
      // Backoff only the failed generation; a newer enqueue resets it.
      if (claimed.job) {
        const generation = claimed.job.generation;
        const attempts = work === 'records' ? claimed.job.recordsAttempts : claimed.job.rankingAttempts;
        const delayMs = Math.min(300000, 15000 * 2 ** Math.min(attempts, 5));
        try {
          if (work === 'records') {
            await this.prisma.$executeRaw`UPDATE "ResultRecalculationJob" SET
              "recordsAttempts"="recordsAttempts"+1,"recordsDueAt"=CURRENT_TIMESTAMP+(${delayMs}::integer * INTERVAL '1 millisecond')
              WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId} AND "generation"=${generation}
                AND "recordsGeneration"<"generation"`;
          } else {
            await this.prisma.$executeRaw`UPDATE "ResultRecalculationJob" SET
              "rankingAttempts"="rankingAttempts"+1,"rankingDueAt"=CURRENT_TIMESTAMP+(${delayMs}::integer * INTERVAL '1 millisecond')
              WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId} AND "generation"=${generation}
                AND "rankingGeneration"<"generation"`;
          }
        } catch { /* The unacknowledged obligation remains due after DB recovery. */ }
      }
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'UNKNOWN';
      this.logger.warn(`Result recalculation ${work} deferred (${code})`);
    }
  }

  private async assertCurrentGeneration(tx:Prisma.TransactionClient,pair:Pair,generation:number) {
    // NOWAIT avoids row-lock inversion with the result writer (obligation ->
    // Result rows). A conflicting writer owns the new obligation, so abort
    // this derived transaction instead of blocking its measurement.
    const rows = await tx.$queryRaw<{generation:number}[]>`
      SELECT "generation" FROM "ResultRecalculationJob"
      WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId} AND "generation"=${generation}
      FOR UPDATE NOWAIT
    `;
    if(rows.length!==1)throw new SupersededRecalculation();
  }

  async processPair(pair: Pair) {
    await this.processOne(pair,'records');
    await this.processOne(pair,'ranking');
    const warnings: string[] = [];
    try {
      const rows = await this.prisma.$queryRaw<Job[]>`
        SELECT * FROM "ResultRecalculationJob"
        WHERE "stageId"=${pair.stageId} AND "classId"=${pair.classId}
      `;
      const job = rows[0];
      // The mutation has already committed; inability to confirm durable
      // processing is not a request to resubmit the measurement.
      if (!job) warnings.push('Не удалось подтвердить состояние пересчёта результатов.');
      else {
        if (job.recordsGeneration < job.generation) warnings.push('Пересчёт рекордов ожидает повторной обработки.');
        if (job.rankingGeneration < job.generation) warnings.push('Пересчёт мест ожидает повторной обработки.');
      }
    } catch {
      warnings.push('Не удалось подтвердить состояние пересчёта результатов. Повторно вводить результат не нужно.');
    }
    return { postProcessingPending: warnings.length>0, postProcessingWarnings: warnings };
  }

  /** Recovery after restart; multiple server instances coordinate in PostgreSQL. */
  async scan() {
    if(this.scanning) return;
    this.scanning = true;
    try {
      const pairs = await this.prisma.$queryRaw<Pair[]>`
        SELECT "stageId","classId" FROM "ResultRecalculationJob"
        WHERE ("recordsGeneration"<"generation" AND "recordsDueAt"<=CURRENT_TIMESTAMP)
           OR ("rankingGeneration"<"generation" AND "rankingDueAt"<=CURRENT_TIMESTAMP)
        ORDER BY LEAST(
          CASE WHEN "recordsGeneration"<"generation" THEN "recordsDueAt" ELSE 'infinity'::timestamptz END,
          CASE WHEN "rankingGeneration"<"generation" THEN "rankingDueAt" ELSE 'infinity'::timestamptz END
        ), "stageId", "classId" LIMIT 20
      `;
      for (const pair of pairs) {
        await this.processOne(pair,'records');
        await this.processOne(pair,'ranking');
      }
    } catch {
      this.logger.warn('Result recalculation scan deferred; obligations remain persisted');
    } finally { this.scanning = false; }
  }
}
