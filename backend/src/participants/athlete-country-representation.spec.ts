import { athleteCountryFeatureEnabled, parseAthleteCountryChange, publicAthleteCountry, ownAthleteCountry } from './athlete-country-representation';

const sha='a'.repeat(40);
const version='publication-v5@legal-document-photoProfileConsent-test';
const declaredAt=new Date('2026-12-01T10:00:00Z');
const representation={participantId:'athlete',userId:'owner',revision:'a462ee6f-9806-44ce-80bd-685ea3b23ec4',countryCode:'KZ',country:{code:'KZ',name:'Казахстан'},declaredAt,publicConsentAt:declaredAt,publicConsentVersion:version};
const person={id:'athlete',birthDate:new Date('1994-01-03T00:00:00Z'),isPublic:true,publicationConsentAt:declaredAt,publicationConsentVersion:version,publicationConsent:{identity:true},publicationRestrictions:null,user:{id:'owner',isActive:true,emailVerifiedAt:declaredAt},athleteCountryRepresentation:representation};

describe('country of representation (not nationality or host)',()=>{
 it('requires exact release and is disabled by default and in LAN mode',()=>{
  expect(athleteCountryFeatureEnabled({},sha)).toBe(false);
  const env={USD_ATHLETE_COUNTRY_REPRESENTATION:'owner-declared-v1',USD_ATHLETE_COUNTRY_REPRESENTATION_RELEASE_SHA:sha};
  expect(athleteCountryFeatureEnabled(env,sha)).toBe(true);
  expect(athleteCountryFeatureEnabled(env,'development')).toBe(false);
  expect(athleteCountryFeatureEnabled({...env,USD_VENUE_LAN_MODE:'true'},sha)).toBe(false);
 });
 it('only accepts complete explicit change and never an input participant, geography, or citizenship',()=>{
  const input={countryCode:'KZ',publish:true,expectedRevision:null,publicationVersion:version};
  expect(parseAthleteCountryChange(input)).toEqual(input);
  for(const body of [{...input,countryCode:'INT'}, {...input,countryCode:'kz'}, {...input,participantId:'another'}, {...input,publish:'true'}, {...input,countryCode:null}, {...input,publicationVersion:null}, {...input,expectedRevision:'no'}, {...input,publish:false}])expect(()=>parseAthleteCountryChange(body)).toThrow();
  expect(parseAthleteCountryChange({countryCode:null,publish:false,expectedRevision:representation.revision,publicationVersion:null})).toMatchObject({countryCode:null,publish:false});
 });
 it('projects only a current linked self declaration with explicit independent public permission',()=>{
  expect(publicAthleteCountry(person,version)).toEqual({code:'KZ',name:'Казахстан'});
  expect(publicAthleteCountry({...person,athleteCountryRepresentation:undefined,city:'Москва',countryCode:'RU',registrations:[{stage:{hostCountryCode:'RU'}}]},version)).toBeNull();
  for(const p of [{...person,isPublic:false},{...person,mergeAsSource:{targetId:'canonical'}},{...person,publicationRestrictions:'restricted'}, {...person,publicationConsent:{identity:false}}, {...person,user:{...person.user,id:'new-owner'}},{...person,user:{...person.user,isActive:false}},{...person,user:{...person.user,emailVerifiedAt:null}},{...person,birthDate:null},{...person,birthDate:new Date('2019-01-01')},{...person,athleteCountryRepresentation:{...representation,publicConsentAt:null,publicConsentVersion:null}},{...person,athleteCountryRepresentation:{...representation,countryCode:'INT'}},{...person,athleteCountryRepresentation:{...representation,country:{code:'RU',name:'Россия'}}}])expect(publicAthleteCountry(p,version)).toBeNull();
  expect(publicAthleteCountry(person,'publication-v6@legal-document-photoProfileConsent-other')).toBeNull();
  expect(publicAthleteCountry(person,null)).toBeNull();
 });
 it('private badge may be read by owner without public consent, never by a former owner',()=>{
  const privatePerson={...person,isPublic:false,athleteCountryRepresentation:{...representation,publicConsentAt:null,publicConsentVersion:null}};
  expect(ownAthleteCountry(privatePerson,'owner')).toEqual({code:'KZ',name:'Казахстан'});
  expect(ownAthleteCountry(privatePerson,'another')).toBeNull();
  expect(ownAthleteCountry({...privatePerson,id:'merged-target'},'owner')).toBeNull();
 });
});
