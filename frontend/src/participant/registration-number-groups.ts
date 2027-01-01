import {groupRegistrationClasses,type StageClassChoice} from './registration-classes.ts';

type NumberedClass=StageClassChoice&{number?:{number?:number|null}|null;sortOrder?:number|null;class?:NonNullable<StageClassChoice['class']>&{sortOrder?:number|null}};
const className=(item:NumberedClass)=>String(item.class?.name??item.name??'');
const numericClass=(name:string)=>Number(name.match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(',','.'))||Number.MAX_SAFE_INTEGER;
const classOrder=(item:NumberedClass)=>Number(item.class?.sortOrder??item.sortOrder??0);
const directionOrder=(item:NumberedClass)=>Number(item.class?.direction?.sortOrder??item.direction?.sortOrder??0);

/** Read-only projection. Keep every persisted sticker number and separate
 * actual imported BassRace from ordinary classes sharing its catalog parent. */
export function registrationNumberGroups<T extends NumberedClass>(entries:readonly T[],fallbackNumber:number){
 const byNumber=new Map<number,T[]>();
 for(const entry of entries){
  const number=Number(entry.number?.number??fallbackNumber);
  if(!byNumber.has(number))byNumber.set(number,[]);
  byNumber.get(number)!.push(entry);
 }
 return [...byNumber].sort(([a],[b])=>a-b).map(([number,items])=>({
  number,
  directions:groupRegistrationClasses(items).map(group=>({...group,sortOrder:Math.min(...group.items.map(directionOrder)),items:group.items.slice().sort((a,b)=>{
   const nameA=className(a),nameB=className(b);
   return (group.bass?numericClass(nameA)-numericClass(nameB):classOrder(a)-classOrder(b))||nameA.localeCompare(nameB,'ru',{numeric:true});
  })})).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,'ru',{numeric:true})),
 }));
}
