import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseVehicleDirectoryCsv,modelsForVehicleMake} from '../src/vehicle-directory.ts';
import {resolveVehicleCatalog,emptyVehicleOverrides,availableVehicleDirectory,saveVehicleBrand,archiveVehicleModel} from '../src/admin/vehicle-catalog-management.ts';
import {aliasesForVehicle,saveVehicleAliases,aliasKey,defaultVehicleAliases} from '../src/admin/vehicle-aliases.ts';
import {parseQuickIntake} from '../src/admin/quick-intake-model.ts';
const seed=parseVehicleDirectoryCsv(readFileSync(new URL('../public/catalogs/usd_cars.csv',import.meta.url),'utf8'));
const c=resolveVehicleCatalog(seed);
const make=name=>c.brands.find(b=>b.name===name);
const model=(brand,name)=>c.models.find(m=>m.brandId===make(brand).id&&m.name===name);
const intake=overlay=>{
 const d=availableVehicleDirectory(seed,overlay);
 return {makes:d.makes,modelsFor:b=>modelsForVehicleMake(d,b),brandAliasesFor:b=>d.brandAliases?.get(aliasKey(b))??[],modelAliasesFor:(b,m)=>d.modelAliases?.get(aliasKey(b)+'|'+aliasKey(m))??[]};
};
test('real catalog contains popular spoken aliases, scoped to make and model',()=>{
 for(const [phrase,brand,name] of [
  ['бэха тройка','BMW','3-Series'],['мерс гелик','Mercedes-Benz','G-Class'],['мерседес ешка','Mercedes-Benz','E-Class'],
  ['фольц гольф','Volkswagen','Golf'],['тойота крузак','Toyota','Land Cruiser'],['тойота прадик','Toyota','Land Cruiser Prado'],
  ['суба форик','Subaru','Forester'],['лада четырка','Лада','2114 Самара'],['лада семерка','Лада','2107'],
  ['ниссан кашкай','Nissan','Qashqai'],['шеви лачетти','Chevrolet','Lacetti'],['киа сид','Kia','Ceed'],
  ['хендай солярис','Hyundai','Solaris'],['мазда трешка','Mazda','Mazda3'],['шкода октаха','Skoda','Octavia']
 ]){
  const r=parseQuickIntake('Иванов Иван '+phrase+' А185ТС93',intake());
  assert.equal(r.fields.brand,brand,phrase);assert.equal(r.fields.model,name,phrase);
 }
});
test('multiple aliases can be edited and removed; stable IDs preserve them across a rename',()=>{
 let o=emptyVehicleOverrides();
 const b=make('BMW'),m=model('BMW','3-Series');
 o=saveVehicleAliases(c,o,'brand',b.id,['бумер','баварец','бэха']);
 o=saveVehicleAliases(resolveVehicleCatalog(seed,o),o,'model',m.id,['трешечка','третья серия']);
 let result=parseQuickIntake('Иванов Иван баварец трешечка А185ТС93',intake(o));
 assert.equal(result.fields.model,'3-Series');
 o=saveVehicleBrand(resolveVehicleCatalog(seed,o),o,b.id,'BMW New');
 result=parseQuickIntake('Иванов Иван баварец трешечка А185ТС93',intake(o));
 assert.equal(result.fields.brand,'BMW New');
 o=saveVehicleAliases(resolveVehicleCatalog(seed,o),o,'brand',b.id,[]);
 assert.equal(parseQuickIntake('Иванов Иван баварец трешечка А185ТС93',intake(o)).fields.brand,''); 
});
test('rejects duplicate aliases, same-scope collisions and disabled targets; cross-brand model aliases stay ambiguous',()=>{
 const b=make('BMW'),m=model('BMW','3-Series');
 assert.throws(()=>saveVehicleAliases(c,emptyVehicleOverrides(),'brand',b.id,['мерс']),/используется/);
 assert.throws(()=>saveVehicleAliases(c,emptyVehicleOverrides(),'model',m.id,['трёшка','трешка']),/повтор/);
 assert.throws(()=>saveVehicleAliases(c,emptyVehicleOverrides(),'model',m.id,['пятерка']),/используется/);
 const o=archiveVehicleModel(c,emptyVehicleOverrides(),m.id);
 assert.throws(()=>saveVehicleAliases(resolveVehicleCatalog(seed,o),o,'model',m.id,['тройка']),/включите/);
 assert.equal(parseQuickIntake('Иванов Иван семерка А185ТС93',intake()).fields.model,'');
});
test('bundled aliases map only to real active catalog entries',()=>{
 assert.ok(defaultVehicleAliases('brand',make('BMW').id).includes('бэха'));
 assert.ok(aliasesForVehicle('model',model('Mercedes-Benz','G-Class')).includes('гелик'));
});

test('frontend and backend use exactly the same reviewed default aliases',()=>{
 assert.equal(readFileSync(new URL('../src/admin/vehicle-alias-defaults.ts',import.meta.url),'utf8'),readFileSync(new URL('../../backend/src/site-settings/vehicle-alias-defaults.ts',import.meta.url),'utf8'));
});
