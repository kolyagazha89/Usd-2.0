import { jest } from '@jest/globals';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { ResultRecalculationService, hasPendingResultRecalculation, runResultMutation } from './result-recalculation.service';

/**
 * Local in-memory PostgreSQL engine: real migration, transaction rollback,
 * SQL upsert/ack/CAS and restart recovery. PGlite runs one connection, so
 * cross-process locks are asserted separately and need PostgreSQL 18 rehearsal.
 */
describe('durable postprocessing obligations',()=>{
  let pg:PGlite;
  let db:any, service:ResultRecalculationService, records:any, ranking:any;
  const pair={stageId:'stage-1',classId:'class-1'};
  const sql=(parts:TemplateStringsArray,args:unknown[])=>parts.map((p,i)=>p+(i<args.length?'$'+(i+1):'')).join('');
  function adapter(q:any){
    return {
      $queryRaw:async(parts:TemplateStringsArray,...args:unknown[])=>(await q.query(sql(parts,args),args)).rows,
      $executeRaw:async(parts:TemplateStringsArray,...args:unknown[])=>(await q.query(sql(parts,args),args)).affectedRows??0,
      class:{findUnique:async()=>({id:pair.classId})},
      stageClass:{findUnique:async()=>({id:'stage-class'})},
    };
  }
  async function job(){
    return (await pg.query<any>('SELECT * FROM "ResultRecalculationJob" WHERE "stageId"=$1 AND "classId"=$2',[pair.stageId,pair.classId])).rows[0];
  }
  beforeAll(async()=>{
    pg=new PGlite();
    await pg.exec(await readFile('prisma/migrations/20261227005000_result_recalculation_obligations/migration.sql','utf8'));
    await pg.exec('CREATE TABLE derived_write (kind TEXT NOT NULL, value INT NOT NULL);');
  },30000);
  beforeEach(async()=>{
    await pg.exec('TRUNCATE "ResultRecalculationJob",derived_write');
    db={...adapter(pg),$transaction:(fn:any,options?:any)=>pg.transaction(async tx=>{
      if(options?.isolationLevel==='Serializable')await tx.exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      return fn(adapter(tx));
    })};
    records={recalculateCurrentRecordForClass:jest.fn(async(tx:any)=>{
      await tx.$executeRaw`INSERT INTO derived_write (kind,value) VALUES ('records',1)`;
    })};
    ranking={
      lockStageClass:jest.fn(async(tx:any,stageId:string,classId:string)=>{
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-result-rank:'+stageId}),hashtext(${classId}))`;
      }),
      recalculateInTransaction:jest.fn(async(tx:any)=>{
        await tx.$executeRaw`INSERT INTO derived_write (kind,value) VALUES ('ranking',1)`;
      }),
    };
    service=new ResultRecalculationService(db,records,ranking);
  });
  afterAll(async()=>pg?.close());

  it('coalesces repeated mutations and rolls back obligation with the result transaction',async()=>{
    await expect(db.$transaction(async(tx:any)=>{
      await service.enqueue(tx,pair);
      throw new Error('mutation rejected');
    })).rejects.toThrow('mutation rejected');
    expect(await job()).toBeUndefined();
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    expect(await job()).toMatchObject({generation:2,recordsGeneration:0,rankingGeneration:0});
    expect(await hasPendingResultRecalculation(db,pair.stageId)).toBe(true);
    expect(await service.processPair(pair)).toEqual({postProcessingPending:false,postProcessingWarnings:[]});
    expect(await job()).toMatchObject({generation:2,recordsGeneration:2,rankingGeneration:2});
    expect(await hasPendingResultRecalculation(db,pair.stageId)).toBe(false);
    await service.scan();
    expect(records.recalculateCurrentRecordForClass).toHaveBeenCalledTimes(1);
    expect(ranking.recalculateInTransaction).toHaveBeenCalledTimes(1);
  });

  it('rolls back failed derived changes, acknowledges the other branch, and recovers after a restart',async()=>{
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    records.recalculateCurrentRecordForClass.mockImplementationOnce(async(tx:any)=>{
      await tx.$executeRaw`INSERT INTO derived_write (kind,value) VALUES ('records',999)`;
      throw new Error('simulated record crash');
    });
    const first=await service.processPair(pair);
    expect(first.postProcessingPending).toBe(true);
    expect(first.postProcessingWarnings).toEqual(['Пересчёт рекордов ожидает повторной обработки.']);
    expect(await job()).toMatchObject({generation:1,recordsGeneration:0,rankingGeneration:1,recordsAttempts:1});
    expect((await pg.query('SELECT * FROM derived_write')).rows).toEqual([{kind:'ranking',value:1}]);
    // The restart scanner sees a durable due job, not a resubmitted result.
    await pg.exec('UPDATE "ResultRecalculationJob" SET "recordsDueAt"=CURRENT_TIMESTAMP-INTERVAL \'1 second\'');
    await new ResultRecalculationService(db,records,ranking).scan();
    expect(await job()).toMatchObject({generation:1,recordsGeneration:1,rankingGeneration:1,recordsAttempts:0});
    expect((await pg.query('SELECT * FROM derived_write ORDER BY kind')).rows).toEqual([{kind:'ranking',value:1},{kind:'records',value:1}]);
  });

  it('rolls back derived writes when the final generation CAS no longer matches',async()=>{
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    const realTransaction=db.$transaction;
    db.$transaction=(fn:any,options:any)=>realTransaction(async(tx:any)=>{
      const query=tx.$queryRaw;
      tx.$queryRaw=async(parts:TemplateStringsArray,...args:unknown[])=>{
        // Real SQL mismatch simulates a superseding generation on the
        // final compare-and-lock; PGlite itself is single-connection.
        if(options.isolationLevel==='Serializable'&&parts.join('').includes('FOR UPDATE NOWAIT')){
          return query(parts,args[0],args[1],0);
        }
        return query(parts,...args);
      };
      return fn(tx);
    },options);
    const first=await service.processPair(pair);
    expect(first.postProcessingPending).toBe(true);
    expect(await job()).toMatchObject({generation:1,recordsGeneration:0,rankingGeneration:1,recordsAttempts:0});
    expect((await pg.query('SELECT * FROM derived_write')).rows).toEqual([{kind:'ranking',value:1}]);
    db.$transaction=realTransaction;
    await service.scan();
    expect(await job()).toMatchObject({generation:1,recordsGeneration:1,rankingGeneration:1});
  });

  it('does not process a future retry before the database clock reaches it',async()=>{
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    await pg.exec('UPDATE "ResultRecalculationJob" SET "recordsDueAt"=CURRENT_TIMESTAMP+INTERVAL \'1 hour\'');
    const result=await service.processPair(pair);
    expect(result.postProcessingPending).toBe(true);
    expect(records.recalculateCurrentRecordForClass).not.toHaveBeenCalled();
    expect(await job()).toMatchObject({generation:1,recordsGeneration:0,rankingGeneration:1});
  });

  it('uses the database clock for due work, even if raw timestamps lose a timezone offset',async()=>{
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    const realTransaction=db.$transaction;
    db.$transaction=(fn:any,options:any)=>realTransaction(async(tx:any)=>{
      const query=tx.$queryRaw;
      tx.$queryRaw=async(parts:TemplateStringsArray,...args:unknown[])=>{
        const rows=await query(parts,...args);
        if(parts.join('').includes('SELECT *')&&parts.join('').includes('ResultRecalculationJob')){
          for(const row of rows){
            row.recordsDueAt=new Date(row.recordsDueAt.getTime()+3600000);
            row.rankingDueAt=new Date(row.rankingDueAt.getTime()+3600000);
          }
        }
        return rows;
      };
      return fn(tx);
    },options);
    expect(await service.processPair(pair)).toEqual({postProcessingPending:false,postProcessingWarnings:[]});
    expect(await job()).toMatchObject({generation:1,recordsGeneration:1,rankingGeneration:1});
  });

  it('retries only known serialization rollback, never an unknown commit state',async()=>{
    const transaction:any=jest.fn().mockRejectedValueOnce({code:'P2034'}).mockResolvedValueOnce('committed');
    await expect(runResultMutation({$transaction:transaction} as any,async()=> 'saved')).resolves.toBe('committed');
    expect(transaction).toHaveBeenCalledTimes(2);
    transaction.mockReset().mockRejectedValueOnce({code:'P2028'});
    await expect(runResultMutation({$transaction:transaction} as any,async()=> 'saved')).rejects.toEqual({code:'P2028'});
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('retries the real Prisma PG raw upsert 40001 conflict, bounded to three attempts',async()=>{
    const rawConflict={code:'P2010',meta:{driverAdapterError:{cause:{
      originalCode:'40001',kind:'TransactionWriteConflict',
    }}}};
    const transaction:any=jest.fn().mockRejectedValueOnce(rawConflict).mockResolvedValueOnce('committed');
    await expect(runResultMutation({$transaction:transaction} as any,async()=> 'saved')).resolves.toBe('committed');
    expect(transaction).toHaveBeenCalledTimes(2);
    transaction.mockReset().mockRejectedValue(rawConflict);
    await expect(runResultMutation({$transaction:transaction} as any,async()=> 'saved')).rejects.toEqual(rawConflict);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it.each([
    {code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'08006',kind:'ConnectionClosed'}}}},
    {code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'40001',kind:'ConnectionClosed'}}}},
    {code:'P2010',message:'could not serialize access',meta:{}},
    {code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23505',kind:'UniqueConstraintViolation'}}}},
    {code:'P2028'},
  ])('does not retry unknown or nonserialization transaction error %j',async(error)=>{
    const transaction:any=jest.fn().mockRejectedValue(error);
    await expect(runResultMutation({$transaction:transaction} as any,async()=> 'saved')).rejects.toEqual(error);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('does not back off a newer generation when an older attempt fails',async()=>{
    await db.$transaction((tx:any)=>service.enqueue(tx,pair));
    records.recalculateCurrentRecordForClass.mockRejectedValueOnce(new Error('old record failure'));
    // Simulate another committed mutation after failure rollback and before
    // the old generation's backoff CAS. The real SQL predicate must not
    // mutate dueAt/attempt count of the new generation.
    const realExecute=db.$executeRaw;
    db.$executeRaw=async(parts:TemplateStringsArray,...args:unknown[])=>{
      if(parts.join('').includes('"recordsAttempts"="recordsAttempts"+1')){
        db.$executeRaw=realExecute;
        await db.$transaction((tx:any)=>service.enqueue(tx,pair));
      }
      return realExecute(parts,...args);
    };
    const first=await service.processPair(pair);
    expect(first.postProcessingPending).toBe(true);
    expect(await job()).toMatchObject({generation:2,recordsGeneration:0,rankingGeneration:2,recordsAttempts:0});
    await service.scan();
    expect(await job()).toMatchObject({generation:2,recordsGeneration:2,rankingGeneration:2,recordsAttempts:0});
  });
});
