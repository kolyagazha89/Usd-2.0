export const intakeBase='/competition-contexts/partner/national-intake';
export const intakeEnabled=(gate:unknown,venue:boolean)=>gate==='country-national-intake-v2'&&!venue;
export type Scope={countryCode:string;seriesCode:string;stageId:string};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const validId=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=250&&!/[\p{Cc}\p{Bidi_Control}]/u.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const amount=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9]\d{0,15})$/.test(x)&&BigInt(x)<=BigInt(Number.MAX_SAFE_INTEGER);
const number=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const sameScope=(raw:Record<string,unknown>,scope:Scope)=>raw.stageId===scope.stageId&&raw.countryCode===scope.countryCode&&raw.seriesCode===scope.seriesCode;
export function capability(raw:unknown,scope:Scope){
 if(!obj(raw)||raw.stageId!==scope.stageId||raw.countryCode!==scope.countryCode||raw.seriesCode!==scope.seriesCode||raw.onlinePaymentAuthorized!==false||typeof raw.registrationAuthorized!=='boolean'||typeof raw.paymentAuthorized!=='boolean')return null;
 return {registration:raw.registrationAuthorized,payment:raw.paymentAuthorized};
}
export type RulesSnapshot={revisionId:string;blocks:({kind:'heading'|'paragraph'|'list-item';text:string}|{kind:'table';rows:string[][]})[]};
export function parseRulesSnapshot(raw:unknown):RulesSnapshot|null{
 if(!obj(raw)||!label(raw.revisionId)||!Array.isArray(raw.blocks)||!raw.blocks.length||raw.blocks.length>10000||JSON.stringify(raw).length>1000000)return null;
 const blocks:RulesSnapshot['blocks']=[];
 function text(block:Record<string,unknown>){if(Array.isArray(block.runs)&&block.runs.length)return block.runs.every(run=>obj(run)&&typeof run.text==='string')?block.runs.map(run=>(run as {text:string}).text).join(''):null;return typeof block.text==='string'?block.text:null;}
 for(const block of raw.blocks){
  if(!obj(block))return null;
  if(block.type==='table'){
   if(!Array.isArray(block.rows)||block.rows.length>1000)return null;
   const rows:string[][]=[];
   for(const [i,row] of block.rows.entries()){if(!Array.isArray(row)||row.length>100||row.some(cell=>typeof cell!=='string'))return null;
    const runs=Array.isArray(block.cellRuns)?block.cellRuns[i]:null;
    const cells=row.map((cell,j)=>Array.isArray(runs)&&Array.isArray(runs[j])?text({runs:runs[j],text:cell}):cell);
    if(cells.some(cell=>cell===null))return null;rows.push(cells as string[]);
   }
   blocks.push({kind:'table',rows});
  }else if(block.type==='heading'||block.type==='paragraph'||block.type==='list-item'){
   const content=text(block);if(content===null)return null;blocks.push({kind:block.type,text:content});
  }else return null;
 }
 return {revisionId:raw.revisionId,blocks};
}
export type Lookup={participant:{id:string;displayName:string};cars:{id:string;brand:string;model:string;configurations:{id:string;name:string;version:number}[]}[];classes:{id:string;name:string}[];registrations:(FeeDetails&{carId:string})[];rulesSnapshot:RulesSnapshot};
export function parseLookup(raw:unknown,scope:Scope):Lookup|null {
 if(!obj(raw)||!sameScope(raw,scope)||!obj(raw.participant)||!validId(raw.participant.id)||!label(raw.participant.displayName)||!Array.isArray(raw.cars)||raw.cars.length>64||!Array.isArray(raw.classes)||raw.classes.length>128||!Array.isArray(raw.registrations)||raw.registrations.length>64)return null;
 const rulesSnapshot=parseRulesSnapshot(raw.rulesSnapshot);if(!rulesSnapshot)return null;
 const cars:Lookup['cars']=[],classes:Lookup['classes']=[],ids=new Set<string>(),classIds=new Set<string>();
 for(const car of raw.cars){if(!obj(car)||!validId(car.id)||ids.has(car.id)||!label(car.brand)||!label(car.model)||!Array.isArray(car.configurations)||car.configurations.length>128)return null;ids.add(car.id);
  const configurations:Lookup['cars'][number]['configurations']=[],versions=new Set<string>();
  for(const c of car.configurations){if(!obj(c)||!validId(c.id)||versions.has(c.id)||!label(c.name)||!number(c.version))return null;versions.add(c.id);configurations.push({id:c.id,name:c.name,version:c.version});}
  cars.push({id:car.id,brand:car.brand,model:car.model,configurations});
 }
 for(const c of raw.classes){if(!obj(c)||!validId(c.id)||classIds.has(c.id)||!label(c.name))return null;classIds.add(c.id);classes.push({id:c.id,name:c.name});}
  const registrations:(FeeDetails&{carId:string})[]=[],seenReg=new Set<string>();
 for(const record of raw.registrations){const parsed=parseDetails(record,scope);if(!parsed||seenReg.has(parsed.registrationId)||!obj(record)||!validId(record.carId))return null;seenReg.add(parsed.registrationId);registrations.push({...parsed,carId:record.carId})}
 return {participant:{id:raw.participant.id,displayName:raw.participant.displayName},cars,classes,registrations,rulesSnapshot};
}
export type QuoteInput={stageId:string;participantId:string;carId:string;classIds:string[];configurationVersionId:string};
export type Money={totalMinor:string;currencyCode:string;currencyExponent:number};
export function money(raw:unknown):Money|null{
 if(!obj(raw)||!amount(raw.totalMinor)||typeof raw.currencyCode!=='string'||!/^[A-Z]{3}$/.test(raw.currencyCode)||typeof raw.currencyExponent!=='number'||!Number.isInteger(raw.currencyExponent)||raw.currencyExponent<0||raw.currencyExponent>4)return null;
 return {totalMinor:raw.totalMinor,currencyCode:raw.currencyCode,currencyExponent:raw.currencyExponent};
}
type Line={kind:'BASE'|'ADDITIONAL_CLASS';quantity:number;unitMinor:string;totalMinor:string};
export type Quote=Money&{quoteDigest:string;lines:Line[]};
export function parseQuote(raw:unknown,body:QuoteInput,scope:Scope):Quote|null {
 const price=money(raw);if(!price||!obj(raw)||!sameScope(raw,scope)||raw.stageId!==body.stageId||raw.participantId!==body.participantId||raw.carId!==body.carId||raw.configurationVersionId!==body.configurationVersionId||!Array.isArray(raw.classIds)||raw.classIds.length!==body.classIds.length||!body.classIds.every(c=>(raw.classIds as unknown[]).includes(c))||!digest(raw.quoteDigest))return null;
 if(!Array.isArray(raw.lines)||raw.lines.length!==(body.classIds.length===1?1:2))return null;
 const lines:Line[]=[];let total=0n;
 for(const [index,line] of raw.lines.entries()){
  if(!obj(line)||line.kind!==(index===0?'BASE':'ADDITIONAL_CLASS')||line.quantity!==(index===0?1:body.classIds.length-1)||!amount(line.unitMinor)||!amount(line.totalMinor)||BigInt(line.unitMinor)*BigInt(line.quantity as number)!==BigInt(line.totalMinor))return null;
  total+=BigInt(line.totalMinor);lines.push({kind:line.kind as Line['kind'],quantity:line.quantity as number,unitMinor:line.unitMinor,totalMinor:line.totalMinor});
 }
 return total===BigInt(price.totalMinor)?{...price,quoteDigest:raw.quoteDigest,lines}:null;
}
export type FeeDetails=Money&{registrationId:string;stageId:string;participantNumber:number;assessmentRevision:number;quoteDigest:string;paidMinor:string;dueMinor:string;paymentAuthorized:boolean};
export function parseDetails(raw:unknown,scope:Scope,registrationId?:string):FeeDetails|null{
 const price=money(raw);
 if(!price||!obj(raw)||!sameScope(raw,scope)||!validId(raw.registrationId)||registrationId!==undefined&&raw.registrationId!==registrationId||!number(raw.participantNumber)||typeof raw.paymentAuthorized!=='boolean'||raw.onlinePaymentAuthorized!==false||!number(raw.assessmentRevision)||!digest(raw.quoteDigest)||!amount(raw.paidMinor)||!amount(raw.dueMinor)||BigInt(raw.paidMinor)+BigInt(raw.dueMinor)!==BigInt(price.totalMinor))return null;
 return {...price,stageId:scope.stageId,registrationId:raw.registrationId,participantNumber:raw.participantNumber,assessmentRevision:raw.assessmentRevision,quoteDigest:raw.quoteDigest,paidMinor:raw.paidMinor,dueMinor:raw.dueMinor,paymentAuthorized:raw.paymentAuthorized};
}
export type Tender='CASH'|'BANK_TRANSFER';
export function paymentBody(details:FeeDetails,tender:Tender|'' ,operationId:string){
 if(!details.paymentAuthorized||(tender!=='CASH'&&tender!=='BANK_TRANSFER')||details.dueMinor==='0'||!validId(operationId))return null;
 return {stageId:details.stageId,registrationId:details.registrationId,assessmentRevision:details.assessmentRevision,quoteDigest:details.quoteDigest,amountMinor:details.dueMinor,tender,operationId,confirmed:true};
}
