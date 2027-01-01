/** Synthetic test-only wire construction from actual disposable Prisma rows.
 * Independent of native comparison SQL. Never used by runtime or production.
 */
import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {encodeVenueFeeManifestV2} from '../../scripts/venue-sync/venue-fee-manifest-v2.mjs';
import {signVenueFeeManifestV2} from '../../scripts/venue-sync/venue-fee-signature-v2.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fingerprint=key=>sha(key.export({type:'spki',format:'der'}));
const SCOPE=['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const pick=(v,k)=>Object.fromEntries(k.map(x=>[x,v[x]]));
function json(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(json).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+json(v[k])).join(',')+'}';}
const bytes=v=>Buffer.from(json(v),'utf8');
const sort=(a,b)=>a<b?-1:a>b?1:0;
const signatureDomain=Buffer.from('USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=3\0envelope=1\0Ed25519\0','ascii');
function artifactTariff(v,source,stageId=null){
 const row={versionId:v.id,revision:v.revision,source,stageId,hostCountryCode:v.countryCode,currencyCode:v.currencyCode,currencyExponent:v.currencyExponent,enabled:v.enabled,baseMinor:String(v.baseMinor),additionalClassMinor:String(v.additionalClassMinor)};
 return {...row,digest:sha(bytes(row))};
}
function frameHash(label,v){const b=bytes(v),n=Buffer.alloc(4);n.writeUInt32BE(b.length);return sha(Buffer.concat([Buffer.from(`USD\0USD_VENUE_FEE_JOURNAL_V2\0schema=2\0${label}\0SHA-256\0`,'ascii'),n,b]));}
export function actualWires(m,command,central,device){
 const binding={...pick(m,SCOPE),manifestSha256:sha(encodeVenueFeeManifestV2(m)),deviceSigningKeyFingerprint:m.deviceSigningKeyFingerprint,feeBaselineDigest:m.feeBaselineDigest,capabilityDigest:m.capabilityDigest};
 const previousHash=frameHash('genesis',binding),e={...command,sequence:1,previousHash,requestDigest:frameHash('command',pick(command,['operationId','actorGrantId','kind','scope','subject','expectedAssessment','payload','occurredAt','dependsOnOperationId']))};
 const hash=frameHash('event',e),journal={protocolId:'USD_VENUE_FEE_JOURNAL_V2',schemaVersion:2,scope:binding,eventCount:1,terminalEventHash:hash,events:[{...e,hash}]},wire=bytes(journal);
 const value={authorityId:binding.authorityId,epoch:binding.epoch,stageId:binding.stageId,seasonId:binding.seasonId,seriesCode:binding.seriesCode,deviceSigningKeyFingerprint:binding.deviceSigningKeyFingerprint,manifestSha256:binding.manifestSha256,feeBaselineDigest:binding.feeBaselineDigest,capabilityDigest:binding.capabilityDigest,contentSha256:sha(wire),terminalEventHash:hash,eventCount:1,journalByteLength:wire.length,sealed:true};
 const b=bytes(value),n=Buffer.alloc(4);n.writeUInt32BE(b.length);const sig=sign(null,Buffer.concat([signatureDomain,n,b]),device.privateKey);
 const commitment=Buffer.from(JSON.stringify({algorithm:'Ed25519',commitment:b.toString('base64url'),envelopeVersion:1,purpose:'USD_VENUE_RETURN_FEE_V2_COMMITMENT',schemaVersion:3,signature:sig.toString('base64url')}),'utf8');
 return {wire,manifest:signVenueFeeManifestV2(m,central.privateKey),commitment};
}
export async function makeNativeSignedVenueFixture(db,stageId,userId,registrationId,isBassRaceClass,edits={}){
 const stage=await db.stage.findUniqueOrThrow({where:{id:stageId},include:{season:true,metadata:true}});
 const country=await db.country.findUniqueOrThrow({where:{code:stage.hostCountryCode}}),p=await db.countryPartnerStageCalendarPublication.findUniqueOrThrow({where:{stageId}});
 const operations=await db.countryPartnerStageRegistrationOperation.findMany({where:{stageId}});
 const open=operations.find(x=>x.action==='OPEN'),current=operations.find(x=>x.action==='CLOSE')??open;
 const ptr=await db.stageEntryFeeTariffCurrent.findUnique({where:{stageId},include:{version:true}});
 const fee=ptr?artifactTariff(ptr.version,'STAGE',stageId):artifactTariff((await db.countryEntryFeeTariffCurrent.findUniqueOrThrow({where:{countryCode:country.code},include:{version:true}})).version,'COUNTRY');
 const central=generateKeyPairSync('ed25519'),device=generateKeyPairSync('ed25519');
 const centralPin={publicKey:central.publicKey,fingerprint:fingerprint(central.publicKey)},devicePin={publicKey:device.publicKey,fingerprint:fingerprint(device.publicKey)};
 const issuedAt=new Date().toISOString();
 const m={protocolId:'USD_VENUE_STAGE_FEE_V2',schemaVersion:2,authorityId:randomUUID(),epoch:1,packageId:randomUUID(),stageId:stage.id,seasonId:stage.seasonId,seriesCode:stage.season.seriesCode,hostCountryCode:country.code,currencyCode:country.currencyCode,currencyExponent:country.currencyExponent,centralSignerKeyId:centralPin.fingerprint,deviceSigningKeyFingerprint:devicePin.fingerprint,deviceEncryptionKeyFingerprint:'d'.repeat(64),issuedAt,operationNotAfter:new Date(Date.parse(issuedAt)+86400000).toISOString(),returnNotAfter:new Date(Date.parse(issuedAt)+3*86400000).toISOString(),schedule:{calendarDate:p.calendarDate.toISOString().slice(0,10),localTime:p.localTime,timeZone:p.timeZone,startsAt:p.startsAt.toISOString()},sportRosterDigest:'',feeBaselineDigest:'',tariff:fee,admissionRulesVersion:stage.rulesSnapshot.revisionId,capability:{operations:['COLLECT'],actorGrantDigest:''},capabilityDigest:'',previousAckHash:null,compatibleKit:{minimum:'2.0.0',maximum:'2.0.0',apiContractVersion:2}};
 const catalog=(await db.stageClass.findMany({where:{stageId,isActive:true,class:{isActive:true,direction:{isActive:true}}},include:{class:{include:{direction:true}}}})).map(c=>({classId:c.classId,isBassRace:isBassRaceClass(c.class)})).sort((a,b)=>sort(a.classId,b.classId));
 const registrations=(await db.registration.findMany({where:{stageId},include:{numbers:true,classes:true}})).sort((a,b)=>sort(a.id,b.id));
 const cycles=[],rosterRows=[];
 for(const r of registrations){
  const cycle=await db.entryFeeParticipationCycle.findFirstOrThrow({where:{registrationId:r.id},include:{state:true,countryPolicy:true,stagePolicy:true,assessments:{include:{receipts:true}}}});
  const classIds=r.classes.map(c=>c.classId).sort(sort),tariff=cycle.policySource==='COUNTRY'?artifactTariff(cycle.countryPolicy,'COUNTRY'):artifactTariff(cycle.stagePolicy,'STAGE',stageId);
  const aRows=[...cycle.assessments].sort((a,b)=>a.revision-b.revision);
  const assessmentRows=aRows.map(a=>({assessmentId:a.id,revision:a.revision,classIds:[...a.classIds].sort(sort),totalMinor:String(a.totalMinor),quoteDigest:a.quoteDigest,createdAt:a.createdAt.toISOString()}));
  const collections=aRows.flatMap(a=>a.receipts).sort((a,b)=>a.assessmentRevision-b.assessmentRevision||sort(a.operationId,b.operationId)).map(e=>({kind:e.kind,operationId:e.operationId,assessmentId:e.assessmentId,assessmentRevision:e.assessmentRevision,amountMinor:String(e.amountMinor),tender:e.tender,evidenceRef:e.evidenceRef,occurredAt:e.occurredAt?.toISOString(),recordedAt:e.recordedAt.toISOString()}));
  const subject={registrationId:r.id,carId:r.carId,cycleId:cycle.id};
  cycles.push({subject,cycleNumber:cycle.cycleNumber,registrationStatus:r.status,cycleStatus:cycle.state.status,createdAt:cycle.createdAt.toISOString(),tariff,currentAssessmentId:cycle.state.currentAssessmentId,currentRevision:cycle.state.currentRevision,classIds,assessments:assessmentRows,collections});
  const w=await db.countryNationalAdmissionWitness.findUniqueOrThrow({where:{registrationId:r.id}});
  rosterRows.push({subject:structuredClone(subject),status:r.status,participantNumber:r.participantNumber,numbers:r.numbers.map(n=>({numberId:n.id,number:n.number,isPrimary:n.isPrimary})).sort((a,b)=>sort(a.numberId,b.numberId)),classNumbers:r.classes.map(c=>({classId:c.classId,numberId:c.numberId})).sort((a,b)=>sort(a.classId,b.classId)),admissionWitness:pick(w,['registrationId','stageId','seasonId','countryCode','seriesCode','openOperationId','openRequestDigest','cycleId','assessmentId','quoteDigest','source','grantOperationId','grantReceiptDigest','requestDigest','registrationDigest','receiptDigest','releaseSha']),receiptWitnesses:aRows.flatMap(a=>a.receipts).map(e=>({operationId:e.operationId,receiptId:e.id,requestDigest:e.requestDigest})).sort((a,b)=>sort(a.operationId,b.operationId)),feeMutationCount:await db.countryNationalFeeMutation.count({where:{registrationId:r.id}}),inspectionStarted:false});
 }
 const scope=pick(m,SCOPE),artifactScope={...scope,packageId:m.packageId};
 const baseline={protocolId:'USD_VENUE_FEE_BASELINE_V2',schemaVersion:2,scope,catalog,cycles};edits.baseline?.(baseline);
 const baselineWire=bytes(baseline);m.feeBaselineDigest=sha(baselineWire);
 const roster={protocolId:'USD_VENUE_NATIONAL_FEE_ROSTER_V2',schemaVersion:2,scope:artifactScope,feeBaselineDigest:m.feeBaselineDigest,admissionRulesVersion:m.admissionRulesVersion,stage:{seriesKind:'NATIONAL',stageKind:stage.metadata?.kind??'REGULAR',stageStatus:stage.status,seasonStatus:stage.season.status,seasonActive:stage.season.isActive,stageDeleted:stage.isDeleted,officialProtocolReceiptDigest:null,revision:stage.updatedAt.toISOString(),publicationOperationId:p.operationId,registrationOperationId:current.operationId,registrationAction:current.action,openOperationId:open.operationId,openRequestDigest:open.requestDigest},registrations:rosterRows};edits.roster?.(roster);
 const rosterWire=bytes(roster);m.sportRosterDigest=sha(rosterWire);
 const actualGrant=await db.countryPartnerAdminAuthority.findFirstOrThrow({where:{userId},orderBy:{generation:'desc'}});
 const g={...pick(actualGrant,['operationId','userId','kind','generation','previousOperationId','previousReceiptDigest','calendarOperationId','calendarReceiptDigest','countryCode','seriesCode','draftRevision','policyDigest','activationReleaseSha','requestDigest','revokedSessionCount','receiptDigest']),createdAtText:actualGrant.createdAt.toISOString(),operations:['COLLECT']};
 const grants={protocolId:'USD_VENUE_NATIONAL_FEE_ACTOR_GRANTS_V2',schemaVersion:2,scope:artifactScope,sportRosterDigest:m.sportRosterDigest,feeBaselineDigest:m.feeBaselineDigest,admissionRulesVersion:m.admissionRulesVersion,grants:[g]};edits.grants?.(grants);
 const grantWire=bytes(grants);m.capability.actorGrantDigest=sha(grantWire);m.capabilityDigest=sha(bytes(m.capability));
 const touched=baseline.cycles.find(x=>x.subject.registrationId===registrationId);
 const op=randomUUID(),command={operationId:op,actorGrantId:g.operationId,kind:'COLLECT',scope,subject:touched.subject,expectedAssessment:{assessmentId:touched.currentAssessmentId,revision:touched.currentRevision},payload:{amountMinor:touched.assessments[0].totalMinor,tender:'CASH',evidenceRef:op,confirmed:true},occurredAt:issuedAt,recordedAt:issuedAt,dependsOnOperationId:null};
 const signed=actualWires(m,command,central,device);
 return {operationId:op,input:[rosterWire,grantWire,baselineWire,signed.wire,signed.manifest,centralPin,signed.commitment,devicePin]};
}
