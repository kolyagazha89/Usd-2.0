import type {ArticleBlock,ArticlePhoto} from '../garage-journal/journal-api';

const prefix='rules-draft-editorial-';
export const isEditorialAsset=(url:unknown):string|null=>{
 if(typeof url!=='string'||/\s|\\/.test(url))return null;
 const match=/^(?:https?:\/\/[^/]+)?\/media\/public-file\/SITE_ASSET\/([^/?#]+)(?:[?#].*)?$/u.exec(url);
 if(!match)return null;
 try{
  const key=decodeURIComponent(match[1]);
  return key.startsWith(prefix)||key.startsWith('news-')?key:null;
 }catch{return null;}
};
export async function newEditorialAssetId(articleId:string){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(articleId));
 const hex=Array.from(new Uint8Array(hash).slice(0,16),byte=>byte.toString(16).padStart(2,'0')).join('');
 return prefix+hex+'-'+crypto.randomUUID();
}

const paragraph=(text:string):ArticleBlock=>({kind:'paragraph',text});
export function legacyNewsParagraphs(body:string){
 const parts=body.replace(/\r\n?/g,'\n').split(/\n{2,}/).filter(Boolean).flatMap(part=>{
  const split:string[]=[];
  let line='';
  for(const char of part){
   if(line.length+char.length>2400){split.push(line);line='';}
   line+=char;
  }
  if(line)split.push(line);
  return split;
 });
 // Very old articles could contain over 40 tiny paragraphs; group them with
 // their separators, rather than truncating to the structured block limit.
 if(parts.length>40){
  const packed:string[]=[];
  for(const part of parts){
   const last=packed.at(-1);
   if(last&&last.length+part.length+2<=2400)packed[packed.length-1]=last+'\n\n'+part;
   else packed.push(part);
  }
  return packed.map(paragraph);
 }
 return parts.length?parts.map(paragraph):[paragraph('')];
}

export const editorialBlockBody=(blocks:ArticleBlock[])=>blocks.map(block=>
 block.kind==='image'?block.caption:block.kind==='list'?block.items.join('\n'):block.text).filter(Boolean).join('\n\n');

export function editableNewsBlocks(item:{body?:string;blocks?:ArticleBlock[]|null}){
 const body=item.body??'';
 return Array.isArray(item.blocks)&&editorialBlockBody(item.blocks)===body?item.blocks:legacyNewsParagraphs(body);
}

export function cleanEditorialBlocks(blocks:ArticleBlock[]):ArticleBlock[]{
 return blocks.flatMap((b):ArticleBlock[]=>{
  if(b.kind==='image')return [{...b,alt:b.alt.trim(),caption:b.caption.trim()}];
  if(b.kind==='list')return b.items.some(i=>i.trim())?[{...b,items:b.items.map(i=>i.trim()).filter(Boolean)}]:[];
  if(b.kind==='link')return b.text.trim()||b.href.trim()?[{...b,text:b.text.trim(),href:b.href.trim()}]:[];
  return b.text.trim()?[{...b,text:b.text.trim()}]:[];
 });
}

export function editorialPhoto(assetId:string,file:File):ArticlePhoto{
 const alt=file.name.replace(/\.[^.]*$/u,'').replace(/[_-]+/g,' ').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,180);
 return {kind:'image',assetId,alt:alt||'Фото к статье',caption:''};
}
