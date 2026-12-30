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

type ScopedSeason={id:string;year:number;name:string;status:'DRAFT'|'ACTIVE'|'ARCHIVED';isActive:boolean;stageCount:number};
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
