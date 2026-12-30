type Row=Record<string,unknown>;
const obj=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const code=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z]{2}$/.test(x);
const name=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=160;
export type SeasonSeriesOption={code:string;name:string;kind:'NATIONAL'|'INTERNATIONAL';countryCode:string|null};
export function seasonSeriesOptions(countries:unknown,international:unknown):SeasonSeriesOption[]{
 if(!Array.isArray(countries)||!Array.isArray(international))return [];
 const result:SeasonSeriesOption[]=[];
 for(const row of countries)if(obj(row)&&code(row.seriesCode)&&row.seriesCode!=='INT'&&iso(row.countryCode)&&name(row.seriesName))result.push({code:row.seriesCode,name:row.seriesName,kind:'NATIONAL',countryCode:row.countryCode});
 for(const row of international)if(obj(row)&&code(row.code)&&row.code!=='RU'&&name(row.name))result.push({code:row.code,name:row.name,kind:'INTERNATIONAL',countryCode:null});
 const counts=new Map<string,number>();for(const row of result)counts.set(row.code,(counts.get(row.code)??0)+1);
 return result.filter(row=>counts.get(row.code)===1);
}
export function seasonYearInput(value:string):number|null{return /^\d{4}$/.test(value)&&Number(value)>=2000&&Number(value)<=3000?Number(value):null;}
type Result={title:string;description:string;status:'existing'|'blocked'|'available'};
export function parseSeasonYearReadiness(value:unknown,expected:SeasonSeriesOption,year:number):Result|null{
 if(!obj(value)||value.version!==1||value.capability!=='READ_ONLY_SEASON_YEAR_PREFLIGHT'||value.readOnly!==true||value.createAuthorized!==false||value.foreignDraftWritesEnabled!==false||value.seriesCode!==expected.code||value.seriesKind!==expected.kind||value.countryCode!==expected.countryCode||value.year!==year||value.normalizedYearKeyPresent!==true||typeof value.globalYearKeyPresent!=='boolean'||typeof value.occupiedByOtherSeries!=='boolean'||typeof value.seriesEnabled!=='boolean'||(expected.kind==='NATIONAL'?typeof value.countryEnabled!=='boolean':value.countryEnabled!==null))return null;
 const foreign=expected.code!=='RU',global=value.globalYearKeyPresent;
 if(value.status==='EXACT_SCOPE_CONFLICT'){
  const row=value.exactSeason;
  if(!obj(row)||row.seriesCode!==expected.code||row.year!==year||typeof row.id!=='string'||row.id.length===0||!['DRAFT','ACTIVE','ARCHIVED'].includes(String(row.status))||typeof row.isActive!=='boolean')return null;
  return {title:`Сезон ${year} уже существует`,description:'В одной серии допускается только один сезон с таким годом.',status:'existing'};
 }
 if(value.exactSeason!==null)return null;
 if(value.status==='GLOBAL_YEAR_CONTRACT_REQUIRED'&&global&&(foreign||value.occupiedByOtherSeries))return {title:'Разделение сезонов ещё не включено',description:'Действует общее ограничение по году. Создавать сезон в этой серии пока нельзя.',status:'blocked'};
 if(value.status==='FOREIGN_DRAFT_WRITES_NOT_ENABLED'&&foreign&&!global)return {title:'Год свободен в этой серии',description:'Создание отдельных черновиков ещё отключено. Проверка не создаёт сезон.',status:'blocked'};
 if(value.status==='RU_AVAILABLE'&&!foreign&&(!global||!value.occupiedByOtherSeries))return {title:`Год ${year} свободен в России`,description:'Сезон создаётся в обычном разделе «Сезоны». Здесь только проверка.',status:'available'};
 return null;
}

export type ScopedSeason={id:string;year:number;name:string;status:'DRAFT'|'ACTIVE'|'ARCHIVED';isActive:boolean;stageCount:number};
export function parseScopedSeasonCatalog(value:unknown,expected:SeasonSeriesOption,page:number):{items:ScopedSeason[];total:number;pages:number}|null{
 if(!obj(value)||value.version!==1||value.capability!=='READ_ONLY_SEASON_CATALOG'||value.readOnly!==true||!obj(value.series)||value.series.code!==expected.code||value.series.kind!==expected.kind||value.series.countryCode!==expected.countryCode||!obj(value.pagination)||value.pagination.page!==page||value.pagination.limit!==30||typeof value.pagination.total!=='number'||!Number.isSafeInteger(value.pagination.total)||value.pagination.total<0||value.pagination.pages!==Math.ceil(value.pagination.total/30)||!Array.isArray(value.items)||value.items.length>30||value.items.length>value.pagination.total)return null;
 const expectedCount=Math.min(30,Math.max(0,value.pagination.total-(page-1)*30));
 if(value.items.length!==expectedCount)return null;
 const ids=new Set<string>(),years=new Set<number>(),items:ScopedSeason[]=[];
 for(const row of value.items){
  if(!obj(row)||row.seriesCode!==expected.code||typeof row.id!=='string'||row.id.length===0||row.id.length>256||ids.has(row.id)||typeof row.year!=='number'||!Number.isInteger(row.year)||row.year<2000||row.year>3000||years.has(row.year)||!name(row.name)||(row.status!=='DRAFT'&&row.status!=='ACTIVE'&&row.status!=='ARCHIVED')||typeof row.isActive!=='boolean'||typeof row.stageCount!=='number'||!Number.isSafeInteger(row.stageCount)||row.stageCount<0)return null;
  ids.add(row.id);years.add(row.year);items.push({id:row.id,year:row.year,name:row.name,status:row.status,isActive:row.isActive,stageCount:row.stageCount});
 }
 return {items,total:value.pagination.total,pages:Math.ceil(value.pagination.total/30)};
}

export type ScopedStage={id:string;seasonId:string;seriesCode:string;stageNumber:number;name:string;city:string|null;date:string;hostCountryCode:string|null;status:'DRAFT'|'PUBLISHED'|'COMPLETED'|'CANCELLED';registrationOpen:boolean;kind:'OPENING'|'REGULAR'|'FINAL'|'WINTER_CUP'|null;isActiveFinal:boolean;schedule:unknown};
export function parseScopedStageCatalog(value:unknown,expected:SeasonSeriesOption,season:Pick<ScopedSeason,'id'|'year'>,page:number):{items:ScopedStage[];total:number;pages:number}|null{
 if(!obj(value)||value.version!==1||value.capability!=='READ_ONLY_STAGE_CATALOG'||value.readOnly!==true||!obj(value.series)||value.series.code!==expected.code||value.series.kind!==expected.kind||value.series.countryCode!==expected.countryCode||!obj(value.season)||value.season.id!==season.id||value.season.year!==season.year||value.season.seriesCode!==expected.code||!obj(value.pagination)||value.pagination.page!==page||value.pagination.limit!==30||typeof value.pagination.total!=='number'||!Number.isSafeInteger(value.pagination.total)||value.pagination.total<0||value.pagination.pages!==Math.ceil(value.pagination.total/30)||!Array.isArray(value.items)||value.items.length!==Math.min(30,Math.max(0,value.pagination.total-(page-1)*30)))return null;
 const ids=new Set<string>(),numbers=new Set<number>(),items:ScopedStage[]=[];
 for(const row of value.items){
  if(!obj(row)||row.seriesCode!==expected.code||row.seasonId!==season.id||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(row.id)||ids.has(row.id)||typeof row.stageNumber!=='number'||!Number.isSafeInteger(row.stageNumber)||row.stageNumber<1||numbers.has(row.stageNumber)||(typeof row.name!=='string'||row.name.length>160)||(row.city!==null&&(typeof row.city!=='string'||row.city.length>160))||typeof row.date!=='string'||!Number.isFinite(Date.parse(row.date))||new Date(row.date).toISOString()!==row.date||(row.hostCountryCode!==null&&!iso(row.hostCountryCode))||(row.status!=='DRAFT'&&row.status!=='PUBLISHED'&&row.status!=='COMPLETED'&&row.status!=='CANCELLED')||typeof row.registrationOpen!=='boolean'||(row.kind!==null&&row.kind!=='OPENING'&&row.kind!=='REGULAR'&&row.kind!=='FINAL'&&row.kind!=='WINTER_CUP')||typeof row.isActiveFinal!=='boolean'||(row.isActiveFinal&&(row.kind!=='FINAL'||(row.status!=='PUBLISHED'&&row.status!=='COMPLETED')))||!Object.hasOwn(row,'schedule'))return null;
  ids.add(row.id);numbers.add(row.stageNumber);items.push({id:row.id,seasonId:season.id,seriesCode:expected.code,stageNumber:row.stageNumber,name:row.name,city:row.city,date:row.date,hostCountryCode:row.hostCountryCode,status:row.status,registrationOpen:row.registrationOpen,kind:row.kind,isActiveFinal:row.isActiveFinal,schedule:row.schedule});
 }
 return {items,total:value.pagination.total,pages:Math.ceil(value.pagination.total/30)};
}

export type InternationalStageKind='REGULAR'|'FINAL';
const finalSlots=['FREE','DRAFT_FINAL_PRESENT','ACTIVE_FINAL_PRESENT','REQUIRES_RECONCILIATION'] as const;
const internationalBlockers=['INTERNATIONAL_DRAFT_NOT_INACTIVE','HOST_COUNTRY_DISABLED','HOST_COUNTRY_REGISTRY_INVALID','FINAL_SLOT_NOT_READY','INTERNATIONAL_HOST_APPROVAL_REQUIRED'] as const;
export type InternationalBlocker=typeof internationalBlockers[number];
export type InternationalFinalSlot=typeof finalSlots[number];
export function parseInternationalHostPreflight(value:unknown,expected:SeasonSeriesOption,season:Pick<ScopedSeason,'id'|'year'>,host:string,kind:InternationalStageKind):{hostName:string;countries:{code:string;isEnabled:boolean}[];hostParticipates:boolean;blockers:InternationalBlocker[];finalSlot:{status:InternationalFinalSlot;activeFinalCount:number;draftFinalCount:number}|null}|null{
 if(expected.kind!=='INTERNATIONAL'||!obj(value)||value.version!==1||value.capability!=='READ_ONLY_INTERNATIONAL_HOST_PREFLIGHT'||value.readOnly!==true||value.createAuthorized!==false||value.publishAuthorized!==false||!obj(value.season)||value.season.id!==season.id||value.season.seriesCode!==expected.code||value.season.year!==season.year||(value.season.status!=='DRAFT'&&value.season.status!=='ACTIVE'&&value.season.status!=='ARCHIVED')||typeof value.season.isActive!=='boolean'||typeof value.season.seriesEnabled!=='boolean'||!obj(value.hostCountry)||value.hostCountry.code!==host||!name(value.hostCountry.name)||typeof value.hostCountry.isEnabled!=='boolean'||value.stageKind!==kind||!obj(value.participation)||value.participation.authorizesHosting!==false||typeof value.participation.hostListedForParticipation!=='boolean'||!Array.isArray(value.participation.configuredCountries)||value.participation.configuredCountries.length>249||!obj(value.hostApproval)||value.hostApproval.status!=='TRUSTED_PROOF_MISSING'||!Array.isArray(value.blockingReasons)||!value.blockingReasons.includes('INTERNATIONAL_HOST_APPROVAL_REQUIRED')||new Set(value.blockingReasons).size!==value.blockingReasons.length||!value.blockingReasons.every(x=>internationalBlockers.includes(x)))return null;
 const national=value.hostCountry.nationalSeriesCode;
 if((national!==null&&(!code(national)||national==='INT'||(host==='RU'?national!=='RU':national==='RU')))||value.blockingReasons.includes('HOST_COUNTRY_REGISTRY_INVALID')!==(national===null)||value.blockingReasons.includes('INTERNATIONAL_DRAFT_NOT_INACTIVE')!==(value.season.status!=='DRAFT'||value.season.isActive||value.season.seriesEnabled))return null;
 const countries:{code:string;isEnabled:boolean}[]=[],codes=new Set<string>();
 for(const row of value.participation.configuredCountries){if(!obj(row)||!iso(row.code)||typeof row.isEnabled!=='boolean'||codes.has(row.code)||(row.code===host&&row.isEnabled!==value.hostCountry.isEnabled))return null;codes.add(row.code);countries.push({code:row.code,isEnabled:row.isEnabled})}
 if(codes.has(host)!==value.participation.hostListedForParticipation||value.blockingReasons.includes('HOST_COUNTRY_DISABLED')===value.hostCountry.isEnabled)return null;
 let finalSlot:null|{status:InternationalFinalSlot;activeFinalCount:number;draftFinalCount:number}=null;
 if(kind==='FINAL'){const row=value.finalSlot;if(!obj(row)||!finalSlots.includes(row.status as InternationalFinalSlot)||typeof row.activeFinalCount!=='number'||!Number.isSafeInteger(row.activeFinalCount)||row.activeFinalCount<0||typeof row.draftFinalCount!=='number'||!Number.isSafeInteger(row.draftFinalCount)||row.draftFinalCount<0||(row.status==='FREE'&&(row.activeFinalCount!==0||row.draftFinalCount!==0))||(row.status==='DRAFT_FINAL_PRESENT'&&(row.activeFinalCount!==0||row.draftFinalCount<1))||(row.status==='ACTIVE_FINAL_PRESENT'&&row.activeFinalCount!==1)||(row.status!=='FREE')!==value.blockingReasons.includes('FINAL_SLOT_NOT_READY'))return null;finalSlot={status:row.status as InternationalFinalSlot,activeFinalCount:row.activeFinalCount,draftFinalCount:row.draftFinalCount};}else if(value.finalSlot!==null||value.blockingReasons.includes('FINAL_SLOT_NOT_READY'))return null;
 return {hostName:value.hostCountry.name,countries,hostParticipates:value.participation.hostListedForParticipation,blockers:value.blockingReasons,finalSlot};
}
