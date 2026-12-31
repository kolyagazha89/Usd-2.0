import {randomUUID} from 'node:crypto';
import {countryPartnerAdminPolicyDigest,readCountryPartnerAdminInput} from './country-partner-admin-authority';
import {readCountryPartnerStageInput} from './country-partner-stages';

describe('country partner administrator exact command contract',()=>{
 const create=()=>({operationId:randomUUID(),seasonId:'season-by',name:'  Этап   ',city:'  Минск  ',calendarDate:'2091-02-01'});
 const edit=()=>({operationId:randomUUID(),expectedRevision:'2091-02-01T10:00:00.001Z',name:'Этап',city:null,calendarDate:'2091-02-02'});
 const grant=()=>({kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId:randomUUID(),calendarReceiptDigest:'a'.repeat(64),draftRevision:randomUUID(),policyDigest:countryPartnerAdminPolicyDigest()});
 it('parses only normalized exact stage fields; path scope is never supplied by the caller',()=>{
  const input=create();expect(readCountryPartnerStageInput(input,false)).toEqual({...input,name:'Этап',city:'Минск',expectedRevision:null});
  const patch=edit();expect(readCountryPartnerStageInput(patch,true)).toEqual({...patch,seasonId:null});
 });
 it.each([
  {status:'PUBLISHED'},{hostCountryCode:'RU'},{seriesCode:'INT'},{countryCode:'KZ'},{registrationOpen:true},{rulesSnapshot:{}},{entryFee:100},{calendarDate:'2091-02-30'},{calendarDate:'2091-02-01T00:00:00Z'},{name:'\u202ehidden'},{city:'\ncity'},{name:' '},{operationId:'1234'},{seasonId:'../foreign'},{name:'x'.repeat(161)},
 ])('rejects unauthorized and malformed stage fields %j',delta=>expect(()=>readCountryPartnerStageInput({...create(),...delta},false)).toThrow());
 it.each([{expectedRevision:'2091-02-01T10:00:00Z'},{expectedRevision:'2091-02-01T10:00:00.000+01:00'},{seasonId:'other'},{expectedRevision:randomUUID()}])('rejects invalid CAS or editable foreign target %j',delta=>expect(()=>readCountryPartnerStageInput({...edit(),...delta},true)).toThrow());
 it('does not execute getters, proxies or non-enumerable fields',()=>{
  const raw=create(),evil={...raw};Object.defineProperty(evil,'name',{enumerable:true,get(){throw new Error('getter executed');}});
  expect(()=>readCountryPartnerStageInput(evil,false)).toThrow('Укажите');
  expect(()=>readCountryPartnerStageInput(new Proxy(raw,{ownKeys(){throw new Error('proxy executed');}}),false)).toThrow('Укажите');
  expect(()=>readCountryPartnerStageInput(Object.defineProperty(create(),'authority',{value:'ADMIN'}),false)).toThrow('Укажите');
 });
 it('parses explicit assignment and expects monotonically linked revoke/regrant commands',()=>{
  const r=grant();expect(readCountryPartnerAdminInput(r)).toEqual(r);
  expect(readCountryPartnerAdminInput({...r,kind:'REVOKED_COUNTRY_ADMIN',expectedGeneration:1,previousOperationId:randomUUID(),previousReceiptDigest:'b'.repeat(64)})).toMatchObject({kind:'REVOKED_COUNTRY_ADMIN',expectedGeneration:1});
  expect(readCountryPartnerAdminInput({...r,expectedGeneration:2,previousOperationId:randomUUID(),previousReceiptDigest:'b'.repeat(64)})).toMatchObject({kind:'ACTIVE_COUNTRY_ADMIN',expectedGeneration:2});
 });
 it.each([{kind:'ACTIVE_DRAFT_ONLY'},{kind:'REVOKED_COUNTRY_ADMIN'},{expectedGeneration:-1},{expectedGeneration:1.5},{expectedGeneration:256},{expectedGeneration:1},{previousOperationId:randomUUID()},{countryCode:'BY'},{role:'ADMIN'},{policyDigest:'wrong'}])('rejects malformed or legacy assignment %j',delta=>expect(()=>readCountryPartnerAdminInput({...grant(),...delta})).toThrow());
});
