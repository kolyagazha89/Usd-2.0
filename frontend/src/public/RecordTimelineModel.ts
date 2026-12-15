type RecordPoint = {
 source: 'record'|'result'; sourceId:string; occurredAt:string;
 class:{id:string}; unit:string; rulesVersion?:string|null;
};

export function groupRecordTimeline<T extends RecordPoint>(rows:readonly T[]) {
 const groups=new Map<string,T[]>();
 for(const row of rows){
  if(row.source!=='record')continue;
  const edition=row.rulesVersion?.trim()||null;
  // No edition means we cannot establish comparability, even within one class.
  const key=JSON.stringify([row.class.id,row.unit,edition,edition===null?row.sourceId:null]);
  const group=groups.get(key);
  if(group)group.push(row);else groups.set(key,[row]);
 }
 return [...groups].map(([key,points])=>({
  key, points:points.sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)),
 }));
}
