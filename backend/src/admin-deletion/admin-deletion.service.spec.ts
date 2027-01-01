import { AdminDeletionService } from './admin-deletion.service';
import { Prisma } from '../generated/prisma/client';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
describe('admin permanent deletion boundary', () => {
  const request = (role: string) =>
    ({
      user: { sub: 'actor', role, customRoleId: 'all-permissions' },
    }) as AuthenticatedRequest;
  const setup = (
    actor: any = { id: 'actor', role: 'ADMIN', isActive: true },
  ) => {
    let transactions = 0;
    const tx = { user: { findUnique: async () => actor } };
    const db = {
      $transaction: async (fn: any) => {
        transactions++;
        return fn(tx);
      },
    };
    return {
      service: new AdminDeletionService(
        db as any,
        {} as any,
        {} as any,
        {} as any,
      ),
      count: () => transactions,
    };
  };
  it('rejects unknown entity types before querying the database', async () => {
    const { service, count } = setup();
    await expect(
      service.preview('database', 'any', request('ADMIN')),
    ).rejects.toThrow('Неизвестный');
    expect(count()).toBe(0);
  });
  it('does not allow a delegated permission matrix to grant permanent deletion', async () => {
    const { service } = setup();
    await expect(
      service.preview('participant', 'any', request('PARTICIPANT')),
    ).rejects.toThrow('только ADMIN');
  });
  it.each([
    { role: 'PARTICIPANT', isActive: true },
    { role: 'ADMIN', isActive: false },
    null,
  ])(
    'checks current account state independently of the token: %j',
    async (actor) => {
      const { service } = setup(actor);
      await expect(
        service.preview('user', 'any', request('ADMIN')),
      ).rejects.toThrow('активному ADMIN');
    },
  );
  it('reports a stage-level foreign key conflict without sending ADMIN to profile links', async () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Foreign key constraint',
      { code: 'P2003', clientVersion: '7.0.0' },
    );
    const db = { $transaction: async () => { throw error; } };
    const service = new AdminDeletionService(
      db as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(
      service.remove(
        'stage', 'stage-id',
        { confirmation: 'test stage', fingerprint: 'stale' },
        request('ADMIN'),
      ),
    ).rejects.toThrow('связанные данные этапа');
  });
  it.each([
    new Error('NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED'),
    new Prisma.PrismaClientKnownRequestError('SQL constraint', {
      code:'P2010',clientVersion:'7.0.0',meta:{code:'23514',message:'NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED'},
    }),
  ])('reports a reviewed-erasure HOLD after the database rejects destructive work', async(error) => {
    const db = { $transaction: async () => { throw error; } };
    let cleaned=false;const cleanup=()=>{cleaned=true;};
    const service=new AdminDeletionService(db as any,{} as any,{} as any,{deleteStoredObjects:cleanup} as any);
    await expect(service.remove('participant','participant-id',{confirmation:'fixture',fingerprint:'fresh'},request('ADMIN')))
      .rejects.toMatchObject({status:409,response:{code:'NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED'}});
    expect(cleaned).toBe(false);
  });
  it('takes all affected ranking locks in stable order before deleting any row', async () => {
    const order: string[] = [];
    const stop = new Error('test stops at first mutation');
    const tx = {
      $executeRaw: async () => {},
      $queryRaw: async () => [],
      entryFeeParticipationCycle:{findFirst:async()=>null},
      record: { deleteMany: async () => { order.push('first delete'); throw stop; } },
    };
    const db = { $transaction: async (fn: any) => fn(tx) };
    const ranking = {
      lockStageClass: async (_tx: unknown, stageId: string, classId: string) => {
        order.push(stageId + ':' + classId);
      },
    };
    const records={assertRussianDestructivePlan:async()=>['class-a','class-z'],
      lockRecordPair:async(_tx:unknown,series:string,classId:string)=>{order.push(series+':'+classId)}};
    const service = new AdminDeletionService(db as any, records as any, ranking as any, {} as any);
    // Isolate the ordering boundary from collection and avoid any destructive writes.
    (service as any).collect = async () => ({
      label: 'Participant', fingerprint: 'fresh',
      registrations: [{ id: 'r-z', stageId: 'stage-z' }, { id: 'r-a', stageId: 'stage-a' }],
      classes: [{ id: 'c-z', classId: 'class-z' }, { id: 'c-a', classId: 'class-a' }],
      results: [
        { id: 'result-z', registrationId: 'r-z', registrationClassId: 'c-z' },
        { id: 'result-a', registrationId: 'r-a', registrationClassId: 'c-a' },
      ],
      cars: [], records: [], measurements:{authorities:[],candidates:[]},
    });
    (service as any).assertFreshCommercialHistory = async () => {};
    await expect(service.remove('participant', 'id', { confirmation: 'Participant', fingerprint: 'fresh' }, request('ADMIN')))
      .rejects.toBe(stop);
    expect(order).toEqual(['stage-a:class-a', 'stage-z:class-z','RU:class-a','RU:class-z', 'first delete']);
  });

  it('keeps pending file cleanup durable and retries only failed object keys', async () => {
    const updates: any[] = [];
    const db = {
      auditLog: {
        findMany: async () => [
          {
            id: 'receipt',
            metadata: {
              counts: { cars: 1 },
              storageCleanupPending: true,
              objectKeys: ['file1', 'file2'],
            },
          },
        ],
        update: async (input: any) => updates.push(input),
      },
    };
    const media = {
      deleteStoredObjects: async (keys: string[]) => {
        expect(keys).toEqual(['file1', 'file2']);
        return ['file2'];
      },
    };
    const service = new AdminDeletionService(
      db as any,
      {} as any,
      {} as any,
      media as any,
    );
    await service.retryPendingStorage();
    expect(updates[0].data.metadata).toEqual({
      counts: { cars: 1 },
      storageCleanupPending: true,
      objectKeys: ['file2'],
    });
  });
});

describe('permanent user deletion authority coordination',()=>{
 const emailVerifiedAt=new Date('2026-12-30T12:00:00Z');
 const authority=(id:string)=>({id,role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt});
 const request={user:{sub:'actor',role:'ADMIN'}} as AuthenticatedRequest;
 function fixture(freshActor=authority('actor'),freshTarget=authority('target'),count=2,freshDraft:unknown=null,freshHolds:unknown[]=[],freshReadAuthorities:unknown[]=[],freshJudgeInspection:unknown[]=[],freshPartnerProposals:unknown[]=[],freshJudgeV2:unknown[]=[]){
  const order:string[]=[];const stop=new Error('stop before real mutation');let writes=0;
  const outer={
   $executeRaw:async()=>{},$queryRaw:async(sql:TemplateStringsArray,...values:unknown[])=>{const query=sql.join('?');if(query.includes('USD_LEGACY_AUTHORITY_V1')){order.push('authority-gate');return [{locked:''}];}if(query.includes('ORDER BY id')){order.push('users-lock');return values.map(id=>({id}));}if(query.includes('usd.regional_staff_hold_erase_user')){order.push('erase-marker');return [];}if(query.includes('usd.regional_staff_read_erase_user')){order.push('read-erase-marker');return [];}if(query.includes('usd.regional_judge_inspection_erase_user')){order.push('judge-erase-marker');return [];}if(query.includes('usd.partner_event_draft_erase_user')){order.push('partner-erase-marker');return [];}if(query.includes('usd.partner_event_draft_review_erase_user')){order.push('review-erase-marker');return [];}if(query.includes('usd.country_partner_admin_erase_user')){order.push('country-partner-erase-marker');return [];}if(query.includes('usd.country_judge_assignment_v2_erase_user')){order.push('judge-v2-erase-marker');return [];}if(query.includes('usd.regional_measurement_erase_kind')){order.push('measurement-domain-marker');return [];}if(query.includes('usd.regional_judge_measurement_erase_user')){order.push('measurement-user-marker');return [];}throw Error(query);},
   user:{findUnique:async({where}:any)=>{order.push('outer-actor-read');return authority(where.id)}},
   record:{deleteMany:async()=>{writes++;order.push('first-write');throw stop;}},
  };
  const fresh={$executeRaw:async()=>{},$queryRaw:async(sql:TemplateStringsArray)=>{if(sql.join('?').includes('RegionalStaffActivationHold')){order.push('fresh-holds');return freshHolds;}if(sql.join('?').includes('RegionalStaffReadAuthority')){order.push('fresh-read-authorities');return freshReadAuthorities;}if(sql.join('?').includes('RegionalJudgeInspectionAuthority')){order.push('fresh-judge-inspection');return freshJudgeInspection;}if(sql.join('?').includes('PartnerEventDraftProposal')){order.push('fresh-partner-proposals');return freshPartnerProposals;}if(sql.join('?').includes('PartnerEventDraftReview')){order.push('fresh-partner-reviews');return [];}if(sql.join('?').includes('CountryPartnerAdminAuthority')){order.push('fresh-country-partner-schema');return [{authority:false,operations:false}];}if(sql.join('?').includes('CountryPartnerCalendarZonePolicy')){order.push('fresh-country-partner-calendar-schema');return [{zones:false,publications:false,withdrawals:false,registrations:false,officials:false}];}if(sql.join('?').includes('CountryJudgeAssignmentOperation')){if(sql.join('?').includes('to_regclass')){order.push('fresh-judge-v2-schema');return [{present:freshJudgeV2.length>0}];}order.push('fresh-judge-v2-receipts');return freshJudgeV2;}if(sql.join('?').includes('RegionalJudgeMeasurementAuthority')){order.push('fresh-measurement-grants');return [];}if(sql.join('?').includes('CountryJudgeMeasurementCandidateV2')&&sql.join('?').includes('to_regclass')){order.push('fresh-v2-measurements-schema');return [{present:false}];}if(sql.join('?').includes('RegionalJudgeMeasurementCandidate')){order.push('fresh-measurements');return [];}expect(sql.join('?')).toMatch(/PartnerEventDraft(?:Authority|Operation)/);return [];},regionalStaffAssignmentDraft:{findUnique:async()=>freshDraft},user:{findUnique:async({where}:any)=>{order.push('fresh-'+where.id);return where.id==='actor'?freshActor:freshTarget;},count:async()=>{order.push('fresh-count');return count;}}};
  const db={$transaction:async(fn:any,options:any)=>{if(options.isolationLevel==='Serializable'){order.push('outer');return fn(outer);}expect(options.isolationLevel).toBe('ReadCommitted');order.push('fresh-read-committed');return fn(fresh);}};
  const records={assertRussianDestructivePlan:async()=>[],lockRecordPair:async()=>{}};
  const service=new AdminDeletionService(db as any,records as any,{} as any,{} as any);
  (service as any).collect=async()=>{order.push('collect');return {label:'target',fingerprint:'fresh',registrations:[],results:[],classes:[],cars:[],records:[],regionalStaffDraft:null,regionalStaffHolds:[],regionalStaffReadAuthorities:[],regionalJudgeInspection:[],partnerEventDrafts:{authorities:[],proposals:[],operations:[],reviews:[],countryAdminAuthorities:[],countryStageActs:[],calendar:{zoneActs:[],publicationActs:[],withdrawalActs:[],registrationActs:[],officialProtocolActs:[]}},judgeV2Assignments:[],measurements:{authorities:[],candidates:[]}};};
  (service as any).assertFreshCommercialHistory=async()=>{};
  return {service,order,writes:()=>writes,stop};
 }
 it('refuses actor revoked while SERIALIZABLE acquisition waited, before any write',async()=>{const f=fixture({...authority('actor'),isActive:false});await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:403});expect(f.order).toEqual(['outer','authority-gate','collect','users-lock','outer-actor-read','fresh-read-committed','fresh-actor']);expect(f.writes()).toBe(0);});
 it('does not trust stale last-admin count from the outer snapshot',async()=>{const f=fixture(authority('actor'),authority('target'),1);await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.order.slice(-3)).toEqual(['fresh-actor','fresh-target','fresh-count']);expect(f.writes()).toBe(0);});
 it('refuses a regional staff draft not present in the confirmed outer snapshot',async()=>{const f=fixture(authority('actor'),authority('target'),2,{role:'PARTNER',countryCode:'RU',seriesCode:'RU',stageId:null,revision:'2c113372-b1b7-4ab9-839c-c0859cfcde08'});await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.writes()).toBe(0);});
 it('refuses a hold receipt not present in the confirmed outer snapshot',async()=>{const f=fixture(authority('actor'),authority('target'),2,null,[{operationId:'fixture',userId:'target',actorId:'actor',generation:1,receiptDigest:'a'.repeat(64)}]);await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.order.at(-1)).toBe('fresh-holds');expect(f.writes()).toBe(0);});
 it('refuses a read authority receipt not present in the confirmed outer snapshot',async()=>{const f=fixture(authority('actor'),authority('target'),2,null,[],[{operationId:'fixture',userId:'target',actorId:'actor',generation:1,receiptDigest:'a'.repeat(64)}]);await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.order.at(-1)).toBe('fresh-read-authorities');expect(f.writes()).toBe(0);});
 it('refuses a judge operation authority receipt not present in the confirmed outer snapshot',async()=>{const f=fixture(authority('actor'),authority('target'),2,null,[],[],[{operationId:'fixture',userId:'target',actorId:'actor',generation:1,receiptDigest:'a'.repeat(64)}]);await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.order.at(-1)).toBe('fresh-judge-inspection');expect(f.writes()).toBe(0);});
 it('refuses partner proposal receipt changed since confirmation',async()=>{const f=fixture(authority('actor'),authority('target'),2,null,[],[],[],[{id:'proposal',ownerId:'target',revision:'r',generation:1,receiptDigest:'a'.repeat(64)}]);await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.order.at(-1)).toBe('fresh-country-partner-calendar-schema');expect(f.writes()).toBe(0);});
 it('refuses V2 judge assignment receipt changed since confirmation',async()=>{const f=fixture(authority('actor'),authority('target'),2,null,[],[],[],[],[{operationId:'fixture',assignmentId:'fixture',userId:'target',actorId:'actor',generation:1,receiptDigest:'a'.repeat(64)}]);await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toMatchObject({status:409});expect(f.order.at(-1)).toBe('fresh-judge-v2-receipts');expect(f.writes()).toBe(0);});
 it('retains existing serializable delete and only reaches mutation after fresh check',async()=>{const f=fixture();await expect(f.service.remove('user','target',{confirmation:'target',fingerprint:'fresh'},request)).rejects.toBe(f.stop);expect(f.order.slice(-25)).toEqual(['fresh-actor','fresh-target','fresh-count','fresh-holds','fresh-read-authorities','fresh-judge-inspection','fresh-partner-proposals','fresh-partner-reviews','fresh-country-partner-schema','fresh-country-partner-calendar-schema','fresh-judge-v2-schema','erase-marker','read-erase-marker','judge-erase-marker','partner-erase-marker','review-erase-marker','country-partner-erase-marker','judge-v2-erase-marker','fresh-read-committed','fresh-measurement-grants','fresh-measurements','fresh-v2-measurements-schema','measurement-domain-marker','measurement-user-marker','first-write']);expect(f.order[1]).toBe('authority-gate');});
});
