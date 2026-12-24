export const equipmentCategories=['HEAD_UNIT','AMPLIFIER','SUBWOOFER','AUDIO_COMPONENT','DSP','BATTERY','GENERATOR','WIRING','ACCESSORY'] as const;
export type EquipmentCategory=typeof equipmentCategories[number];
export type PublicEquipmentModel={
 id:string;brand:string;model:string;category:EquipmentCategory;
 evidence:{url:string;checkedOn:string}|null;specs:{name:string;value:string}[];
};

const categories=new Set<string>(equipmentCategories);
const sort=new Intl.Collator('ru',{sensitivity:'base',numeric:true});
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const asList=(value:unknown)=>Array.isArray(value)?value.map(record):[];
const fold=(value:string)=>value.toLocaleLowerCase('ru').replace(/ё/gu,'е');
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(value);
function name(value:unknown,max:number){
 if(typeof value!=='string'||/[\u0000-\u001f\u007f]/u.test(value))return '';
 const clean=value.trim().replace(/\s+/gu,' ');
 return clean.length<=max?clean:'';
}
function category(value:unknown):EquipmentCategory|null{
 return typeof value==='string'&&categories.has(value)?value as EquipmentCategory:null;
}
function isPublished(row:Record<string,unknown>){
 return row.isActive!==false&&row.isArchived!==true&&row.isDraft!==true&&!row.mergedIntoId;
}
function evidence(value:unknown):PublicEquipmentModel['evidence']{
 const input=record(value),checkedOn=input.checkedOn;
 if(typeof checkedOn!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(checkedOn))return null;
 const date=new Date(checkedOn+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==checkedOn)return null;
 if(typeof input.url!=='string'||input.url.length>600)return null;
 try{
  const url=new URL(input.url);
  if(url.protocol!=='https:'||url.username||url.password||!url.hostname.includes('.')||
   /\.(?:local|localhost|internal)$/i.test(url.hostname))return null;
  return {url:url.href,checkedOn};
 }catch{return null}
}
function key(category:string,brand:string,model:string){
 return JSON.stringify([category,fold(brand),fold(model)]);
}

export function normalizeEquipmentCatalog(value:unknown):PublicEquipmentModel[]{
 const raw=record(value),modelRows=asList(raw.componentModels),brands=asList(raw.componentBrands);
 const idCount=new Map<string,number>(),badBrands=new Set<string>();
 for(const model of modelRows)if(validId(model.id))idCount.set(model.id,(idCount.get(model.id)??0)+1);
 for(const brand of brands){
  const type=category(brand.category),label=name(brand.name,100);
  if(type&&label&&!isPublished(brand))badBrands.add(key(type,label,''));
 }
 const rows:PublicEquipmentModel[]=[],nameCount=new Map<string,number>();
 for(const model of modelRows){
  const id=model.id,type=category(model.category),brand=name(model.brand,100),label=name(model.model,160);
  if(!type||!brand||!label||!validId(id)||idCount.get(id)!==1||!isPublished(model)||badBrands.has(key(type,brand,'')))continue;
  const source=evidence(model.evidence);
  const names=new Set<string>();
  const specs=source?asList(model.specs).slice(0,25).flatMap(spec=>{
   const title=name(spec.name,75),text=name(spec.value,150);
   if(!title||!text||names.has(fold(title)))return [];
   names.add(fold(title));return [{name:title,value:text}];
  }):[];
  const nameKey=key(type,brand,label);
  nameCount.set(nameKey,(nameCount.get(nameKey)??0)+1);
  rows.push({id,brand,model:label,category:type,evidence:source,specs});
 }
 return rows.filter(row=>nameCount.get(key(row.category,row.brand,row.model))===1)
  .sort((a,b)=>sort.compare(a.brand,b.brand)||sort.compare(a.model,b.model)||a.id.localeCompare(b.id));
}

export function searchPublicEquipment(rows:PublicEquipmentModel[],query:string,categoryFilter?:string){
 const words=fold(query).trim().split(/\s+/u).filter(Boolean);
 return rows.filter(row=>{
  if(categoryFilter&&row.category!==categoryFilter)return false;
  const target=fold(row.brand+' '+row.model);
  return words.every(word=>target.includes(word));
 });
}

export function findPublicEquipment(value:unknown,id:string):PublicEquipmentModel|null{
 if(!validId(id))return null;
 const active=normalizeEquipmentCatalog(value),all=asList(record(value).componentModels),seen=new Set<string>();
 const index=new Map<string,Record<string,unknown>>();
 const duplicates=new Set<string>();
 for(const row of all)if(validId(row.id)){
  if(index.has(row.id))duplicates.add(row.id);
  index.set(row.id,row);
 }
 let candidate=id;
 while(!seen.has(candidate)&&seen.size<10&&!duplicates.has(candidate)){
  const found=active.find(item=>item.id===candidate);
  if(found)return found;
  seen.add(candidate);
  const target=index.get(candidate)?.mergedIntoId;
  if(!validId(target))return null;
  candidate=target;
 }
 return null;
}

const brandKey=(value:string)=>fold(value.normalize('NFKC').trim().replace(/\s+/gu,' '));
export function filterEquipmentBrand(rows:PublicEquipmentModel[],brand:string){
 const key=brandKey(brand);
 return key?rows.filter(row=>brandKey(row.brand)===key):rows;
}
export function publicEquipmentBrands(rows:PublicEquipmentModel[],query:string){
 const buckets=new Map<string,{name:string;models:number;categories:Set<EquipmentCategory>}>();
 for(const model of rows){
  const key=brandKey(model.brand);
  const item=buckets.get(key)??{name:model.brand,models:0,categories:new Set<EquipmentCategory>()};
  item.models++;item.categories.add(model.category);
  // Pick a stable display variant rather than depending on category order.
  if(model.brand!==item.name&&model.brand===model.brand[0]?.toLocaleUpperCase('ru')+model.brand.slice(1))item.name=model.brand;
  buckets.set(key,item);
 }
 const requested=brandKey(query);
 return Array.from(buckets.entries()).filter(([key])=>key.includes(requested)).map(([,row])=>{
  const categories=equipmentCategories.filter(category=>row.categories.has(category));
  return {name:row.name,models:row.models,categories};
 }).sort((a,b)=>sort.compare(a.name,b.name));
}
