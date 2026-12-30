/** Public sporting identifiers come from the server, not a local country list.
 * RU is the sole legacy default until scoped readers are explicitly enabled. */
export type SportingScope=string;
export type SportingContext={code:SportingScope;kind:'NATIONAL'|'INTERNATIONAL';label:string;countryCode?:string};
export type SportingCountry={code:string;label:string;currencyCode:string;locales:string[]};
const capabilityToken=Symbol('explicit-sporting-reader-capability');
const validatedCapabilities=new WeakSet<object>();
/** Only the explicit capability parser can construct reader authority. */
export type SportingCapability={readonly version:1;readonly scopes:readonly Readonly<SportingContext>[];readonly [capabilityToken]:true};
/** Actual endpoint metadata, not permission to mount a scoped reader or selector. */
export type PublicSportingRegistry={version:1;capability:'FOUNDATION_ONLY';defaultScope:'RU';scopes:SportingContext[];countries:SportingCountry[]};
export const isSportingScope=(value:unknown):value is SportingScope=>typeof value==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value);
const isCountryCode=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z]{2}$/.test(value);
const isCurrencyCode=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z]{3}$/.test(value);
const asRecord=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const label=(value:unknown,max:number):string|null=>typeof value==='string'&&!/[\p{Cc}\p{Bidi_Control}]/u.test(value)&&value.trim().length>0&&value.trim().length<=max?value.trim().normalize('NFC'):null;
const advertised=(item:Record<string,unknown>)=>(!('isEnabled' in item)||item.isEnabled===true)&&(!('enabled' in item)||item.enabled===true);
function readScopes(value:unknown):SportingContext[]|null{
 if(!Array.isArray(value)||!value.length||value.length>512)return null;
 const seen=new Set<string>(),nationalCountries=new Set<string>(),scopes:SportingContext[]=[];
 for(const row of value){const item=asRecord(row);if(!item||!advertised(item))return null;const {code,kind,countryCode}=item,name=label(item.label,160);
  if(!isSportingScope(code)||seen.has(code)||!name||(kind!=='NATIONAL'&&kind!=='INTERNATIONAL'))return null;
  if(kind==='NATIONAL'){
   if(!isCountryCode(countryCode)||nationalCountries.has(countryCode)||code==='INT')return null;
   nationalCountries.add(countryCode);scopes.push({code,kind,label:name,countryCode});
  }else{if(countryCode!=null)return null;scopes.push({code,kind,label:name});}
  seen.add(code);
 }
 const legacy=scopes.find(s=>s.code==='RU');if(legacy?.kind!=='NATIONAL'||legacy.countryCode!=='RU')return null;
 // Keep server order except the canonical legacy default, which is always first.
 return [legacy,...scopes.filter(s=>s.code!=='RU')];
}
function readLocales(value:unknown):string[]|null{
 if(!Array.isArray(value)||!value.length||value.length>8)return null;const locales:string[]=[];
 for(const raw of value){if(typeof raw!=='string'||raw.length>35||!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(raw))return null;
  try{const [canonical]=Intl.getCanonicalLocales(raw);if(!canonical||!Intl.DateTimeFormat.supportedLocalesOf([canonical]).length||locales.includes(canonical))return null;locales.push(canonical);}catch{return null;}}
 return locales;
}
/** Parse the server registry as metadata, even if it eventually contains more
 * countries. No FOUNDATION_ONLY reply grants reader/navigation authority. */
export function readPublicSportingRegistry(value:unknown):PublicSportingRegistry|null{
 const input=asRecord(value);if(!input||input.version!==1||input.capability!=='FOUNDATION_ONLY'||input.defaultScope!=='RU'||!Array.isArray(input.countries)||!input.countries.length||input.countries.length>249)return null;
 const scopes=readScopes(input.scopes);if(!scopes)return null;
 const seen=new Set<string>(),countries:SportingCountry[]=[];
 for(const row of input.countries){const item=asRecord(row);if(!item||!advertised(item))return null;const {code,currencyCode}=item,name=label(item.label,120),locales=readLocales(item.locales);
  if(!isCountryCode(code)||seen.has(code)||!name||!isCurrencyCode(currencyCode)||!locales)return null;
  seen.add(code);countries.push({code,label:name,currencyCode,locales});}
 if(countries.find(c=>c.code==='RU')?.currencyCode!=='RUB'||scopes.some(s=>s.kind==='NATIONAL'&&(!s.countryCode||!seen.has(s.countryCode))))return null;
 return {version:1,capability:'FOUNDATION_ONLY',defaultScope:'RU',scopes,countries};
}
/** Existing explicit capability contract is used only by the isolated switch
 * preview. Refuse all real registry envelopes; no future marker is assumed. */
export function readSportingCapability(value:unknown):SportingCapability|null{
 const input=asRecord(value);if(!input||input.version!==1||'capability' in input||'countries' in input||'defaultScope' in input)return null;
 const scopes=readScopes(input.scopes);if(!scopes||scopes.length<2)return null;
 const capability:SportingCapability=Object.freeze({version:1,scopes:Object.freeze(scopes.map(scope=>Object.freeze(scope))),[capabilityToken]:true as const});
 validatedCapabilities.add(capability);return capability;
}
export const isSportingReaderCapability=(value:unknown):value is SportingCapability=>value!==null&&typeof value==='object'&&validatedCapabilities.has(value);
const readerCapability=(value:SportingCapability|null):SportingCapability|null=>isSportingReaderCapability(value)?value:null;
function pathParts(path:string){if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\'))return null;try{const u=new URL(path,'https://scope.invalid');return u.origin==='https://scope.invalid'?u:null}catch{return null}}
export function isSportingRoute(path:string){const u=pathParts(path);if(!u)return false;const p=u.pathname.replace(/\/$/,'')||'/';return p==='/'||p==='/stages'||/^\/stages\/[^/]+$/.test(p)||['/results','/records','/hall-of-fame'].includes(p)}
export type SportingSelection={code:SportingScope;state:'legacy'|'ready'}|{code:null;state:'unsupported'|'invalid'};
const malformedScopeKey=(params:URLSearchParams)=>Array.from(params.keys()).some(key=>key!=='scope'&&/^scope(?:$|\[|\.)/i.test(key));
export function readSportingSelection(path:string,capability:SportingCapability|null):SportingSelection{
 capability=readerCapability(capability);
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
 capability=readerCapability(capability);
 if(isSportingRoute(path))return readSportingSelection(path,capability);
 if(capability&&previous&&capability.scopes.some(s=>s.code===previous))return {code:previous,state:'ready'};
 return {code:'RU',state:capability?'ready':'legacy'};
}
/** Switching branch clears all dependent selection, tab, cursor, season and stage IDs. */
export function sportScopeSwitchPath(path:string,scope:SportingScope){const p=pathParts(path)?.pathname.replace(/\/$/,'');const root=p&&['/results','/records','/hall-of-fame','/stages'].includes(p)?p:p==='/'||p===''?'/':'/stages';return `${root}?${new URLSearchParams({scope})}`}
/** Only scoped sport links receive scope, with an explicit destination scope taking precedence. */
export function scopedSportHref(path:string,scope:SportingScope,capability:SportingCapability|null){const u=pathParts(path);capability=readerCapability(capability);if(!u||!capability||!isSportingRoute(path)||malformedScopeKey(u.searchParams)||u.searchParams.has('scope')||!capability.scopes.some(s=>s.code===scope))return path;u.searchParams.set('scope',scope);return u.pathname+u.search+u.hash}
