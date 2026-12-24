import {normalizeArticleBlocks,type ArticleBlock} from '../garage-journal/journal-content';

import {normalizeRichArticle,type RichArticleBlock} from '../garage-journal/journal-rich-document';

/** Public project-N links predate work UUIDs. An explicit historical link
 * belongs to its work, even if the row has moved or has not yet gained a UUID. */
export const storedStudioAlias=(key:unknown)=>typeof key==='string'&&/^project-[1-8]$/.test(key)?key:undefined;
export function studioWorkAlias(stored:Record<string,unknown>,id:string|undefined,index:number):string|undefined{
 return storedStudioAlias(stored.legacyKey)??(id?undefined:'project-'+(index+1));
}
function string(value:unknown,max:number){
 return typeof value==='string'&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value)?value.trim():'';
}
function url(value:unknown){
 if(value===undefined||value===null||value==='')return null;
 const input=string(value,500);
 try{
  const result=new URL(input);
  if(result.protocol!=='https:'||!result.hostname||result.username||result.password||/\s|\\/.test(input))return undefined;
  return result.href;
 }catch{return undefined}
}
export function readStudioWorks(value:unknown){
 if(!Array.isArray(value)||value.length>8)return null;
 const works:{id?:string;title:string;description:string;articleFormat?:2;articleBlocks?:RichArticleBlock[];url?:string;photos?:{id:string;caption:string}[]}[]=[];
 const used=new Set<string>();
 for(const raw of value){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const row=raw as Record<string,unknown>,title=string(row.title,100),link=url(row.url);
  const id=row.id===undefined?undefined:typeof row.id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.id)?row.id.toLowerCase():null;
  if(id===null||id&&works.some(work=>work.id===id))return null;
  const description=row.description===undefined||row.description===''?'':typeof row.description==='string'&&row.description.length<=4000
   &&!/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(row.description)?row.description.replace(/\r\n?/g,'\n').trim():'';
  const photos:{id:string;caption:string}[]=[];
  if(row.photos!==undefined){
   if(!Array.isArray(row.photos)||row.photos.length>6)return null;
   for(const photo of row.photos){
    if(!photo||typeof photo!=='object'||Array.isArray(photo))return null;
    const id=typeof photo.id==='string'?photo.id.toLowerCase():'';
    const caption=photo.caption===undefined||photo.caption===''?'':string(photo.caption,160);
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)||used.has(id)
      ||photo.caption!==undefined&&photo.caption!==''&&!caption)return null;
    used.add(id);
    photos.push({id,caption});
   }
  }
  if(!title||link===undefined||!link&&!photos.length||used.size>24
    ||row.description!==undefined&&row.description!==''&&!description)return null;
  if(link&&works.some(work=>work.url===link))return null;
  let articleBlocks:ArticleBlock[]|undefined;let articleFormat:2|undefined;
  if(Array.isArray(row.articleBlocks)){
   try{
    const allowed=new Set(photos.map(photo=>photo.id));
    const validated=row.articleFormat===2?normalizeRichArticle(row.articleBlocks,undefined,id=>allowed.has(id),{allowEmptyAlt:true}).blocks:normalizeArticleBlocks(row.articleBlocks,undefined,id=>allowed.has(id));
    const inlineImages=validated.flatMap(block=>block.kind==='image'?[block.assetId]:[]);
    if(validated.length&&inlineImages.length===photos.length){articleBlocks=validated;if(row.articleFormat===2)articleFormat=2;}
   }catch{/* Old or inconsistent work uses the preceding text and photo presentation. */}
  }
  works.push({...(id?{id}:{}),title,description,...(link?{url:link}:{}),...(photos.length?{photos}:{}),...(articleBlocks?{articleBlocks}:{}),...(articleFormat?{articleFormat}:{})});
 }
 return works;
}
export function readStudioProfile(value:unknown,now=Date.now(),options:{includeEmptyWorks?:boolean}={}){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>,city=string(row.city,80),verifiedOn=string(row.verifiedOn,10);
 const time=/^\d{4}-\d{2}-\d{2}$/.test(verifiedOn)?Date.parse(verifiedOn+'T00:00:00Z'):NaN;
 if(!city||!Number.isFinite(time)||time>now||new Date(time).toISOString().slice(0,10)!==verifiedOn||
  !Array.isArray(row.services)||!row.services.length||row.services.length>8)return null;
 const services=row.services.map(value=>string(value,64));
 if(!services.every(Boolean)||new Set(services.map(service=>service.toLocaleLowerCase('ru'))).size!==services.length)return null;
 const portfolioUrl=url(row.portfolioUrl),contactUrl=url(row.contactUrl);
 if(portfolioUrl===undefined||contactUrl===undefined||!contactUrl)return null;
 const works=options.includeEmptyWorks&&row.works===undefined?[]:readStudioWorks(row.works);
 const logoPhotoId=typeof row.logoPhotoId==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(row.logoPhotoId)?row.logoPhotoId:undefined;
 return {city,verifiedOn,services,portfolioUrl,contactUrl,...(logoPhotoId?{logoPhotoId}:{}),...(works&&(options.includeEmptyWorks||works.length)?{works}:{})};
}
