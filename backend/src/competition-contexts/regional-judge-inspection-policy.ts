import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import {readReleaseInfo} from '../release-info';
import {draftCountryCode} from './draft-catalog-validation';
export const REGIONAL_JUDGE_INSPECTION_GATE='USD_REGIONAL_JUDGE_INSPECTION_CREATE';
export const REGIONAL_JUDGE_INSPECTION_GATE_VALUE='vehicle-inspection-create-v1';
export const REGIONAL_JUDGE_INSPECTION_RELEASE='USD_REGIONAL_JUDGE_INSPECTION_RELEASE_SHA';
export const INSPECTION_CAPABILITY='NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1' as const;
export type JudgeInspectionPolicy={countryCode:string;seriesCode:string;legalVersion:string;protocolVersion:string;rulesRevision:string;legalEvidenceDigest:string;notificationMode:'PRIVATE_RECORD_ONLY_NO_EXTERNAL_DELIVERY'};
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.@:-]{1,160}$/.test(v);
const exact=(value:unknown,keys:readonly string[])=>{if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))return null;return Object.fromEntries(keys.map(k=>[k,d[k].value]));};
export function readJudgeInspectionPolicyFile(raw:unknown,revision:string):JudgeInspectionPolicy[]|null{
 const doc=exact(raw,['releaseRevision','countries']);if(!doc||!/^[a-f0-9]{40}$/.test(revision)||doc.releaseRevision!==revision||!Array.isArray(doc.countries)||doc.countries.length<1||doc.countries.length>100)return null;
 const countries:JudgeInspectionPolicy[]=[];for(const value of doc.countries){const r=exact(value,['countryCode','seriesCode','legalVersion','protocolVersion','rulesRevision','legalEvidenceDigest','notificationMode']);if(!r||typeof r.countryCode!=='string'||r.countryCode==='RU'||typeof r.seriesCode!=='string'||! /^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)||['RU','INT'].includes(r.seriesCode)||!version(r.legalVersion)||!version(r.protocolVersion)||!version(r.rulesRevision)||!digest(r.legalEvidenceDigest)||r.notificationMode!=='PRIVATE_RECORD_ONLY_NO_EXTERNAL_DELIVERY')return null;try{if(draftCountryCode(r.countryCode)!==r.countryCode)return null;}catch{return null;}if(countries.some(c=>c.countryCode===r.countryCode||c.seriesCode===r.seriesCode))return null;countries.push({countryCode:r.countryCode,seriesCode:r.seriesCode,legalVersion:r.legalVersion,protocolVersion:r.protocolVersion,rulesRevision:r.rulesRevision,legalEvidenceDigest:r.legalEvidenceDigest,notificationMode:r.notificationMode});}return countries;
}
export function judgeInspectionReleaseRevision():string|null{const revision=readReleaseInfo().revision;return process.env.USD_VENUE_LAN_MODE!=='true'&&process.env[REGIONAL_JUDGE_INSPECTION_GATE]===REGIONAL_JUDGE_INSPECTION_GATE_VALUE&&/^[a-f0-9]{40}$/.test(revision)&&process.env[REGIONAL_JUDGE_INSPECTION_RELEASE]===revision?revision:null;}
export function requireJudgeInspectionRelease(){const r=judgeInspectionReleaseRevision();if(!r)throw new ServiceUnavailableException({code:'REGIONAL_JUDGE_INSPECTION_CREATE_DISABLED',message:'Региональная инспекция отключена'});return r;}
/** Image-owned reviewed legal policy file; absent by default. Never accepts
 * a client-supplied policy/evidence digest or an environment file path. */
export function requireJudgeInspectionPolicy(countryCode:string,seriesCode:string,revision=requireJudgeInspectionRelease()):JudgeInspectionPolicy{
 let countries:JudgeInspectionPolicy[]|null=null;try{const raw=readFileSync(resolve(process.cwd(),'usd-regional-judge-inspection-policy.json'),'utf8');if(raw.length<=65536)countries=readJudgeInspectionPolicyFile(JSON.parse(raw),revision);}catch{/* missing/unreviewed policy is HOLD */}
 const selected=countries?.find(c=>c.countryCode===countryCode&&c.seriesCode===seriesCode);if(!selected)throw new ForbiddenException({code:'REGIONAL_JUDGE_LEGAL_POLICY_UNAVAILABLE',message:'Правила и документы страны не подтверждены'});return selected;
}
export function judgeInspectionPolicyDigest(policy:JudgeInspectionPolicy){return createHash('sha256').update(JSON.stringify(['usd-regional-judge-inspection-policy',1,INSPECTION_CAPABILITY,policy.countryCode,policy.seriesCode,policy.legalVersion,policy.protocolVersion,policy.rulesRevision,policy.legalEvidenceDigest,policy.notificationMode,['PUBLISHED_ACTIVE_STAGE','EXACT_NON_RU_NATIONAL_STAGE','NO_FEE_STAGE','PREEXISTING_CONSENTED_REGISTRATION','CREATE_ONCE','NO_EXISTING_RESULT','NO_GLOBAL_ROLE','NO_RESULT_WRITE']])).digest('hex');}
