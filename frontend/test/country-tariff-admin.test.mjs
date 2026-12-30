import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMinor,minorToInput,formatMinor,quoteTotal,tariffWriteBody,canEditCountryTariffs} from '../src/admin/country-tariff-model.ts';

test('decimal inputs convert exactly without float and reject precision/overflow',()=>{
 assert.equal(parseMinor('2 000,01',2),'200001');
 assert.equal(parseMinor('0.009',3),'9');
 assert.equal(parseMinor('123',0),'123');
 assert.equal(parseMinor('90071992547409.91',2),'9007199254740991');
 for(const [v,e] of [['1.234',2],['1.1',0],['-1',2],['1e3',2],['1,2.3',2],['90071992547409.92',2],['',2],['1',null],['1',5],['1 23',2]])assert.equal(parseMinor(v,e),null,String(v));
 assert.equal(minorToInput('9007199254740991',2),'90071992547409.91');
 assert.equal(minorToInput('9',3),'0.009');
 assert.equal(formatMinor('123456',2,'KZT'),'1 234,56 KZT');
 assert.equal(quoteTotal('200000','100000',3),'400000');
 assert.equal(quoteTotal('9007199254740991','1',2),null);
});
test('SET/INHERIT preserve exact immutable contexts and operation ID',()=>{
 const target={kind:'stage',id:'s',currentId:'old',currencyCode:'KZT',currencyExponent:2,hostCountryCode:'KZ',seasonId:'season',seriesCode:'KZ'};
 const set=tariffWriteBody(target,'op',{base:'2000',additional:'500',enabled:false,mode:'SET'});
 assert.deepEqual(set,{operationId:'op',expectedCurrentVersionId:'old',mode:'SET',currencyCode:'KZT',currencyExponent:2,enabled:false,baseMinor:'200000',additionalClassMinor:'50000',expectedHostCountryCode:'KZ',expectedSeasonId:'season',expectedSeriesCode:'KZ'});
 assert.deepEqual(tariffWriteBody(target,'op',{mode:'INHERIT'}),{operationId:'op',expectedCurrentVersionId:'old',mode:'INHERIT',currencyCode:'KZT',currencyExponent:2,expectedHostCountryCode:'KZ',expectedSeasonId:'season',expectedSeriesCode:'KZ'});
 assert.equal(tariffWriteBody({...target,hostCountryCode:null},'op',{mode:'INHERIT'}),null);
 assert.equal(tariffWriteBody({...target,kind:'country'},'op',{mode:'INHERIT'}),null);
});
test('permanent global admin only, never venue or scoped role',()=>{
 assert.equal(canEditCountryTariffs({role:'ADMIN'}),true);
 assert.equal(canEditCountryTariffs({role:'ADMIN',sportAuthorityMode:'SCOPED'}),false);
 assert.equal(canEditCountryTariffs({role:'PARTICIPANT',customRole:{permissions:{siteSettings:['*']}}}),false);
 assert.equal(canEditCountryTariffs({role:'ADMIN'},true),false);
});
