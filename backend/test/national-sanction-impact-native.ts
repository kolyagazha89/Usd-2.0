import {createHash,randomUUID} from 'node:crypto';
import type {PrismaService} from '../src/prisma/prisma.service';
import {inspectInternalNationalSanctionImpact,readInternalNationalSanctionImpact} from '../src/disqualifications/national-sanction-impact-evidence';
import {assertNationalFormatSanctionReconciled,isNationalSanctionReconciliationError} from '../src/disqualifications/national-sanction-reconciliation';
import {readNationalOfficialChainEvidence} from '../src/competition-contexts/country-official-protocol-chain-evidence';
import {verifyNationalOfficialChain} from '../src/competition-contexts/country-official-protocol-chain';

// Select expectations from the exact complete finished native migration
// inventory, never from whether a mutation happened to throw. Historical 183
// and 184 remain explicit modes; integrated 187 includes correction, title
// provenance and athlete representation. Any other or partial tree fails.
const title184={name:'20270101004000_country_sanction_title_retention',sha256:'7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5'};
const correction185={name:'20270101005000_country_official_correction_revision',sha256:'4a77b4959d107b7575637ea3d8547140834ad2bf738bfbe15c352bb036c2ca8c'};
const provenance186={name:'20270101006000_country_title_provenance',sha256:'08fbaf63af9de233cd1f057dcf1a6546524ecb0b61fec13bf0a66ed840b8f040'};
const representation187={name:'20270101007000_athlete_registration_representation_receipt',sha256:'21f76d845f0aa405e7b1122cd0fb100408e268fa1be5294d170c03f6d714cc8e'};
const correctionAlias188={name:'20270101008000_country_correction_alias_sanction_guard',sha256:'1443b5f69664e306cc9d03a890863543963d531bf9782845567d49bf4b2ef3da'};
const generalAlias189={name:'20270101009000_country_sanction_result_alias_guard',sha256:'fceb0fc5abbb617d3372c996064982c05d6194d6443d04d73899d2031c4dda6a'};
const exactInventory:Record<number,string>={
 183:'85e265d45e59de8c4450c896128088769b1e2333cb61d644d9f06d4ced35bc8e',
 184:'041e4ae8feec9c3447bc8fe1b3bb1d808ecfdc21ea3e1b7e2dd010e448b5e129',
 187:'737f272cc400af3e44ba655bdfab3bc7d6b7e55f7d93ef5b2281efe7f66a1303',
 188:'986a705fc87e0623bd0dfc7e283170e833508ea141fc1a9e73860e9c3b1882f0',
 189:'0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef',
};
async function exactTitleRetentionGuard(db:PrismaService){
 const rows=await db.$queryRaw<{name:string;sha256:string;finished:boolean}[]>`SELECT migration_name AS name,checksum AS sha256,
   finished_at IS NOT NULL AND rolled_back_at IS NULL AS finished FROM "_prisma_migrations" ORDER BY migration_name`;
 expect(rows.every(r=>r.finished===true)).toBe(true);
 expect(Object.hasOwn(exactInventory,rows.length)).toBe(true);
 const history=rows.map(({name,sha256})=>({name,sha256}));
 expect(createHash('sha256').update(JSON.stringify(history)).digest('hex')).toBe(exactInventory[rows.length]);
 expect(history.slice(183)).toEqual(rows.length===183?[]:rows.length===184?[title184]:[title184,correction185,provenance186,representation187,...(rows.length>=188?[correctionAlias188]:[]),...(rows.length===189?[generalAlias189]:[])]);
 const titleGuardInstalled=rows.length!==183,provenanceGuardInstalled=rows.length>=187;
 const [schema]=await db.$queryRaw<{functionInstalled:boolean;triggerCount:number;provenanceFunctionInstalled:boolean;provenanceTriggerCount:number}[]>`SELECT
  to_regprocedure('public.usd_country_title_sanction_history(text,text,text,text)') IS NOT NULL AS "functionInstalled",
  (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
   WHERE NOT t.tgisinternal AND t.tgenabled IN ('O','A') AND n.nspname='public' AND pn.nspname='public' AND (c.relname,t.tgname,p.proname) IN (
    ('SeasonClassification','SeasonClassification_country_title_epoch','usd_country_title_edition_epoch'),
    ('SeasonClassificationEntry','SeasonClassificationEntry_country_title_epoch','usd_country_title_entry_epoch'),
    ('ParticipantMergeRedirect','ParticipantMergeRedirect_country_title_epoch','usd_country_title_alias_epoch'),
    ('Season','Season_country_title_scope_epoch','usd_country_title_season_scope_epoch'),
    ('Stage','Stage_country_title_scope_epoch','usd_country_title_stage_scope_epoch'))) AS "triggerCount",
  to_regprocedure('public.usd_country_title_provenance_hold()') IS NOT NULL AS "provenanceFunctionInstalled",
  (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
   WHERE NOT t.tgisinternal AND t.tgenabled IN ('O','A') AND n.nspname='public' AND pn.nspname='public' AND (c.relname,t.tgname,p.proname) IN (
    ('SeasonClassification','SeasonClassification_country_title_provenance','usd_country_title_provenance_edition'),
    ('SeasonClassificationEntry','SeasonClassificationEntry_country_title_provenance','usd_country_title_provenance_entry'),
    ('Season','Season_country_title_source_retention','usd_country_title_provenance_season'),
    ('ParticipantMergeRedirect','ParticipantMergeRedirect_country_title_provenance','usd_country_title_provenance_alias'),
    ('SeasonClassification','SeasonClassification_country_title_provenance_truncate','usd_country_title_provenance_truncate'),
    ('SeasonClassificationEntry','SeasonClassificationEntry_country_title_provenance_truncate','usd_country_title_provenance_truncate'),
    ('ParticipantMergeRedirect','ParticipantMergeRedirect_country_title_provenance_truncate','usd_country_title_provenance_truncate'))) AS "provenanceTriggerCount"`;
 expect(schema).toEqual({functionInstalled:titleGuardInstalled,triggerCount:titleGuardInstalled?5:0,
  provenanceFunctionInstalled:provenanceGuardInstalled,provenanceTriggerCount:provenanceGuardInstalled?7:0});
 return {titleGuardInstalled,provenanceGuardInstalled};
}
async function requireProvenanceRefusal(p:Promise<unknown>){
 await expect(p).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{
  originalCode:'23514',originalMessage:expect.stringContaining('NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED'),
 }}}});
}
async function requireRetentionRefusal(p:Promise<unknown>){
 let error:unknown;
 try{await p;}catch(e){error=e;}
 expect(isNationalSanctionReconciliationError(error)).toBe(true);
}

/** Called only in the already guarded disposable native four-stage fixture.
 * Existing protocol rows are generated by the real official writers, not
 * seeded receipt hashes or disabled constraints. All additional rows synthetic. */
export async function assertNationalSanctionImpactNative(db:PrismaService,participantId:string,adminId:string,foreignSeasonId:string,classId:string){
 const {titleGuardInstalled,provenanceGuardInstalled}=await exactTitleRetentionGuard(db);
 const scope={countryCode:'BY',seriesCode:'USD_BY'};
 const readHistory=()=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readNationalOfficialChainEvidence(tx,scope);},{isolationLevel:'RepeatableRead'});
 const history=await readHistory(),chain=verifyNationalOfficialChain(history);
 expect(history.publicationCount).toBe(4);
 const current=chain.current.get(classId)!;
 expect(current.stageId).toBe(history.publications[2].stage.stageId);
 const stage=history.publications[2].stage;
 const firstStage=history.publications[0].stage;
 const base={action:'ISSUE' as const,participantId,scope:'STAGE' as const,stageId:stage.stageId,seasonId:null,sanctionId:null};
 const snapshot=async()=>({results:await db.result.findMany({orderBy:{id:'asc'}}),records:await db.record.findMany({orderBy:{id:'asc'}}),sanctions:await db.disqualification.findMany({orderBy:{id:'asc'}}),epoch:await db.$queryRaw`SELECT generation::text AS generation FROM "CountryOfficialSanctionEpoch"`,auditCount:await db.auditLog.count()});
 const before=await snapshot();
 const impact=await inspectInternalNationalSanctionImpact(db,scope,base);
 expect(impact).toMatchObject({status:'HOLD',authorization:'NOT_EVALUATED_INTERNAL_ONLY',writeAuthorized:false,publicationAuthorized:false,policyApproved:false,publicationCount:4,coverage:{verifiedLocalChain:true,globalCoverageVerified:false,localResultCount:1,localRecordCount:1,otherSeriesResultCount:0,otherSeriesRecordCount:0},retention:{currentGuardBlocked:true,titleOnlyGuardGap:false},hypothesis:'REMOVE_SELECTED_RESULT_ROWS_ONLY'});
 expect(impact.stages).toHaveLength(1);
 expect(impact.stages[0].places).toEqual([{resultId:current.resultId,originalPlace:1,hypotheticalPlace:null,awardBoundaryChanged:true}]);
 const alternatives=history.publications.flatMap(p=>p.results).filter(z=>z.classId===classId&&z.stageId!==stage.stageId);
 const max=alternatives.reduce((v,z)=>Number(z.value)>Number(v.value)?z:v,alternatives[0]);
 expect(impact.records).toEqual([expect.objectContaining({classId,currentRecordId:current.recordId,currentResultId:current.resultId,hypothesis:'UNIQUE_CANDIDATE',candidateResultIds:[max.resultId],affectedRecordIds:[current.recordId]})]);
 expect(await inspectInternalNationalSanctionImpact(db,scope,base)).toEqual(impact);
 const nonCurrent=await inspectInternalNationalSanctionImpact(db,scope,{...base,stageId:firstStage.stageId});
 expect(nonCurrent.records).toEqual([expect.objectContaining({classId,hypothesis:'UNCHANGED',candidateResultIds:[current.resultId]})]);
 const season=await inspectInternalNationalSanctionImpact(db,scope,{...base,scope:'SEASON',stageId:null,seasonId:stage.seasonId});
 expect(season.coverage.localResultCount).toBe(history.publications.flatMap(p=>p.results).length);
 expect(season.records.every(r=>r.hypothesis==='NO_CANDIDATE')).toBe(true);
 const format={...base,scope:'FORMAT',stageId:null};
 const global=await inspectInternalNationalSanctionImpact(db,scope,format);
 expect(global.blockers).toContain('GLOBAL_SCOPE_REQUIRES_ALL_SERIES_RECONCILIATION');
 expect(global.coverage.globalCoverageVerified).toBe(false);
 expect(global.affectedResultIds).toEqual(season.affectedResultIds);
 expect(global.evidenceDigest).not.toBe(season.evidenceDigest);
 await expect(inspectInternalNationalSanctionImpact(db,scope,{...base,stageId:'foreign-unknown'})).rejects.toMatchObject({status:409});
 await expect(inspectInternalNationalSanctionImpact(db,{countryCode:'KZ',seriesCode:'USD_BY'},base)).rejects.toMatchObject({status:409});
 await expect(inspectInternalNationalSanctionImpact(db,scope,{...base,scope:'FORMAT'})).rejects.toMatchObject({status:400});
 await expect(inspectInternalNationalSanctionImpact(db,scope,{...base,action:'REVOKE',sanctionId:randomUUID()})).rejects.toMatchObject({status:409});
 await expect(db.$transaction(tx=>readInternalNationalSanctionImpact(tx,scope,base))).rejects.toMatchObject({status:409});
 await expect(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readInternalNationalSanctionImpact(tx,scope,base);},{isolationLevel:'ReadCommitted'})).rejects.toMatchObject({status:409});
 expect(await snapshot()).toEqual(before);
 // Existing guard's native raw STAGE/SEASON/FORMAT attempts remain blocked
 // on real retained history. No sanction or result mutation succeeds.
 for(const data of [{scope:'STAGE' as const,stageId:stage.stageId},{scope:'SEASON' as const,seasonId:stage.seasonId},{scope:'FORMAT' as const}]){
  await expect(db.disqualification.create({data:{...data,participantId,issuedByUserId:adminId,reason:'Synthetic retained fixture'}})).rejects.toThrow();
 }
 expect(await snapshot()).toEqual(before);
 // An actual local published source edition names the selected athlete;
 // stage rank arithmetic still does not declare any season title decision.
 const localEdition=await db.seasonClassification.create({data:{seasonId:stage.seasonId,classId,protocolUrl:'https://example.invalid/local-synthetic-edition',publishedAt:new Date(),entries:{create:{participantId,place:1}}}});
 const localTitle=await inspectInternalNationalSanctionImpact(db,scope,base);
 expect(localTitle.titles).toMatchObject({decision:'NOT_EVALUATED',publishedEditions:[{editionId:localEdition.id,seasonId:stage.seasonId,classId,hasSubject:true,entryCount:1}]});
 expect(localTitle.evidenceDigest).not.toBe(impact.evidenceDigest);
 // A read-only repeatable-read diagnostic has one consistent historical
 // snapshot but can never be used as fresh authorization after a change.
 let ready!:()=>void,release!:()=>void;
 const started=new Promise<void>(r=>{ready=r;}),released=new Promise<void>(r=>{release=r;});
 const oldSnapshot=db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const previous=await readInternalNationalSanctionImpact(tx,scope,base);ready();await released;
  expect(await readInternalNationalSanctionImpact(tx,scope,base)).toEqual(previous);return previous;
 },{isolationLevel:'RepeatableRead',timeout:30000});
 await Promise.race([started,oldSnapshot.then(()=>{throw Error('snapshot ended before mutation');})]);
 try{
  if(provenanceGuardInstalled)await requireProvenanceRefusal(db.$executeRaw`UPDATE "SeasonClassification" SET "protocolUrl"='https://example.invalid/local-synthetic-edition-revised' WHERE id=${localEdition.id}`);
  else await db.seasonClassification.update({where:{id:localEdition.id},data:{protocolUrl:'https://example.invalid/local-synthetic-edition-revised'}});
 }finally{release();}
 expect(await oldSnapshot).toEqual(localTitle);
 const fresh=await inspectInternalNationalSanctionImpact(db,scope,base);
 expect(fresh.titles).toEqual(localTitle.titles);
 if(provenanceGuardInstalled){
  expect(fresh).toEqual(localTitle);
  expect((await db.seasonClassification.findUniqueOrThrow({where:{id:localEdition.id}})).protocolUrl).toBe(localEdition.protocolUrl);
 }else expect(fresh.evidenceDigest).not.toBe(localTitle.evidenceDigest);
 // Actual published title-EDITION evidence affects review even when not an
 // existing record. Source is deliberately synthetic; no claim it is a
 // public eligible title. Guard gap is observable with title-only storage.
 const titlePerson='sanction-impact-title-'+randomUUID();
 await db.participant.create({data:{id:titlePerson,firstName:'Synthetic',lastName:'Title'}});
 // Only the old 183 fixture can construct the historic conflict in that
 // order. In 184 new publication while an applicable ban is active is no
 // longer permitted. Do not disable triggers to seed a contradictory state.
 const oldBan=titleGuardInstalled?null:await db.disqualification.create({data:{participantId:titlePerson,issuedByUserId:adminId,scope:'FORMAT',reason:'Synthetic prior unaffected sanction'}});
 const edition=await db.seasonClassification.create({data:{seasonId:foreignSeasonId,classId,protocolUrl:'https://example.invalid/synthetic-proof',publishedAt:new Date(),entries:{create:{participantId:titlePerson,place:1}}}});
 if(titleGuardInstalled){
  await expect(db.$transaction(tx=>assertNationalFormatSanctionReconciled(tx,titlePerson))).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});
  await requireRetentionRefusal(db.disqualification.create({data:{participantId:titlePerson,issuedByUserId:adminId,scope:'FORMAT',reason:'Synthetic title-only retention attempt'}}));
  expect(await db.disqualification.count({where:{participantId:titlePerson}})).toBe(0);
 }else await expect(db.$transaction(tx=>assertNationalFormatSanctionReconciled(tx,titlePerson))).resolves.toBeUndefined();
 const titleInput=titleGuardInstalled?{...format,participantId:titlePerson}:{...format,participantId:titlePerson,action:'REVOKE',sanctionId:oldBan!.id};
 const titleImpact=await inspectInternalNationalSanctionImpact(db,scope,titleInput);
 expect(titleImpact).toMatchObject({status:'HOLD',hypothesis:titleGuardInstalled?'REMOVE_SELECTED_RESULT_ROWS_ONLY':'NOT_EVALUATED',restorationRequiresIndependentSourceEvidence:!titleGuardInstalled,affectedResultIds:[],stages:[],records:[],coverage:{otherSeriesPublishedTitleEditionCount:1},retention:{currentGuardBlocked:titleGuardInstalled,titleOnlyGuardGap:!titleGuardInstalled}});
 if(titleGuardInstalled)expect(titleImpact.blockers).not.toContain('TITLE_SOURCE_NOT_COVERED_BY_EXISTING_RETENTION_GUARD');
 else expect(titleImpact.blockers).toContain('TITLE_SOURCE_NOT_COVERED_BY_EXISTING_RETENTION_GUARD');
 // 183/184 permit a changed place, which must change the exact digest.
 // 187 instead preserves published source: assert the typed SQL refusal,
 // unchanged original place and identical fresh diagnostic.
 if(provenanceGuardInstalled)await requireProvenanceRefusal(db.$executeRaw`UPDATE "SeasonClassificationEntry" SET place=2 WHERE "classificationId"=${edition.id} AND place=1`);
 else await db.seasonClassificationEntry.update({where:{classificationId_place:{classificationId:edition.id,place:1}},data:{place:2}});
 const changed=await inspectInternalNationalSanctionImpact(db,scope,titleInput);
 if(provenanceGuardInstalled){
  expect(changed).toEqual(titleImpact);
  expect(await db.seasonClassificationEntry.findMany({where:{classificationId:edition.id},select:{participantId:true,place:true}})).toEqual([{participantId:titlePerson,place:1}]);
 }else expect(changed.evidenceDigest).not.toBe(titleImpact.evidenceDigest);
 expect(changed.coverage.otherSeriesPublishedTitleEditionCount).toBe(1);
 if(titleGuardInstalled){
  // Prove the reverse guard independently without an invalid existing
  // conflict. An athlete already under a valid FORMAT ban cannot acquire a
  // published title membership; the failed attempt leaves the edition intact.
  const reversePerson='sanction-impact-reverse-'+randomUUID();
  await db.participant.create({data:{id:reversePerson,firstName:'Synthetic',lastName:'Reverse'}});
  const reverseBan=await db.disqualification.create({data:{participantId:reversePerson,issuedByUserId:adminId,scope:'FORMAT',reason:'Synthetic prior unaffected sanction'}});
  await requireRetentionRefusal(db.seasonClassificationEntry.create({data:{classificationId:edition.id,participantId:reversePerson,place:3}}));
  expect(await db.seasonClassificationEntry.count({where:{classificationId:edition.id}})).toBe(1);
  // A separate detached record is still an explicit independent review
  // concern and must not invent reinstatement in a valid REVOKE diagnostic.
  await db.record.create({data:{classId,seriesCode:'KZ',participantId:reversePerson,value:'100.000',unit:'DB',achievedAt:new Date(),isCurrent:false}});
  const detached=await inspectInternalNationalSanctionImpact(db,scope,{...format,participantId:reversePerson,action:'REVOKE',sanctionId:reverseBan.id});
  expect(detached).toMatchObject({status:'HOLD',hypothesis:'NOT_EVALUATED',coverage:{otherSeriesRecordCount:1,unresolvedOutsideRecords:1,otherSeriesPublishedTitleEditionCount:0},retention:{currentGuardBlocked:true,titleOnlyGuardGap:false},restorationRequiresIndependentSourceEvidence:true});
  expect((await db.disqualification.findUniqueOrThrow({where:{id:reverseBan.id}})).status).toBe('ACTIVE');
 }else{
  // Preserve the exact old guard regression: the preexisting title-only
  // conflict is visible; adding detached external record independently makes
  // the existing predicate hold. No restoration can be inferred.
  await db.record.create({data:{classId,seriesCode:'KZ',participantId:titlePerson,value:'100.000',unit:'DB',achievedAt:new Date(),isCurrent:false}});
  const detached=await inspectInternalNationalSanctionImpact(db,scope,titleInput);
  expect(detached).toMatchObject({status:'HOLD',coverage:{otherSeriesRecordCount:1,unresolvedOutsideRecords:1},retention:{currentGuardBlocked:true,titleOnlyGuardGap:false},restorationRequiresIndependentSourceEvidence:true});
  expect(detached.evidenceDigest).not.toBe(changed.evidenceDigest);
  expect((await db.disqualification.findUniqueOrThrow({where:{id:oldBan!.id}})).status).toBe('ACTIVE');
 }
 expect(verifyNationalOfficialChain(await readHistory()).historyDigest).toBe(chain.historyDigest);
 // A synthetic identity redirect touching the target creates an explicit
 // arbitration HOLD, not a guessed alias-to-athlete deletion or promotion.
 const alias='sanction-impact-alias-'+randomUUID();
 await db.participant.create({data:{id:alias,firstName:'Synthetic',lastName:'Alias'}});
 await db.participantMergeRedirect.create({data:{sourceId:alias,targetId:participantId,mergedByUserId:adminId,recovery:{fixture:true}}});
 const identityHold=await inspectInternalNationalSanctionImpact(db,scope,base);
 expect(identityHold).toMatchObject({hypothesis:'NOT_EVALUATED',coverage:{identityReconciliationRequired:true},stages:[{places:[],removedResultIds:[]}]});
 expect(identityHold.blockers).toContain('ATHLETE_IDENTITY_RECONCILIATION_REQUIRED');
 expect(verifyNationalOfficialChain(await readHistory()).historyDigest).toBe(chain.historyDigest);
}
