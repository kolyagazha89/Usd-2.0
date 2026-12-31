import {test} from 'node:test';
import assert from 'node:assert/strict';
import {athleteCountryLabel,athleteCountryFlag,passportCountryDetail,countryChangePayload} from '../src/public/athlete-country-model.ts';

test('country of representation is explicit; never infer from city, host or car',()=>{
 assert.deepEqual(athleteCountryLabel({code:'KZ',name:'Казахстан'}),{code:'KZ',name:'Казахстан'});
 for(const value of [undefined,null,'RU',{code:'INT',name:'Мир'},{code:'ru',name:'Россия'},{city:'Тюмень',hostCountryCode:'RU'},{code:'ZZ',name:'Unknown'},{code:'RU',name:''}])assert.equal(athleteCountryLabel(value),null);
 assert.equal(athleteCountryFlag('KZ'),'🇰🇿');
 assert.equal(athleteCountryFlag('INT'),'');
 assert.equal(passportCountryDetail({code:'KZ',name:'Казахстан'}),'Представляет: Казахстан');
 assert.equal(passportCountryDetail(null),null);
});
test('private changes never imply a publication opt-in; clear always withdraws',()=>{
 assert.deepEqual(countryChangePayload('',true,'revision','v'),{countryCode:null,publish:false,expectedRevision:'revision',publicationVersion:null});
 assert.deepEqual(countryChangePayload('RU',false,null,'v'),{countryCode:'RU',publish:false,expectedRevision:null,publicationVersion:null});
 assert.deepEqual(countryChangePayload('KZ',true,'revision','v'),{countryCode:'KZ',publish:true,expectedRevision:'revision',publicationVersion:'v'});
});
test('downloaded passport uses the consent-gated public label in its fresh revision and invalidates previews',async()=>{
 const {readFile}=await import('node:fs/promises');
 const poster=await readFile(new URL('../src/participant/MemberPassportPoster.tsx',import.meta.url),'utf8');
 const download=await readFile(new URL('../src/public/AchievementCardDownload.tsx',import.meta.url),'utf8');
 assert.match(poster,/passportCountryDetail\(entity\.representedCountry\)/);
 assert.match(poster,/pagehide/);assert.match(poster,/usd:athlete-country-changed/);
 assert.match(download,/profileRevision=\(p:any\)=>JSON\.stringify\(\[[^\]]*p\.representedCountry/);
 assert.match(download,/cache:'no-store'/);
 assert.match(download,/profileRevision\(person\)!==profileStamp/);
});
