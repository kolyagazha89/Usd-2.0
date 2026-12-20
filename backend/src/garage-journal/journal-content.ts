import {BadRequestException} from '@nestjs/common';

export type ArticleBlock =
 | {kind:'paragraph'|'heading'|'quote';text:string}
 | {kind:'list';items:string[]}
 | {kind:'link';text:string;href:string}
 | {kind:'image';assetId:string;alt:string;caption:string;cover?:true};

const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const photoPattern=new RegExp('^garage-journal-('+uuid+')-('+uuid+')$','i');
export const garagePhotoEntryId=(assetId:string)=>photoPattern.exec(assetId)?.[1]??null;
export const isGaragePhotoTarget=(targetId:string)=>targetId.startsWith('garage-journal-');
export const unsafeArticleText=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

function text(input:unknown,limit:number,optional=false){
 if(typeof input!=='string')throw new BadRequestException('Заполните текст, подпись или описание фото.');
 const value=input.replace(/\r\n?/g,'\n').trim();
 if(value.length>limit||unsafeArticleText.test(value)||(!optional&&!value))throw new BadRequestException('Проверьте длину блока статьи.');
 return value;
}
export function normalizeArticleLink(raw:unknown){
 if(typeof raw!=='string'||raw.length>1000||/\s|\\/.test(raw))throw new BadRequestException('Укажите HTTPS-ссылку.');
 try{
  const url=new URL(raw);
  if(url.protocol!=='https:'||!url.hostname||url.username||url.password)throw Error();
  return url.href;
 }catch{throw new BadRequestException('Укажите HTTPS-ссылку без логина и пароля.');}
}
export function articleBlockText(block:ArticleBlock){
 return block.kind==='image'?block.caption:block.kind==='list'?block.items.join(' '):block.text;
}
export function normalizeArticleBlocks(raw:unknown,entryId?:string,allowImage?:(assetId:string)=>boolean,options:{allowEmptyAlt?:boolean}={}):ArticleBlock[]{
 if(!Array.isArray(raw)||raw.length>40)throw new BadRequestException('В статье может быть до 40 блоков.');
 const seen=new Set<string>();
 let hasCover=false;
 const blocks=raw.map((value):ArticleBlock=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new BadRequestException('Некорректный блок статьи.');
  const {kind}=value;
  if(kind==='paragraph'||kind==='heading'||kind==='quote')return {kind,text:text(value.text,kind==='heading'?120:kind==='quote'?1000:2500)};
  if(kind==='list'){
   if(!Array.isArray(value.items)||!value.items.length||value.items.length>12)throw new BadRequestException('Добавьте от 1 до 12 пунктов списка.');
   return {kind,items:value.items.map((row:unknown)=>text(row,240))};
  }
  if(kind==='link')return {kind,text:text(value.text,140),href:normalizeArticleLink(value.href)};
  if(kind!=='image'||typeof value.assetId!=='string'||!(allowImage?allowImage(value.assetId):entryId&&garagePhotoEntryId(value.assetId)===entryId)||seen.has(value.assetId)){
   throw new BadRequestException('Добавьте фотографии, загруженные в эту статью.');
  }
  if(value.cover!==undefined&&(value.cover!==true||hasCover))throw new BadRequestException('Выберите одну обложку из фотографий статьи.');
  if(value.cover===true)hasCover=true;
  seen.add(value.assetId);
  return {kind,assetId:value.assetId,alt:text(value.alt,180,options.allowEmptyAlt===true),caption:text(value.caption??'',240,true),...(value.cover===true?{cover:true as const}:{})};
 });
 if(seen.size>8||blocks.reduce((n,block)=>n+(block.kind==='image'?block.caption.length+block.alt.length:articleBlockText(block).length+(block.kind==='link'?block.href.length:0)),0)>12000){
  throw new BadRequestException('В статье помещается до 8 фотографий и 12 000 знаков.');
 }
 return blocks;
}

export function readArticleBlocks(raw:unknown,entryId:string,body:string,showImages=true):ArticleBlock[]{
 try{
  if(Array.isArray(raw))return normalizeArticleBlocks(raw,entryId).filter(block=>showImages||block.kind!=='image');
 }catch{/* Old or incomplete data never outputs unknown URLs or HTML. */}
 return body?[{kind:'paragraph',text:body}]:[];
}
