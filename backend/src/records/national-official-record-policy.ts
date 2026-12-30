import {isProxy} from 'node:util/types';
import {draftCountryCode} from '../competition-contexts/draft-catalog-validation';
import {isRecordClassExcluded} from './record-publication';

/** Pure, internal candidate only. No Prisma, controller, side effects, actual
 * gate or release authorization. No policy approval is inferred from consensus.
 * A later writer must freshly read all exact rows under its transaction locks. */
type Scope={seriesCode:string;countryCode:string;classId:string;classCode:string;className:string;directionName:string;unit:'DB'|'MPS'|'OTHER'};
type Score={id:string;seriesCode:string;classId:string;seasonId:string;stageId:string;value:string;unit:string;stageDate:string;createdAt:string;canonical:boolean;registrationActive:boolean;isHistorical:boolean;verificationStatus:'NOT_REQUIRED'|'PENDING'|'VERIFIED';publishedEligible:boolean;formatBanned:boolean;seasonBanned:boolean;stageBanned:boolean;isBest:boolean};
type RecordRow={id:string;seriesCode:string;classId:string;resultId:string|null;canonical:boolean;isCurrent:boolean;isManualOverride:boolean;refresh:boolean};
type Action={kind:'CLEAR_CURRENT_RECORDS';ids:string[]}|{kind:'CLEAR_BEST_RESULTS';ids:string[]}|{kind:'SET_WINNER_RECORD_FROM_LOCKED_SOURCE';resultId:string;recordId:string|null;manual:boolean}|{kind:'SET_WINNER_BEST_RESULT';resultId:string};
type Net={winnerId:string|null;clearRecordIds:string[];clearBestIds:string[];recordAction:{recordId:string|null;resultId:string;manual:boolean;needsWrite:boolean}|null;setBestId:string|null};
const LIMIT=5000;
const digestId=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const series=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x)&&!['RU','INT'].includes(x);
const country=(x:unknown):x is string=>{try{return typeof x==='string'&&x!=='RU'&&draftCountryCode(x)===x;}catch{return false;}};
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=250&&!/[\p{Cc}\p{Cf}]/u.test(x);
const unit=(x:unknown):x is Scope['unit']=>typeof x==='string'&&['DB','MPS','OTHER'].includes(x);
const decimal=(x:unknown):x is string=>typeof x==='string'&&/^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(x);
const time=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;
 const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))return null;
 return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
function dense(value:unknown):unknown[]|null{
 if(!value||typeof value!=='object'||isProxy(value)||!Array.isArray(value))return null;
 if(value.length>LIMIT)return null;
 const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==value.length+1)return null;
 const rows:unknown[]=[];for(let i=0;i<value.length;i++){const p=d[String(i)];if(!p||!p.enumerable||!Object.hasOwn(p,'value'))return null;rows.push(p.value);}return rows;
}
function readScope(x:unknown):Scope|null{
 const r=exact(x,['seriesCode','countryCode','classId','classCode','className','directionName','unit']);
 if(!r||!series(r.seriesCode)||!country(r.countryCode)||!digestId(r.classId)||![r.classCode,r.className,r.directionName].every(label)||!unit(r.unit))return null;return r as Scope;
}
function readScore(x:unknown,s:Scope):Score|null{
 const r=exact(x,['id','seriesCode','classId','seasonId','stageId','value','unit','stageDate','createdAt','canonical','registrationActive','isHistorical','verificationStatus','publishedEligible','formatBanned','seasonBanned','stageBanned','isBest']);
 if(!r||!digestId(r.id)||!digestId(r.seasonId)||!digestId(r.stageId)||r.seriesCode!==s.seriesCode||r.classId!==s.classId||r.unit!==s.unit||!decimal(r.value)||!time(r.stageDate)||!time(r.createdAt)||r.canonical!==true||
   ![r.registrationActive,r.isHistorical,r.publishedEligible,r.formatBanned,r.seasonBanned,r.stageBanned,r.isBest].every(x=>typeof x==='boolean')||
   (typeof r.verificationStatus!=='string'||!['NOT_REQUIRED','PENDING','VERIFIED'].includes(r.verificationStatus)))return null;
 return r as Score;
}
function readRecord(x:unknown,s:Scope):RecordRow|null{
 const r=exact(x,['id','seriesCode','classId','resultId','canonical','isCurrent','isManualOverride','refresh']);
 if(!r||!digestId(r.id)||r.seriesCode!==s.seriesCode||r.classId!==s.classId||r.resultId!==null&&!digestId(r.resultId)||r.canonical!==true||![r.isCurrent,r.isManualOverride,r.refresh].every(x=>typeof x==='boolean'))return null;
 return r as RecordRow;
}
function numeric(x:string){const [whole,fraction='']=x.replace(/^-/,'').split('.');return (BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0')))*(x.startsWith('-')?-1n:1n);}
function ordered(rows:Score[]){
 // SQL remains authoritative for final ID collation tie-break. Never replace
 // its order with JS localeCompare or numerical Number conversion. Verify
 // preceding numeric/stage date/creation keys and reject reordered evidence.
 for(let i=1;i<rows.length;i++){const a=rows[i-1],b=rows[i],va=numeric(a.value),vb=numeric(b.value);
  if(va<vb||va===vb&&(a.stageDate>b.stageDate||a.stageDate===b.stageDate&&a.createdAt>b.createdAt))return false;
 }
 return true;
}
function eligible(r:Score,publication:boolean,formatGlobal:boolean){
 return r.registrationActive&&(!r.isHistorical||r.verificationStatus==='VERIFIED')&&
 !r.seasonBanned&&!r.stageBanned&&(!formatGlobal||!r.formatBanned)&&
 (!publication||r.publishedEligible&&['NOT_REQUIRED','VERIFIED'].includes(r.verificationStatus));
}
function net(rows:Score[],records:RecordRow[],publication:boolean,formatGlobal:boolean):Net{
 const manual=records.find(r=>r.isCurrent&&r.isManualOverride&&r.resultId!==null);
 const manualWinner=manual&&rows.find(r=>r.id===manual.resultId&&eligible(r,publication,formatGlobal));
 const winner=manualWinner??rows.find(r=>eligible(r,publication,formatGlobal));
 const existing=winner?records.find(r=>r.resultId===winner.id):undefined;
 return {winnerId:winner?.id??null,
  clearRecordIds:records.filter(r=>r.isCurrent&&r.id!==existing?.id).map(r=>r.id).sort(),
  clearBestIds:rows.filter(r=>r.isBest&&r.id!==winner?.id).map(r=>r.id).sort(),
  recordAction:winner?{recordId:existing?.id??null,resultId:winner.id,manual:!!manualWinner,
    needsWrite:!existing||!existing.isCurrent||existing.refresh||existing.isManualOverride!==!!manualWinner}:null,
  setBestId:winner&&!winner.isBest?winner.id:null};
}
function operations(n:Net):Action[]{
 const out:Action[]=[];
 if(n.clearRecordIds.length)out.push({kind:'CLEAR_CURRENT_RECORDS',ids:n.clearRecordIds});
 if(n.clearBestIds.length)out.push({kind:'CLEAR_BEST_RESULTS',ids:n.clearBestIds});
 if(n.recordAction?.needsWrite)out.push({kind:'SET_WINNER_RECORD_FROM_LOCKED_SOURCE',resultId:n.recordAction.resultId,recordId:n.recordAction.recordId,manual:n.recordAction.manual});
 if(n.setBestId)out.push({kind:'SET_WINNER_BEST_RESULT',resultId:n.setBestId});
 return out;
}
/** Four comparison branches, no official policy selected. Ignoring global
 * FORMAT here is only a counterfactual sensitivity check, not an available
 * national sanction policy (schema has no national FORMAT identity).
 * Operations are structural and non-executable; notes, personal data and
 * Record canonical payload must be freshly loaded by a reviewed writer. */
export function compareNationalOfficialRecordPolicies(scope:unknown,rawScores:unknown,rawRecords:unknown){
 const s=readScope(scope),base={status:'HOLD' as const,writeAuthorized:false as const,activationAuthorized:false as const,policyApproved:false as const,
  seriesCode:s?.seriesCode??null,classId:s?.classId??null,capability:'NATIONAL_RECORD_MUTATION_CANDIDATE_COMPARISON_V1' as const};
 const permanent=['NATIONAL_OFFICIAL_RECORD_POLICY_UNAPPROVED','NATIONAL_WRITER_LOCK_COVERAGE_UNPROVEN','DURABLE_OPERATION_RECEIPT_NOT_INSTALLED'] as const;
 const blocked=(reason:string)=>({...base,blockers:[reason,...permanent],writerParity:null,publishedOnly:null,consensusOperations:null});
 if(!s)return blocked('INVALID_NATIONAL_SCOPE');
 if(isRecordClassExcluded({code:s.classCode,name:s.className,direction:{name:s.directionName}}))return blocked('BASSRACE_NOT_RECORD_ELIGIBLE');
 const scores=dense(rawScores),recordRows=dense(rawRecords);if(!scores||!recordRows)return blocked('PAIR_TOO_LARGE_OR_INVALID');
 const rows=scores.map(r=>readScore(r,s)),records=recordRows.map(r=>readRecord(r,s));
 if(rows.some(r=>!r)||records.some(r=>!r))return blocked('CONTRADICTORY_PROVENANCE');
 const c=rows as Score[],rr=records as RecordRow[],ids=new Set(c.map(r=>r.id)),links=rr.filter(r=>r.resultId!==null);
 if(ids.size!==c.length||new Set(rr.map(r=>r.id)).size!==rr.length||new Set(links.map(r=>r.resultId)).size!==links.length||links.some(r=>!ids.has(r.resultId!))||!ordered(c))return blocked('INCONSISTENT_PAIR');
 if(rr.some(r=>r.isCurrent&&r.resultId===null))return blocked('DETACHED_CURRENT_REQUIRES_EXPLICIT_RECONCILIATION');
 if(rr.filter(r=>r.isCurrent&&r.isManualOverride).length>1)return blocked('MULTIPLE_MANUAL_CURRENT_RECORDS');
 const writerParity=net(c,rr,false,true),publishedOnly=net(c,rr,true,true);
 const counterfactualWriter=net(c,rr,false,false),counterfactualPublished=net(c,rr,true,false);
 const same=(a:Net,b:Net)=>JSON.stringify(a)===JSON.stringify(b);
 const reasons:string[]=[];
 if(!same(writerParity,publishedOnly)||!same(counterfactualWriter,counterfactualPublished))reasons.push('PUBLICATION_POLICY_CHANGES_NET_STATE');
 if(!same(writerParity,counterfactualWriter)||!same(publishedOnly,counterfactualPublished))reasons.push('FORMAT_SCOPE_POLICY_CHANGES_NET_STATE');
 return {...base,blockers:[...reasons,...permanent],writerParity,publishedOnly,
  consensusOperations:reasons.length?null:operations(writerParity)};
}
