import {BadRequestException} from '@nestjs/common';
import {isProxy} from 'node:util/types';
import {draftCountryCode} from '../competition-contexts/draft-catalog-validation';
import {readReleaseInfo} from '../release-info';
import {consentMatchesPublicationDocument,mayPublish} from './publication-consent';

export const REPRESENTATION_GATE='USD_ATHLETE_COUNTRY_REPRESENTATION';
export const REPRESENTATION_RELEASE='USD_ATHLETE_COUNTRY_REPRESENTATION_RELEASE_SHA';
const releaseSha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
export function athleteCountryFeatureEnabled(env:Record<string,string|undefined>=process.env,revision=readReleaseInfo().revision):boolean {
 return env.USD_VENUE_LAN_MODE!=='true'&&env[REPRESENTATION_GATE]==='owner-declared-v1'&&releaseSha(revision)&&env[REPRESENTATION_RELEASE]===revision;
}
const versionPattern=/^publication-v[^@]+@legal-document-photoProfileConsent-[A-Za-z0-9-]+$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type Change={countryCode:string|null;publish:boolean;expectedRevision:string|null;publicationVersion:string|null};
const invalid=()=>new BadRequestException('Укажите страну представительства и отдельный выбор её публикации');
export function parseAthleteCountryChange(value:unknown):Change{
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value),keys=['countryCode','publish','expectedRevision','publicationVersion'];
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(key=>!d[key]?.enumerable||!Object.hasOwn(d[key],'value')))throw invalid();
 const row=Object.fromEntries(keys.map(key=>[key,d[key].value]));
 if(typeof row.publish!=='boolean'||(row.countryCode!==null&&!countryCode(row.countryCode))||
   (row.expectedRevision!==null&&(typeof row.expectedRevision!=='string'||!uuid.test(row.expectedRevision)))||
   (row.publish&&(row.countryCode===null||typeof row.publicationVersion!=='string'||!versionPattern.test(row.publicationVersion)))||
   (!row.publish&&row.publicationVersion!==null))throw invalid();
 return row as Change;
}
function countryCode(value:unknown):value is string{try{return typeof value==='string'&&draftCountryCode(value)===value;}catch{return false;}}
export type CountryLabel={code:string;name:string};
export function validCountryLabel(value:CountryLabel|null|undefined):value is CountryLabel{
 return !!value&&countryCode(value.code)&&typeof value.name==='string'&&value.name.trim().length>0&&value.name.length<=120&&!/[\p{Cc}\p{Bidi_Control}]/u.test(value.name);
}
const finite=(value:unknown):value is Date=>value instanceof Date&&Number.isFinite(value.getTime());
export type Representation={
 participantId:string;userId:string;countryCode:string;country?:CountryLabel;
 revision:string;declaredAt:Date;publicConsentAt:Date|null;publicConsentVersion:string|null;
};
type Person={id:string;mergeAsSource?:unknown;birthDate?:Date|null;isPublic?:boolean;publicationConsent?:unknown;publicationConsentAt?:Date|null;
 publicationConsentVersion?:string|null;publicationRestrictions?:string|null;
 user?:{id:string;isActive?:boolean;emailVerifiedAt?:Date|null}|null;
 athleteCountryRepresentation?:Representation|null};
export const athleteCountryRepresentationSelect={
 participantId:true,userId:true,countryCode:true,country:{select:{code:true,name:true}},
 revision:true,declaredAt:true,publicConsentAt:true,publicConsentVersion:true,
} as const;
export function isAdultOn(birthDate:Date|null|undefined,at:Date):boolean{
 if(!finite(birthDate)||!finite(at)||birthDate>at)return false;
 const years=at.getUTCFullYear()-birthDate.getUTCFullYear()-
  ((at.getUTCMonth()<birthDate.getUTCMonth()||(at.getUTCMonth()===birthDate.getUTCMonth()&&at.getUTCDate()<birthDate.getUTCDate()))?1:0);
 return years>=18;
}
function currentDeclaration(person:Person|null|undefined,owner:string):(Representation & {country:CountryLabel})|null{
 const row=person?.athleteCountryRepresentation;
 if(!row||person?.mergeAsSource||person?.user?.id!==owner||row.participantId!==person?.id||row.userId!==owner||!countryCode(row.countryCode)||
    !validCountryLabel(row.country)||row.country.code!==row.countryCode||
    !finite(row.declaredAt)||row.declaredAt>new Date()||!uuid.test(row.revision))return null;
 return {...row,country:row.country};
}
/** Owner-only. This field is a voluntary sporting affiliation, never an identity document. */
export function ownAthleteCountry<T extends Person>(person:T|null|undefined,owner:string):CountryLabel|null{
 const row=currentDeclaration(person,owner);
 return row?{code:row.country.code,name:row.country.name}:null;
}
/** Public readers must separately check the release gate and canonical profile lookup.
 * No guess from race host, address, car, surname, citizenship, or old data. */
export function publicAthleteCountry<T extends Person>(person:T|null|undefined,version:string|null):CountryLabel|null{
 const owner=person?.user,now=new Date();
 if(!person||!owner?.isActive||!finite(owner.emailVerifiedAt)||owner.emailVerifiedAt>now||
    !mayPublish(person,'identity',version))return null;
 const row=currentDeclaration(person,owner.id);
 if(!row||!finite(row.publicConsentAt)||row.publicConsentAt<row.declaredAt||row.publicConsentAt>now||
    !consentMatchesPublicationDocument(row.publicConsentVersion,version)||!isAdultOn(person.birthDate,row.publicConsentAt)||
    !isAdultOn(person.birthDate,now))return null;
 return {code:row.country.code,name:row.country.name};
}
