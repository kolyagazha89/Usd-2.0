import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {aliasKey,defaultVehicleAliases} from './vehicle-alias-defaults';

type BrandRow={id:string;name:string;aliases?:string[]};
type ModelRow={id:string;brandId:string;name:string;aliases?:string[]};
type Directory={brands:BrandRow[];models:ModelRow[]};

const key=(value:string)=>value.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
const brandId=(name:string)=>'seed-brand:'+encodeURIComponent(key(name));
const modelId=(make:string,model:string)=>'seed-model:'+encodeURIComponent(key(make))+'|'+encodeURIComponent(key(model));

/**
 * Protect the complete effective automobile catalog from ambiguous choices.
 * Row-shape and duplicate-ID validation belongs to SiteSettingsService;
 * this additionally checks seed/overlay relationships and normalized names.
 *
 * Disabled and archived records also occupy their name/identity: allowing
 * duplicates here makes later restore and participant selection ambiguous.
 */
export function assertVehicleDirectoryLinks(seedCsv:string,overrides:Directory):void {
 const brands=new Map<string,BrandRow>(),models=new Map<string,ModelRow>();
 const lines=seedCsv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(lines.shift()!=='марка,модель'||!lines.length)
  throw new InternalServerErrorException('Базовый справочник автомобилей USD повреждён.');
 for(const line of lines){
  const comma=line.indexOf(',');
  if(comma<1||comma===line.length-1||line.indexOf(',',comma+1)!==-1)
   throw new InternalServerErrorException('Базовый справочник автомобилей USD повреждён.');
  const make=line.slice(0,comma).trim(),name=line.slice(comma+1).trim();
  const bid=brandId(make);
  if(!brands.has(bid))brands.set(bid,{id:bid,name:make});
  const mid=modelId(make,name);
  models.set(mid,{id:mid,brandId:bid,name});
 }
 for(const row of overrides.brands)brands.set(row.id,row);
 for(const row of overrides.models)models.set(row.id,row);

 const brandKeys=new Set<string>();
 for(const b of brands.values()){
  const normalized=key(b.name);
  if(brandKeys.has(normalized))
   throw new BadRequestException('Название марки уже используется другой маркой автомобиля.');
  brandKeys.add(normalized);
 }
 const modelKeys=new Set<string>();
 for(const m of models.values()){
  if(!brands.has(m.brandId))
   throw new BadRequestException('Модель ссылается на несуществующую марку автомобиля.');
  const normalized=m.brandId+'|'+key(m.name);
  if(modelKeys.has(normalized))
   throw new BadRequestException('Название модели уже существует у выбранной марки автомобиля.');
  modelKeys.add(normalized);
 }
 // Explicit overrides may not collide with another official name or effective
 // alias in the same scope. Existing default names remain suggestions only.
 const checkAliases=(kind:'brand'|'model',rows:(BrandRow|ModelRow)[])=>{
  const occupied=new Map<string,Set<string>>();
  const scope=(row:BrandRow|ModelRow)=>'brandId' in row?row.brandId:'';
  const address=(row:BrandRow|ModelRow,value:string)=>scope(row)+'|'+aliasKey(value);
  let customCount=0;
  for(const row of rows){
   const aliases=row.aliases;
   if(aliases!==undefined){
    if(!Array.isArray(aliases)||aliases.length>30||aliases.some(a=>typeof a!=='string'||!a.trim()||a.length>80||!aliasKey(a)||/[\u0000-\u001f\u007f]/.test(a)))
     throw new BadRequestException('Некорректные сокращения автомобилей. Не более 30 на запись, до 80 символов.');
    if(new Set(aliases.map(aliasKey)).size!==aliases.length)
     throw new BadRequestException('Повторяющиеся сокращения автомобиля.');
    customCount+=aliases.length;
   }
   for(const name of [row.name,...(aliases??defaultVehicleAliases(kind,row.id))]){
    const id=address(row,name),owners=occupied.get(id)??new Set<string>();
    owners.add(row.id);occupied.set(id,owners);
   }
  }
  if(customCount>10000)throw new BadRequestException('Превышен лимит пользовательских сокращений автомобилей.');
  for(const row of rows)for(const alias of row.aliases??[]){
   if((occupied.get(address(row,alias))?.size??0)>1)
    throw new BadRequestException('Сокращение уже используется другой записью: '+alias+'.');
  }
 };
 checkAliases('brand',[...brands.values()]);
 checkAliases('model',[...models.values()]);
}

let bundledSeed:string|null=null;
/** Use the exact same published seed as participant make/model validation. */
export function assertBundledVehicleDirectoryLinks(directory:Directory):void {
 if(bundledSeed===null){
  try{bundledSeed=readFileSync(join(process.cwd(),'catalogs','usd_cars.csv'),'utf8');}
  catch{throw new InternalServerErrorException('Справочник автомобилей USD временно недоступен.');}
 }
 assertVehicleDirectoryLinks(bundledSeed,directory);
}
