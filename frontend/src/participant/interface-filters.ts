export type RegistrationFilter='all'|'active'|'history'|'cancelled';
export type CalendarFilter='all'|'open'|'completed';
const normalize=(value:unknown)=>String(value??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
const matches=(parts:unknown[],query:string)=>{const hay=normalize(parts.join(' '));return normalize(query).split(/\s+/).filter(Boolean).every(word=>hay.includes(word))};
const localDay=(now:Date)=>[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
const eventDay=(raw:unknown)=>typeof raw==='string'&&Number.isFinite(Date.parse(raw))?raw.match(/^\d{4}-\d{2}-\d{2}/)?.[0]??null:null;
export function registrationGroup(row:any,now=new Date()):Exclude<RegistrationFilter,'all'>{
 if(row?.status==='CANCELLED')return 'cancelled';
 const day=eventDay(row?.stage?.date);
 return row?.stage?.status==='COMPLETED'||row?.stage?.status==='CANCELLED'||row?.stage?.isDeleted===true||Boolean(day&&day<localDay(now))?'history':'active';
}
export function filterMemberRegistrations<T>(rows:T[],filter:RegistrationFilter,query:string,now=new Date()):T[]{
 return rows.filter((r:any)=>(filter==='all'||registrationGroup(r,now)===filter)&&matches([
  r.stage?.name,r.stage?.city,r.stage?.venue,r.car?.brand,r.car?.model,r.car?.registrationNumber,r.participantNumber,
  ...(r.numbers??[]).flatMap((n:any)=>[n.number,String(n.number??'').padStart(3,'0')]),
  ...(r.classes??[]).flatMap((c:any)=>[c.class?.name,c.class?.direction?.name])
 ],query));
}
export function filterCalendarStages<T>(rows:T[],filter:CalendarFilter,query:string,now=new Date()):T[]{
 return rows.filter((s:any)=>{
  const day=eventDay(s.date);
  const completed=s.status==='COMPLETED';
  const open=s.status==='PUBLISHED'&&s.registrationOpen===true&&day!==null&&day>=localDay(now);
  return (filter==='all'||filter==='completed'&&completed||filter==='open'&&open)&&matches([s.name,s.city,s.venue,s.address,s.stageNumber],query);
 });
}
export function memberEntriesForCar<T>(rows:T[],carId:string):T[]{
 return carId?rows.filter((r:any)=>(r.carId??r.car?.id)===carId):[];
}
