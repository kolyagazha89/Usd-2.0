import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import {articleBlockText} from '../garage-journal/journal-content';
import {normalizeRichArticle} from '../garage-journal/journal-rich-document';
import {asStudioObject} from './studio-photo-registry';
import {cabinetWorkId} from './studio-owner-reader-floor';
import {readStudioWorks,studioWorkAlias} from './studio-profile';

const legacyKeys:Record<string,string[]>={paragraph:['kind','text'],heading:['kind','text'],quote:['kind','text'],list:['kind','items'],link:['kind','text','href'],image:['kind','assetId','alt','caption','cover']};
function unknownLegacyBlocks(blocks:unknown){
 return Array.isArray(blocks)&&blocks.some(b=>{const row=asStudioObject(b);const keys=legacyKeys[String(row.kind)];return !keys||Object.keys(row).some(k=>!keys.includes(k))});
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function archivedStudioWorkId(row:unknown){
 const id=asStudioObject(row).id;
 return typeof id==='string'&&uuid.test(id)?id.toLowerCase():undefined;
}
export type StudioDocumentInput={mode:'create'|'edit';title:string;url?:string;blocks:unknown[]};

/** Replace just the selected work; neighbouring raw JSON, legacy URLs and studio visibility are untouched. */
export function writeStudioDocument(stored:unknown,workId:string,input:StudioDocumentInput,uploads:ReadonlySet<string>,options:{independent?:boolean}={}){
 if(!uuid.test(workId))throw new BadRequestException('Некорректный адрес работы.');
 const raw:unknown[]=stored===undefined?[]:Array.isArray(stored)?stored:[null];
 const works=readStudioWorks(raw);
 if(!works)throw new ConflictException('Не удалось прочитать прежнее портфолио. Работы не изменены.');
 const at=works.findIndex((work,index)=>cabinetWorkId(work,index)===workId);
 if((input.mode==='edit')!== (at>=0)){
  if(at<0)throw new NotFoundException('Работа не найдена.');
  throw new ConflictException('Эта работа уже сохранена. Откройте её из кабинета.');
 }
 if(at<0&&raw.length>=8)throw new BadRequestException('В портфолио помещается до восьми работ.');
 const old=asStudioObject(raw[at]),current=works[at];
 if(current&&(Object.hasOwn(old,'articleDocument')||old.articleFormat===undefined&&unknownLegacyBlocks(old.articleBlocks)||(Object.hasOwn(old,'articleBlocks')&&!current.articleBlocks)||
  (old.articleFormat!==undefined&&(old.articleFormat!==2||!current.articleFormat)))){
  throw new ConflictException('Эта версия документа недоступна для редактирования. Работа не изменена.');
 }
 const allowed=new Set([...uploads,...(current?.photos??[]).map(photo=>photo.id)]);
 const {blocks}=normalizeRichArticle(input.blocks,undefined,id=>allowed.has(id),{allowEmptyAlt:true});
 if(!blocks.length)throw new BadRequestException('Добавьте рассказ или фотографию.');
 const pictures=blocks.flatMap(b=>b.kind==='image'?[b]:[]);
 const photos=[...pictures.filter(p=>p.cover),...pictures.filter(p=>!p.cover)].map(p=>({id:p.assetId,caption:p.caption.slice(0,160).replace(/[\x00-\x1f\x7f]+/g,' ').trim()}));
 const description=blocks.filter(b=>b.kind!=='image').map(articleBlockText).join('\n\n').replace(/\t/g,' ').slice(0,4000).trim();
 const next={...old,id:workId,title:input.title,description,url:input.url?.trim()||undefined,
  photos,articleFormat:2,articleBlocks:blocks,...(current&&!old.id?{legacyKey:studioWorkAlias(old,current.id,at)}:{})};
 // Preserve old-reader readability: a legacy work needs either a photo or an HTTPS project URL.
 if(!photos.length&&!next.url)throw new BadRequestException('Добавьте фото или ссылку на проект.');
 const result=[...raw];result[at<0?raw.length:at]=Object.fromEntries(Object.entries(next).filter(([,v])=>v!==undefined));
 const verified=readStudioWorks(result);
 if(!verified?.[at<0?raw.length:at]?.articleFormat)throw new BadRequestException(options.independent?'Проверьте название, ссылку и фотографии: до 6 на работу. Одно фото нельзя использовать в разных опубликованных работах.':'Проверьте название, ссылку и фотографии: до 6 на работу и 24 на студию. Одно фото нельзя использовать в разных работах.');
 return result;
}

export function moveStudioDocument(stored:unknown,archive:unknown,workId:string,action:'withdraw'|'restore'){
 const visible=stored===undefined?[]:stored,hidden=archive===undefined?[]:archive;
 if(!uuid.test(workId)||!Array.isArray(visible)||!Array.isArray(hidden))throw new ConflictException('Портфолио не изменено.');
 const known=readStudioWorks(visible);if(!known)throw new ConflictException('Сначала проверьте прежнее портфолио.');
 if(action==='restore'){
  const pos=hidden.findIndex(item=>archivedStudioWorkId(item)===workId);
  if(pos<0)throw new NotFoundException('Работа не найдена в архиве.');
  if(visible.length>=8)throw new BadRequestException('В портфолио уже восемь работ.');
  const raw=hidden[pos],parsed=readStudioWorks([raw])?.[0];
  if(parsed?.articleFormat!==2||!parsed.articleBlocks?.length)throw new ConflictException('Эта версия работы не поддерживается.');
  const next=[...visible,raw],keys=next.map((w,i)=>{const r=asStudioObject(w);const id=typeof r.id==='string'?r.id.toLowerCase():undefined;return studioWorkAlias(r,id,i)??id});
  if(!readStudioWorks(next)||new Set(keys).size!==keys.length)throw new ConflictException('Проект, его ссылка или фотографии уже используются в портфолио.');
  return {works:next,archive:hidden.filter((_,i)=>i!==pos)};
 }
 const at=known.findIndex((w,i)=>cabinetWorkId(w,i)===workId);
 if(at<0||known[at].articleFormat!==2)throw new NotFoundException('Статья не найдена.');
 if(hidden.some(w=>archivedStudioWorkId(w)===workId)||hidden.length>=40)throw new ConflictException('Не удалось безопасно сохранить работу в архив.');
 // Freeze every legacy positional URL before a removal shifts neighbours.
 const next=visible.map((row,i)=>known[i].id?row:{...asStudioObject(row),id:cabinetWorkId(known[i],i),legacyKey:studioWorkAlias(asStudioObject(row),known[i].id,i)});
 return {works:next.filter((_,i)=>i!==at),archive:[...hidden,next[at]]};
}
