import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseVehicleDirectoryCsv,modelsForVehicleMake} from '../src/vehicle-directory.ts';
import {parseQuickIntake,parseRussianPlate,suggestRussianPlate,parseIntakeCorrection,matchingIntakeProfiles,pcm16Base64} from '../src/admin/quick-intake-model.ts';
const catalog={makes:['Лада','Toyota','Hyundai','Kia','BMW'],modelsFor:make=>({'Лада':['Приора','2114 Самара','Гранта','Гранта Кросс'],'Toyota':['Camry','Corolla'],'Hyundai':['Solaris'],'Kia':['Rio'],'BMW':['3-Series']}[make]??[])};
test('one line maps to exact catalog values and a validated plate',()=>{
 const r=parseQuickIntake('Иванов Иван Сергеевич, Лада Приора, А 123 ВЕ 93',catalog);
 assert.deepEqual(r.fields,{lastName:'Иванов',firstName:'Иван',middleName:'Сергеевич',brand:'Лада',model:'Приора',plate:'А123ВЕ93'});
 assert.equal(r.warnings.length,0);
});
test('spoken aliases and numbers are parsed without guessing missing digits',()=>{
 const r=parseQuickIntake('Петров Петр четырка а сто двадцать три вэ е девяносто три',catalog);
 assert.equal(r.fields.brand,'Лада');assert.equal(r.fields.model,'2114 Самара');assert.equal(r.fields.plate,'А123ВЕ93');
 assert.equal(parseRussianPlate('а ноль ноль один эр эс семь семь'),'А001РС77');
 assert.equal(parseRussianPlate('а один два вэ е девяносто три'),'');
 assert.equal(parseRussianPlate('А123ВЕ00'),'');
 assert.equal(parseRussianPlate('А123ВЕ093'),'');
});
test('unrecognized car and incomplete identity are not invented',()=>{
 const r=parseQuickIntake('Иванов Иван неизвестная машина А123ВЕ93',catalog);
 assert.equal(r.fields.brand,'');assert.equal(r.fields.model,'');assert.equal(r.fields.lastName,'');assert.ok(r.warnings.length);
});
test('matching profiles normalize ё and preserve multiple possible people',()=>{
 const people=[{id:'one',lastName:'Семёнов',firstName:'Пётр',middleName:'Иванович'},{id:'two',lastName:'Семенов',firstName:'Петр',middleName:'Сергеевич'},{id:'three',lastName:'Семенов',firstName:'Илья'}];
 assert.deepEqual(matchingIntakeProfiles(people,{lastName:'Семенов',firstName:'Петр',middleName:''}).map(x=>x.id),['one','two']);
 assert.equal(matchingIntakeProfiles(people,{lastName:'Семенов',firstName:'Петр',middleName:'Сергеевич'}).length,2,'still review same first and last names');
});
test('PCM encoding is mono signed 16-bit little endian, resampled, bounded',()=>{
 const bytes=Buffer.from(pcm16Base64([Float32Array.from([1,1,-1,-1,0,0])],32000),'base64');
 assert.equal(bytes.length,6);assert.equal(bytes.readInt16LE(0),32767);assert.equal(bytes.readInt16LE(2),-32768);assert.equal(bytes.readInt16LE(4),0);
 assert.throws(()=>pcm16Base64([new Float32Array(32000*16)],32000),/длинн/i);
});

test('preserves Ё and hyphenated surnames rather than changing identity',()=>{
 const r=parseQuickIntake('Семёнов-Иванов Пётр, Лада Приора, А123ВЕ93',catalog);
 assert.equal(r.fields.lastName,'Семёнов-Иванов');assert.equal(r.fields.firstName,'Пётр');
 assert.equal(r.fields.model,'Приора');
});
test('explicit separators allow the known name to be filled when the car is unknown',()=>{
 const r=parseQuickIntake('Семёнов Пётр, неизвестная машина, А123ВЕ93',catalog);
 assert.equal(r.fields.lastName,'Семёнов');assert.equal(r.fields.firstName,'Пётр');
 assert.equal(r.fields.model,'');assert.equal(r.fields.plate,'А123ВЕ93');assert.ok(r.warnings.length);
});

test('arbitrary custom catalog labels cannot crash quick intake through inherited object keys',()=>{
 const custom={makes:['constructor','Toyota'],modelsFor:make=>make==='constructor'?['constructor']:['Camry']};
 assert.doesNotThrow(()=>parseQuickIntake('Иванов Иван Toyota Camry А123ВЕ93',custom));
 assert.equal(parseRussianPlate('constructor 123 вэ е 93'),'');
});

test('real iPhone transcript keeps the known name and car despite invalid spoken plate letters',()=>{
 const actual={makes:['Лада'],modelsFor:()=>['Калина','Калина Кросс','Калина Спорт']};
 const r=parseQuickIntake('иванов иван иванович лада калина а один семь восемь бэя девяносто три',actual);
 assert.deepEqual(r.fields,{lastName:'Иванов',firstName:'Иван',middleName:'Иванович',brand:'Лада',model:'Калина',plate:''});
 assert.equal(r.warnings.length,1);
});
test('partial and malformed plates do not erase an independently identified vehicle',()=>{
 const actual={makes:['Лада'],modelsFor:()=>['Калина','Калина Кросс','Калина Спорт']};
 for(const suffix of ['А178БЯ93','а один семь восемь','номер не разобрал','А178ВЕ00']){
  const r=parseQuickIntake('Иванов Иван Лада Калина Кросс '+suffix,actual);
  assert.equal(r.fields.lastName,'Иванов',suffix);
  assert.equal(r.fields.model,'Калина Кросс',suffix);
  assert.equal(r.fields.plate,'',suffix);
 }
 assert.equal(parseQuickIntake('Иванов Иван Лада Калина неизвестная комплектация',actual).fields.model,'');
});
test('spoken plate supports joined valid letter names and ordinal region without inventing Б or Я',()=>{
 assert.equal(parseRussianPlate('а один семь восемь вэе девяносто третий регион'),'А178ВЕ93');
 assert.equal(parseRussianPlate('а один семь восемь бэя девяносто три'),'');
 assert.equal(parseRussianPlate('а один семь восемь вэ я девяносто три'),'');
});
test('ambiguous models retain independently known name but no model choice',()=>{
 const actual={makes:['Лада','Lada'],modelsFor:()=>['Калина']};
 const r=parseQuickIntake('Иванов Иван Лада Калина а один семь восемь бэя девяносто три',actual);
 assert.equal(r.fields.lastName,'Иванов');
 assert.equal(r.fields.firstName,'Иван');
 assert.equal(r.fields.model,'');
});

test('reported phrase also parses against the real shipped vehicle directory',()=>{
 const directory=parseVehicleDirectoryCsv(readFileSync(new URL('../public/catalogs/usd_cars.csv',import.meta.url),'utf8'));
 const actual={makes:directory.makes,modelsFor:make=>modelsForVehicleMake(directory,make)};
 const result=parseQuickIntake('иванов иван иванович лада калина а один семь восемь бэя девяносто три',actual);
 assert.deepEqual(result.fields,{lastName:'Иванов',firstName:'Иван',middleName:'Иванович',brand:'Лада',model:'Калина',plate:''});
});

test('all twelve legal plate glyphs accept Russian and English letter names and Latin typing',()=>{
 const spellings=[
  ['А','а','эй','ay','A'],['В','вэ','би','bee','B'],['Е','е','и','ee','E'],
  ['К','ка','кей','kay','K'],['М','эм','эм','em','M'],['Н','эн','эйч','aitch','H'],
  ['О','о','оу','oh','O'],['Р','эр','пи','pee','P'],['С','эс','си','cee','C'],
  ['Т','тэ','ти','tee','T'],['У','у','уай','why','Y'],['Х','ха','икс','ex','X']
 ];
 for(const [glyph,...names] of spellings)for(const name of names){
  assert.equal(parseRussianPlate(name+' один семь восемь '+name+' '+name+' девяносто три'),glyph+'178'+glyph+glyph+'93',name);
 }
 assert.equal(parseRussianPlate('A178BE93'),'А178ВЕ93');
 assert.equal(parseRussianPlate('эй one seven eight би и ninety three'),'А178ВЕ93');
 assert.equal(parseRussianPlate('эй один семь восемь би и 193'),'А178ВЕ193');
 assert.equal(parseRussianPlate('эй один семь восемь бии девяносто третий регион'),'А178ВЕ93');
});
test('unrecognized plate letters preserve exact known digits in a repairable draft',()=>{
 const actual={makes:['Лада'],modelsFor:()=>['Калина']};
 const r=parseQuickIntake('иванов иван иванович лада калина а один семь восемь бэя девяносто три',actual);
 assert.equal(r.fields.plate,'');
 assert.equal(r.plateDraft,'А178??93');
 assert.equal(parseRussianPlate('А178В?93'),'');
 assert.equal(parseRussianPlate('A178BY93'),'А178ВУ93');
});
test('known make and conventional patronymic remain useful when model is unfamiliar',()=>{
 const actual={makes:['Лада'],modelsFor:()=>['Калина']};
 const r=parseQuickIntake('Иванов Иван Иванович Лада незнакомая модель А178ВЕ93',actual);
 assert.equal(r.fields.lastName,'Иванов');assert.equal(r.fields.middleName,'Иванович');
 assert.equal(r.fields.brand,'Лада');assert.equal(r.fields.model,'');
 assert.equal(r.fields.plate,'А178ВЕ93');
});

test('real second iPhone transcript preserves 2107 and every heard digit with absent letters',()=>{
 const directory=parseVehicleDirectoryCsv(readFileSync(new URL('../public/catalogs/usd_cars.csv',import.meta.url),'utf8'));
 const actual={makes:directory.makes,modelsFor:make=>modelsForVehicleMake(directory,make)};
 const result=parseQuickIntake('иванов иван иванович лада двадцать один ноль семь а сто восемьдесят пять девяносто три',actual);
 assert.deepEqual(result.fields,{lastName:'Иванов',firstName:'Иван',middleName:'Иванович',brand:'Лада',model:'2107',plate:''});
 assert.equal(result.plateDraft,'А185??93');
 for(const spoken of ['два один ноль семь','двадцать один ноль семь','две тысячи сто семь','21 07','2107','семерка']){
  assert.equal(parseQuickIntake('Иванов Иван Лада '+spoken+' А185ТС93',actual).fields.model,'2107',spoken);
 }
 assert.equal(parseQuickIntake('Иванов Иван Лада двадцать один четырнадцать А185ТС93',actual).fields.model,'2114 Самара');
 assert.equal(parseQuickIntake('Иванов Иван Лада двадцать один ноль девяносто девять А185ТС93',actual).fields.model,'21099');
 assert.equal(parseQuickIntake('Иванов Иван Лада двадцать один семь А185ТС93',actual).fields.model,'');
});
test('phonetic names make short T and C letters unambiguous in Russian and English',()=>{
 for(const spoken of ['а сто восемьдесят пять тамара семен девяносто три','а один восемь пять т как тамара с как сергей девяносто три','alpha one eight five tango charlie ninety three','а сто восемьдесят пять тэ эс девяносто три']){
  assert.equal(parseRussianPlate(spoken),'А185ТС93',spoken);
 }
 assert.equal(parseRussianPlate('а сто восемьдесят пять девяносто три'),'');
 assert.equal(suggestRussianPlate('а сто восемьдесят пять девяносто три').draft,'А185??93');
 assert.equal(suggestRussianPlate('а сто восемьдесят пять эс девяносто три').draft,'А185??93');
});

test('scoped correction identifies only the requested field without changing other identity data',()=>{
 assert.deepEqual(parseIntakeCorrection('name','Семёнов-Иванов Пётр Сергеевич',catalog),{lastName:'Семёнов-Иванов',firstName:'Пётр',middleName:'Сергеевич'});
 assert.deepEqual(parseIntakeCorrection('car','бэха тройка',catalog),{brand:'BMW',model:'3-Series'});
 assert.deepEqual(parseIntakeCorrection('plate','а один восемь пять тамара сергей девяносто три',catalog),{plate:'А185ТС93'});
 assert.equal(parseIntakeCorrection('name','Иванов Иван Лада Приора',catalog),null);
 assert.equal(parseIntakeCorrection('car','BMW неизвестная модель',catalog),null);
 assert.equal(parseIntakeCorrection('plate','а один восемь пять девяносто три',catalog),null);
});
