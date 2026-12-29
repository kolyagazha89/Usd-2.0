import {BadRequestException,ForbiddenException} from '@nestjs/common';
import {isWikiCmsRow} from './wiki-editorial';
import {newsCoverAsset,isManagedEditorialPhoto} from './news-article';

type Row=Record<string,unknown>;
const object=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value);
const alias=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
function protectedIds(rows:Row[]){
 return new Set(rows.filter(isWikiCmsRow).map(row=>alias(row.id)).filter(Boolean));
}
function privateRow(row:unknown,ids:Set<string>){
 return !object(row)||isWikiCmsRow(row)||ids.has(alias(row.id));
}
/** Retain ambiguous duplicate aliases and malformed historical rows rather
 * than letting an ordinary writer take over a protected article identity. */
export function ordinaryCmsNews(current:Row[]){
 const ids=protectedIds(current);
 return current.filter(row=>!privateRow(row,ids));
}
export function mergeDelegatedCmsNews(current:Row[],incoming:unknown):Row[]{
 if(!Array.isArray(incoming))throw new BadRequestException('Некорректный список новостей (максимум 200).');
 const ids=protectedIds(current);
 const protectedCovers=new Set(current.filter(isWikiCmsRow).map(row=>newsCoverAsset(row.photoUrl)).filter((id):id is string=>!!id&&isManagedEditorialPhoto(id)));
 const previousOrdinary=ordinaryCmsNews(current);
 if(incoming.some(row=>{
  if(!object(row))return false;
  if(isWikiCmsRow(row)||ids.has(alias(row.id)))return true;
  const cover=newsCoverAsset(row.photoUrl);
  if(!cover||!protectedCovers.has(cover))return false;
  const old=previousOrdinary.find(item=>item.id===row.id);
  return !old||old.photoUrl!==row.photoUrl||old.isPublished!==row.isPublished;
 }))
  throw new ForbiddenException('Редакция базы знаний доступна только ADMIN');
 // Keep protected rows, untouched, in their original relative order while
 // respecting the replacement order of the caller's ordinary news.
 const merged:Row[]=[];let next=0;
 for(const row of current){
  if(privateRow(row,ids))merged.push(row);
  else if(next<incoming.length)merged.push(incoming[next++]);
 }
 merged.push(...incoming.slice(next));
 // Existing over-capacity historical records may be preserved or reduced,
 // but a delegated CMS save cannot allocate more slots than before.
 if(merged.length>Math.max(200,current.length))
  throw new BadRequestException('Некорректный список новостей (максимум 200).');
 return merged;
}
export function delegatedFeaturePatch(value:unknown,currentWiki:boolean|undefined):unknown{
 if(!object(value)||!Object.hasOwn(value,'wiki'))return value;
 if(typeof value.wiki!=='boolean'||value.wiki!==currentWiki)
  throw new ForbiddenException('Управление базой знаний доступно только ADMIN');
 // A full ordinary settings form may echo the current value; this is NOT
 // a grant to set (or materialise an implicit default of) the Wiki flag.
 const {wiki:_,...ordinary}=value;
 return ordinary;
}
