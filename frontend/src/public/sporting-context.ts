/** UI foundation. National contexts are actual country scopes; INT is a sporting series, not a country. */
export const sportingScopeCodes=['RU','KZ','INT'] as const;
export type SportingScope=typeof sportingScopeCodes[number];
export type SportingContext={code:SportingScope;kind:'NATIONAL'|'INTERNATIONAL';label:string;countryCode?:'RU'|'KZ'};
export type SportingCapability={version:1;scopes:SportingContext[]};
export const sportingContextLabels:Record<SportingScope,string>={RU:'Россия',KZ:'Казахстан',INT:'Международный USD'};
export const isSportingScope=(value:unknown):value is SportingScope=>typeof value==='string'&&(sportingScopeCodes as readonly string[]).includes(value);
/** Fail closed: a partial/malformed contract never enables non-legacy navigation. */
export function readSportingCapability(value:unknown):SportingCapability|null{
 if(!value||typeof value!=='object')return null;
 const input=value as Record<string,unknown>;if(input.version!==1||!Array.isArray(input.scopes)||input.scopes.length<2||input.scopes.length>3)return null;
 const seen=new Set<SportingScope>(),scopes:SportingContext[]=[];
 for(const row of input.scopes){if(!row||typeof row!=='object')return null;const item=row as Record<string,unknown>;const {code,kind,label,countryCode}=item;
  if(('isEnabled' in item&&item.isEnabled!==true)||('enabled' in item&&item.enabled!==true)||!isSportingScope(code)||seen.has(code)||typeof label!=='string'||label.trim().length<1||label.length>60)return null;
  if(code==='INT'?(kind!=='INTERNATIONAL'||countryCode!=null):(kind!=='NATIONAL'||countryCode!==code))return null;
  seen.add(code);scopes.push({code,kind:code==='INT'?'INTERNATIONAL':'NATIONAL',label:sportingContextLabels[code],...(code==='INT'?{}:{countryCode:code})});
 }
 return seen.has('RU')?{version:1,scopes:sportingScopeCodes.flatMap(code=>scopes.filter(s=>s.code===code))}:null;
}
function pathParts(path:string){if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\'))return null;try{const u=new URL(path,'https://scope.invalid');return u.origin==='https://scope.invalid'?u:null}catch{return null}}
export function isSportingRoute(path:string){const u=pathParts(path);if(!u)return false;const p=u.pathname.replace(/\/$/,'')||'/';return p==='/'||p==='/stages'||/^\/stages\/[^/]+$/.test(p)||['/results','/records','/hall-of-fame'].includes(p)}
export type SportingSelection={code:SportingScope;state:'legacy'|'ready'}|{code:null;state:'unsupported'|'invalid'};
const malformedScopeKey=(params:URLSearchParams)=>Array.from(params.keys()).some(key=>key!=='scope'&&/^scope(?:$|\[|\.)/i.test(key));
export function readSportingSelection(path:string,capability:SportingCapability|null):SportingSelection{
 const url=pathParts(path);if(!url||malformedScopeKey(url.searchParams))return {code:null,state:'invalid'};
 const values=url.searchParams.getAll('scope');
 if(values.length===0)return {code:'RU',state:capability?'ready':'legacy'};
 if(values.length!==1||!isSportingScope(values[0]))return {code:null,state:'invalid'};
 const code=values[0];if(!capability)return code==='RU'?{code,state:'legacy'}:{code:null,state:'unsupported'};
 return capability.scopes.some(s=>s.code===code)?{code,state:'ready'}:{code:null,state:'unsupported'};
}
/** Shared community pages carry no country query. Header may remember the last valid sporting
 * context within the current mounted public session; explicit sporting URLs always override it. */
export function sportingSelectionForRoute(path:string,capability:SportingCapability|null,previous:SportingScope|null):SportingSelection{
 if(isSportingRoute(path))return readSportingSelection(path,capability);
 if(capability&&previous&&capability.scopes.some(s=>s.code===previous))return {code:previous,state:'ready'};
 return {code:'RU',state:capability?'ready':'legacy'};
}
/** Switching branch clears all dependent selection, tab, cursor, season and stage IDs. */
export function sportScopeSwitchPath(path:string,scope:SportingScope){const p=pathParts(path)?.pathname.replace(/\/$/,'');const root=p&&['/results','/records','/hall-of-fame','/stages'].includes(p)?p:p==='/'||p===''?'/':'/stages';return `${root}?scope=${scope}`}
/** Only scoped sport links receive scope, with an explicit destination scope taking precedence. */
export function scopedSportHref(path:string,scope:SportingScope,capability:SportingCapability|null){const u=pathParts(path);if(!u||!capability||!isSportingRoute(path)||malformedScopeKey(u.searchParams)||u.searchParams.has('scope')||!capability.scopes.some(s=>s.code===scope))return path;u.searchParams.set('scope',scope);return u.pathname+u.search+u.hash}
