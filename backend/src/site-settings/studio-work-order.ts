import {ConflictException} from '@nestjs/common';
import {cabinetWorkId} from './studio-owner-reader-floor';
import {asStudioObject} from './studio-photo-registry';
import {readStudioWorks} from './studio-profile';

const unreadable=()=>new ConflictException('Не удалось безопасно прочитать портфолио и сохранить ссылки. Порядок работ не изменён.');
const invalidOrder=()=>new ConflictException('Откройте свежий список и укажите каждую работу в портфолио ровно один раз.');

/** Move raw JSON, never reserialize documents or replace an existing stable ID. */
export function reorderStudioWorks(stored:unknown,workIds:readonly string[]):unknown[]|null{
 const raw=stored===undefined?[]:stored;
 if(!Array.isArray(raw))throw unreadable();
 const works=readStudioWorks(raw);
 if(!works)throw unreadable();
 const items=works.map((work,index)=>{
  const row=asStudioObject(raw[index]);
  // Use the effective address of the current public reader, even if raw
  // legacy JSON already has a saved alias but has not yet been assigned a UUID.
  const legacy=typeof row.legacyKey==='string'&&/^project-[1-8]$/.test(row.legacyKey)?row.legacyKey:undefined;
  const alias=legacy??(work.id?undefined:'project-'+(index+1));
  const id=cabinetWorkId(work,index);
  return {id,address:alias??id,row:work.id?row:{...row,id,legacyKey:alias}};
 });
 const byId=new Map(items.map(item=>[item.id,item.row]));
 if(byId.size!==items.length||new Set(items.map(item=>item.address)).size!==items.length)throw unreadable();
 if(workIds.length!==items.length||new Set(workIds).size!==items.length||workIds.some(id=>!byId.has(id)))throw invalidOrder();
 if(workIds.every((id,index)=>id===items[index].id))return null;
 return workIds.map(id=>byId.get(id)!);
}
