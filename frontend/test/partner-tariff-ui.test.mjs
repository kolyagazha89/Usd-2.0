import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parsePartnerTariffCountries,parsePartnerCountryDetail,parsePartnerStages,parsePartnerStageDetail,partnerTariffUiEnabled,partnerCountryTarget,partnerStageTarget,confirmsPartnerReceipt} from '../src/partner-tariffs/partner-tariff-model.ts';
import {tariffWriteBody} from '../src/admin/country-tariff-model.ts';
const scope={countryCode:'KZ',seriesCode:'KZ'},date='2026-12-31T12:00:00.000Z';
const version={id:'country01',countryCode:'KZ',revision:1,currencyCode:'KZT',currencyExponent:2,enabled:true,baseMinor:'1000000',additionalClassMinor:'250000',createdAt:date};
const country={code:'KZ',name:'Казахстан',isEnabled:true,currencyCode:'KZT',currencyExponent:2,expectedCurrencyExponent:2,current:version};
const override={...version,id:'stageversion01',stageId:'stage01',baseMinor:'1100000'};
const stage={id:'stage01',name:'Первый этап',stageNumber:1,status:'DRAFT',isDeleted:false,season:{id:'season01',name:'Сезон 2027',year:2027,seriesCode:'KZ'},hostCountryCode:'KZ',country,override,inheritedCountryTariff:version,effective:override};
const countries={items:[country]},countryDetail={country,current:version,history:{items:[version],nextBeforeRevision:null}},stageDetail={stage,history:{items:[override],nextBeforeRevision:null}};
const stages={items:[stage],pagination:{page:1,limit:50,total:1,pages:1}};
const clone=x=>structuredClone(x);
test('partner gate exact online only, catalogue proves one active assigned foreign country',()=>{
 assert.equal(partnerTariffUiEnabled('partner-country-tariff-admin-v1',false),true);
 for(const [gate,venue] of [[undefined,false],['true',false],['partner-country-tariff-admin-v1',true]])assert.equal(partnerTariffUiEnabled(gate,venue),false);
 assert.equal(parsePartnerTariffCountries(countries,scope)?.code,'KZ');
 for(const raw of [{items:[]},{items:[country,country]},{items:[{...country,code:'BY'}]},{items:[{...country,isEnabled:false}]},{items:[{...country,current:{...version,countryCode:'BY'}}]}])assert.equal(parsePartnerTariffCountries(raw,scope),null);
 for(const s of [{countryCode:'RU',seriesCode:'RU'},{countryCode:'KZ',seriesCode:'RU'},{countryCode:'KZ',seriesCode:'INT'}])assert.equal(parsePartnerTariffCountries(countries,s),null);
});
test('partner cannot initialize currency; country detail and current pointer/history must be coherent',()=>{
 const parsed=parsePartnerCountryDetail(countryDetail,scope);assert.ok(parsed);assert.equal(partnerCountryTarget(parsed.country).currencyExponent,2);
 const raw={country:{...country,currencyExponent:null,current:null},current:null,history:{items:[],nextBeforeRevision:null}};
 const blank=parsePartnerCountryDetail(raw,scope);assert.ok(blank);assert.equal(partnerCountryTarget(blank.country).currencyExponent,null);assert.equal(tariffWriteBody(partnerCountryTarget(blank.country),'op',{mode:'SET',base:'1000',additional:'500',enabled:true}),null);
 for(const bad of [{...countryDetail,current:{...version,id:'other'}},{...countryDetail,history:{items:[{...version,countryCode:'BY'}],nextBeforeRevision:null}},{...countryDetail,history:{items:[version,version],nextBeforeRevision:null}}])assert.equal(parsePartnerCountryDetail(bad,scope),null);
});
test('stage host and canonical national series must both match; mixed lists fail entirely',()=>{
 assert.equal(parsePartnerStages(stages,scope,1)?.items[0].id,'stage01');
 assert.ok(parsePartnerStageDetail(stageDetail,scope,'stage01'));
 assert.equal(parsePartnerStageDetail(stageDetail,scope,'other'),null);
 for(const change of [{hostCountryCode:'BY'},{season:{...stage.season,seriesCode:'INT'}},{season:{...stage.season,seriesCode:null}},{override:{...override,stageId:'other'}},{effective:version},{inheritedCountryTariff:{...version,baseMinor:'50'}},{isDeleted:true}]){const bad={...stage,...change};assert.equal(parsePartnerStages({...stages,items:[bad]},scope,1),null);assert.equal(parsePartnerStageDetail({...stageDetail,stage:bad},scope,'stage01'),null)}
 assert.equal(parsePartnerStages({...stages,items:[stage,{...stage,id:'other',season:{...stage.season,seriesCode:'INT'}}],pagination:{...stages.pagination,total:2}},scope,1),null);
 for(const status of ['COMPLETED','CANCELLED']){const detail=parsePartnerStageDetail({...stageDetail,stage:{...stage,status}},scope,'stage01');assert.ok(detail);assert.equal(tariffWriteBody(partnerStageTarget(detail.stage),'op',{mode:'INHERIT'}),null)}
});
test('receipt verification rejects wrong partner/country/stage/version/body and inheritance mismatches',()=>{
 const detail=parsePartnerStageDetail(stageDetail,scope,'stage01'),target=partnerStageTarget(detail.stage);
 const body=tariffWriteBody(target,'op',{mode:'SET',base:'10000',additional:'2500',enabled:true});assert.ok(body);
 const receipt={operationId:'op',mode:'SET',originalVersionId:override.id,resultVersionId:'new01',version:{...override,id:'new01',revision:2,baseMinor:body.baseMinor},createdAt:date};
 assert.equal(confirmsPartnerReceipt(receipt,body,target,scope),true);
 for(const change of [{operationId:'other'},{originalVersionId:'other'},{resultVersionId:'other'},{version:{...receipt.version,stageId:'other'}},{version:{...receipt.version,countryCode:'BY'}},{version:{...receipt.version,enabled:false}}])assert.equal(confirmsPartnerReceipt({...receipt,...change},body,target,scope),false);
 const inherit=tariffWriteBody(target,'inh',{mode:'INHERIT'});assert.equal(confirmsPartnerReceipt({operationId:'inh',mode:'INHERIT',originalVersionId:override.id,resultVersionId:null,version:null,createdAt:date},inherit,target,scope),true);
});
test('history page accepts strictly older revisions, bound to same stage/country and valid cursor',()=>{
 const raw=clone(stageDetail);raw.history.items=[{...override,revision:20,id:'old20'}];assert.equal(parsePartnerStageDetail(raw,scope,'stage01',20),null);assert.ok(parsePartnerStageDetail(raw,scope,'stage01',21));raw.history.nextBeforeRevision=20;assert.equal(parsePartnerStageDetail(raw,scope,'stage01',21),null);
});
test('standalone view has no global admin or host/currency editor and guards stale authorization',()=>{
 const src=readFileSync(new URL('../src/partner-tariffs/PartnerTariffWorkspace.tsx',import.meta.url),'utf8');const entry=readFileSync(new URL('../src/partner-tariffs/PartnerTariffEntry.tsx',import.meta.url),'utf8');
 for(const code of [src,entry]){assert.doesNotMatch(code,/\/entry-fees\/admin|StageHostCountryEditor|CountryTariffAdminPage|competition-contexts\/admin/);assert.match(code,/usd:auth-context-changed/);assert.match(code,/pagehide/);assert.match(code,/visibilitychange/)}
 assert.match(src,/calendar\.role!==\x27PARTNER\x27/);assert.doesNotMatch(src,/countryCode=\+/);assert.match(src,/partnerTariffUiAvailable/);
});
