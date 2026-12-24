import {filterEquipmentBrand,publicEquipmentBrands,findPublicEquipment,normalizeEquipmentCatalog,searchPublicEquipment} from './public-equipment-model';

const brand={id:'br1',name:'Альфа',category:'SUBWOOFER',isActive:true};
const entry={id:'one',brand:'Альфа',model:'Ёлка 12',category:'SUBWOOFER',isActive:true};
const catalog=(componentModels:unknown[],componentBrands:unknown[]=[brand])=>({componentModels,componentBrands});

test('exposes stable IDs and safe display fields only, excluding inactive and merged models',()=>{
 const rows=normalizeEquipmentCatalog(catalog([
  {...entry,isDraft:true,id:'draft'},entry,{...entry,id:'archived',isArchived:true},
  {...entry,id:'disabled',isActive:false},{...entry,id:'alias',mergedIntoId:'one'},
  {...entry,id:'other',category:'not-a-category'},
 ]));
 expect(rows).toEqual([{id:'one',brand:'Альфа',model:'Ёлка 12',category:'SUBWOOFER',evidence:null,specs:[]}]);
 expect(normalizeEquipmentCatalog(catalog([entry],[{...brand,isActive:false}]))).toEqual([]);
});

test('handles space/case/ё search without guessing links to old free-text equipment',()=>{
 const state=catalog([entry,{...entry,category:'AMPLIFIER',id:'a',model:'Amp'}]);
 expect(searchPublicEquipment(normalizeEquipmentCatalog(state),'альфа   елка','SUBWOOFER').map(x=>x.id)).toEqual(['one']);
 expect(searchPublicEquipment(normalizeEquipmentCatalog(state),'альфа   елка','AMPLIFIER')).toEqual([]);
 expect(findPublicEquipment(state,'Альфа Ёлка 12')).toBeNull();
});

test('resolves explicit merges without reviving or exposing the obsolete model',()=>{
 const state=catalog([entry,{...entry,id:'old',mergedIntoId:'one',isArchived:true}]);
 expect(findPublicEquipment(state,'old')?.id).toBe('one');
 expect(findPublicEquipment(catalog([entry,{...entry,id:'dead',isArchived:true}]),'dead')).toBeNull();
 expect(findPublicEquipment(catalog([{...entry,id:'old',mergedIntoId:'cycle'},{...entry,id:'cycle',mergedIntoId:'old'}]),'old')).toBeNull();
});

test('rejects duplicate IDs, pre-existing duplicate names, and unsourced specifications',()=>{
 const state=catalog([
  {...entry,id:'duplicate1',model:'Один 10'},{...entry,id:'duplicate2',model:'один  10'},
  {...entry,id:'one',model:'Другой'},{...entry,id:'one',model:'Несогласованный'},
  {...entry,id:'valid',model:'Хороший 10',specs:[{name:'Диаметр',value:'10 дюймов'}]},
 ]);
 const rows=normalizeEquipmentCatalog(state);
 expect(rows.map(x=>x.id)).toEqual(['valid']);
 expect(rows[0].specs).toEqual([]);
});

test('retains validated evidence and exact specs, strips arbitrary model metadata',()=>{
 const rows=normalizeEquipmentCatalog(catalog([{...entry,internal:'private',evidence:{url:'https://manufacturer.example/spec',checkedOn:'2026-12-13'},
  specs:[{name:'Диаметр',value:'12 дюймов',secret:'no'},{name:'',value:'skip'}]}]));
 expect(rows[0].specs).toEqual([{name:'Диаметр',value:'12 дюймов'}]);
 expect(rows[0].evidence).toEqual({url:'https://manufacturer.example/spec',checkedOn:'2026-12-13'});
 expect(Object.hasOwn(rows[0],'internal')).toBe(false);
 const invalid=normalizeEquipmentCatalog(catalog([{...entry,evidence:{url:'https://private:secret@manufacturer.example/spec',checkedOn:'2026-02-31'},
  specs:[{name:'Диаметр',value:'12 дюймов'}]}]));
 expect(invalid[0].evidence).toBeNull();
 expect(invalid[0].specs).toEqual([]);
});

test('brand directories group public models by exact stable spelling and never include hidden or merged models',()=>{
 const rows=normalizeEquipmentCatalog(catalog([
  entry,{...entry,id:'amp',brand:'альфа',model:'Amp',category:'AMPLIFIER'},
  {...entry,id:'old',brand:'Old',model:'Archived',isArchived:true},
  {...entry,id:'x',brand:'Альфа Pro',model:'Sub'},
 ]));
 expect(publicEquipmentBrands(rows,'альфа')).toEqual([
  {name:'Альфа',models:2,categories:['AMPLIFIER','SUBWOOFER']},
  {name:'Альфа Pro',models:1,categories:['SUBWOOFER']},
 ]);
 expect(filterEquipmentBrand(rows,'Альфа').map(model=>model.id).sort()).toEqual(['amp','one']);
 expect(filterEquipmentBrand(rows,'Old')).toEqual([]);
});
test('existing verified catalog categories include power, wiring and processors without remapping IDs',()=>{
 const keys=['DSP','BATTERY','GENERATOR','WIRING','ACCESSORY'] as const;
 const rows=normalizeEquipmentCatalog(catalog(keys.map(category=>({id:'model-'+category,category,brand:'Synthetic',model:category})),[]));
 expect(rows.map(row=>row.category).sort()).toEqual([...keys].sort());
 expect(filterEquipmentBrand(rows,'synthetic')).toHaveLength(5);
});
