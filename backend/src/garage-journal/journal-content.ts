import {BadRequestException} from '@nestjs/common';

export type ArticleBlock =
 | {kind:'paragraph'|'heading';text:string}
 | {kind:'image';assetId:string;alt:string;caption:string};

const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const photoPattern=new RegExp('^garage-journal-('+uuid+')-('+uuid+')$','i');
export const garagePhotoEntryId=(assetId:string)=>photoPattern.exec(assetId)?.[1]??null;
export const isGaragePhotoTarget=(targetId:string)=>targetId.startsWith('garage-journal-');
const unsafe=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

function text(input:unknown,limit:number,optional=false){
 if(typeof input!=='string')throw new BadRequestException('Заполните текст, подпись или описание фото.');
 const value=input.replace(/\r\n?/g,'\n').trim();
 if(value.length>limit||unsafe.test(value)||(!optional&&!value))throw new BadRequestException('Проверьте длину блока статьи.');
 return value;
}
export function normalizeArticleBlocks(raw:unknown,entryId?:string):ArticleBlock[]{
 if(!Array.isArray(raw)||raw.length>40)throw new BadRequestException('В статье может быть до 40 блоков.');
 const seen=new Set<string>();
 const blocks=raw.map((value):ArticleBlock=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new BadRequestException('Некорректный блок статьи.');
  const {kind}=value;
  if(kind==='paragraph'||kind==='heading')return {kind,text:text(value.text,kind==='heading'?120:2500)};
  if(kind!=='image'||typeof value.assetId!=='string'||!entryId||garagePhotoEntryId(value.assetId)!==entryId||seen.has(value.assetId)){
   throw new BadRequestException('Добавьте фотографии, загруженные в эту статью.');
  }
  seen.add(value.assetId);
  return {kind,assetId:value.assetId,alt:text(value.alt,180),caption:text(value.caption??'',240,true)};
 });
 if(seen.size>8||blocks.reduce((n,block)=>n+(block.kind==='image'?block.caption.length+block.alt.length:block.text.length),0)>12000){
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
