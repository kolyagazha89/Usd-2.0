import {BadRequestException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {formatValidatedArticleBlocks} from '../garage-journal/journal-rich-document';
import type {ArticleBlock} from '../garage-journal/journal-content';
import {isWikiCmsRow,visibleWikiArticle} from './wiki-editorial';

const prefix='rules-draft-editorial-';
const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const assetPattern=new RegExp('^'+prefix+'[a-f0-9]{32}-'+uuid+'$');
export const isEditorialPhoto=(target:string)=>target.startsWith(prefix);
export const isManagedEditorialPhoto=(target:string)=>isEditorialPhoto(target)||target.startsWith('news-');
export const validEditorialPhoto=(target:string)=>assetPattern.test(target);
const articlePrefix=(id:string)=>prefix+createHash('sha256').update(id).digest('hex').slice(0,32)+'-';
const belongs=(id:string,target:string)=>validEditorialPhoto(target)&&target.startsWith(articlePrefix(id));
const isObject=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const bad=(message:string):never=>{throw new BadRequestException(message)};
const text=(v:unknown,max:number,optional=false)=>{
 if(typeof v!=='string'||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v)||(!optional&&!v.trim()))
  return bad('Проверьте текст или подпись блока статьи.');
 return v;
};

export function newsCoverAsset(value:unknown){
 if(typeof value!=='string'||/\s|\\/.test(value))return null;
 const match=/^(?:https?:\/\/[^/]+)?\/media\/public-file\/SITE_ASSET\/([^/?#]+)(?:[?#].*)?$/u.exec(value);
 if(!match)return null;
 try{return decodeURIComponent(match[1]);}catch{return null;}
}

export function editorialPhotoFromCover(value:unknown){
 const key=newsCoverAsset(value);
 return key&&isEditorialPhoto(key)?key:null;
}

export function normalizeNewsBlocks(raw:unknown,id:string):ArticleBlock[]{
 if(!Array.isArray(raw)||raw.length>40)return bad('В статье помещается до 40 блоков.');
 const photos=new Set<string>();
 const blocks=raw.map((v):ArticleBlock=>{
  if(!isObject(v))return bad('Некорректный блок статьи.');
  const kind=v.kind;
  if(kind==='paragraph'||kind==='heading'||kind==='quote')return {kind,text:text(v.text,kind==='heading'?120:kind==='quote'?1000:2500)};
  if(kind==='list'){
   if(!Array.isArray(v.items)||!v.items.length||v.items.length>12)return bad('Добавьте от 1 до 12 пунктов списка.');
   return {kind,items:v.items.map(i=>text(i,240))};
  }
  if(kind==='link'){
   const href=text(v.href,1000),label=text(v.text,140);
   try{
    const p=new URL(href);
    if(p.protocol!=='https:'||!p.hostname||p.username||p.password||/\s|\\/.test(href))throw Error();
   }catch{return bad('Укажите HTTPS-ссылку без логина и пароля.');}
   return {kind,text:label,href};
  }
  if(kind!=='image'||typeof v.assetId!=='string'||!belongs(id,v.assetId)||photos.has(v.assetId))
   return bad('Фотография должна быть загружена в эту статью.');
  photos.add(v.assetId);
  return {kind,assetId:v.assetId,alt:text(v.alt,180),caption:text(v.caption??'',240,true)};
 });
 if(photos.size>8||newsBodyFromBlocks(blocks).length>30000)return bad('В статье помещается до 8 фотографий и 30 000 знаков.');
 return blocks;
}

function editorialDocument(row:Record<string,unknown>,id:string){
 const projection=normalizeNewsBlocks(row.blocks,id);
 if(row.articleFormat===undefined||row.articleFormat===1)return projection;
 if(row.articleFormat!==2)return bad('Версия формата статьи не поддерживается.');
 // Media library indexes legacy targetId; never pass a mismatched alias or trust it as a grant.
 const input=(row.blocks as Record<string,unknown>[]).map(block=>{
  if(block.kind!=='image')return block;
  const {targetId,...photo}=block;
  if(targetId!==undefined&&targetId!==photo.assetId)return bad('Некорректная ссылка на фотографию.');
  return photo;
 });
 return formatValidatedArticleBlocks(input,projection,60000);
}

export const newsBodyFromBlocks=(blocks:ArticleBlock[])=>blocks.map(b=>b.kind==='image'?b.caption:b.kind==='list'?b.items.join('\n'):b.text).filter(Boolean).join('\n\n');
export function readNewsBlocks(row:Record<string,unknown>){
 if(!Array.isArray(row.blocks)||typeof row.id!=='string')return null;
 try{
  const blocks=editorialDocument(row,row.id);
  return row.body===newsBodyFromBlocks(blocks)?blocks:null;
 }catch{return null;}
}

export function newsPhotoReferences(row:Record<string,unknown>,strict=false){
 if(typeof row.id!=='string')return [];
 const cover=editorialPhotoFromCover(row.photoUrl);
 if(cover&&!belongs(row.id,cover)&&strict)return bad('Обложка должна быть загружена в эту статью.');
 const blocks=strict&&row.blocks!==undefined?editorialDocument(row,row.id):readNewsBlocks(row)??[];
 if(strict&&row.blocks!==undefined&&row.body!==newsBodyFromBlocks(blocks))return bad('Текст не совпадает с содержимым статьи.');
 const assets=blocks.flatMap(b=>b.kind==='image'?[b.assetId]:[]);
 if(cover&&belongs(row.id,cover))assets.push(cover);
 if(strict&&new Set(assets).size!==assets.length)return bad('Используйте разные изображения для обложки и текста.');
 return assets;
}

export function newsPhotoIsPublic(news:unknown,target:string,wikiEnabled:boolean){
 if(!isManagedEditorialPhoto(target)||!Array.isArray(news))return false;
 // A shared legacy cover alias cannot override a private Wiki reference.
 // A published ordinary row alone is not authority for another hidden article.
 if(news.some(row=>isObject(row)&&isWikiCmsRow(row)&&!(wikiEnabled&&visibleWikiArticle(row))&&
   (newsCoverAsset(row.photoUrl)===target||newsPhotoReferences(row).includes(target))))return false;
 return news.some(row=>isObject(row)&&
  (!isWikiCmsRow(row)||wikiEnabled&&visibleWikiArticle(row))&&
  (isEditorialPhoto(target)
   ? row.isPublished===true&&validEditorialPhoto(target)&&newsPhotoReferences(row).includes(target)
   // Original news cover keys are kept working, including legacy imports whose
   // visibility field was absent. An unpublished article never grants access.
   : row.isPublished!==false&&newsCoverAsset(row.photoUrl)===target));
}
