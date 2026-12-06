import {adminEntityPath} from './entity-navigation.ts';
import {matchesJudgeSearch} from './results-operations-model.ts';
type Row=Record<string,any>;
export type SearchDirectory={participants:Row[];cars:Row[];teams:Row[];stages:Row[];registrations:Row[]};
export type SearchHit={id:string;kind:string;label:string;detail:string;path:string};
const normalize=(s:unknown)=>String(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
const name=(p:Row|undefined)=>[p?.lastName,p?.firstName,p?.middleName].filter(Boolean).join(' ');
const car=(c:Row|undefined)=>[c?.brand,c?.model].filter(Boolean).join(' ');
const team=(p:Row)=>typeof p.team==='string'?p.team:p.team?.name;
export function searchAdminDirectory(source:SearchDirectory,query:string):SearchHit[]{
 const q=normalize(query);if(!q)return [];
 const words=q.split(/\s+/),match=(...values:unknown[])=>words.every(w=>normalize(values.filter(Boolean).join(' ')).includes(w));
 const hits:SearchHit[]=[];
 const add=(id:unknown,kind:string,label:string,detail:string,path:string|null)=>{if(typeof id==='string'&&id&&path)hits.push({id:kind+':'+id,kind,label:label||'Без названия',detail,path})};
 const numbered=/^[№#]\s*\d+$/.test(q)||/^\d+$/.test(q);
 if(!numbered){
  for(const p of source.participants)if(match(name(p),p.city,team(p)))add(p.id,'Участник',name(p),[p.city,team(p)].filter(Boolean).join(' · '),adminEntityPath('participant',p.id));
  for(const c of source.cars)if(match(car(c),c.registrationNumber,name(c.participant))||matchesJudgeSearch({car:c,participant:c.participant},query))add(c.id,'Автомобиль',car(c),[c.registrationNumber,name(c.participant)].filter(Boolean).join(' · '),adminEntityPath('car',c.id));
  for(const t of source.teams)if(match(t.name))add(t.id,'Команда',String(t.name??''),'Управление командой',typeof t.id==='string'?'/admin/teams?teamId='+encodeURIComponent(t.id):null);
  for(const s of source.stages)if(match(s.name,s.city,s.stageNumber))add(s.id,'Этап',String(s.name??''),String(s.city??''),adminEntityPath('stage',s.id));
 }
 for(const r of source.registrations)if(r.stageId&&r.id&&(matchesJudgeSearch(r,query)||(!numbered&&match(r.stage?.name,r.stage?.city,car(r.car),name(r.participant),team(r.participant??{})))))add(r.id,'Заявка',name(r.participant)||'Регистрация',[r.participantNumber?'№'+r.participantNumber:'',r.stage?.name,car(r.car)].filter(Boolean).join(' · '),'/admin/registrations?stageId='+encodeURIComponent(r.stageId)+'&view='+encodeURIComponent(r.id));
 return hits.slice(0,50);
}
