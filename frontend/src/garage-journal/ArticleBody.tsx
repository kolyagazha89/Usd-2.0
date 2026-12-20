import {ArrowUpRight} from 'lucide-react';
import {safeHref} from '../public/premium-model';
import {Fragment,useEffect,useState,type ReactNode} from 'react';
import {getPrivateMediaObjectUrl,getPublicGaragePhotoUrl,releasePrivateMediaUrl} from '../api';
import type {ArticleBlock,ArticlePhoto} from './journal-api';
import type {RichArticleBlock,RichRun} from './rich-article-types';

export function JournalPhoto({block,privatePreview=false,thumbnail=false}:{block:ArticlePhoto;privatePreview?:boolean;thumbnail?:boolean}){
 const [src,setSrc]=useState(''),[failed,setFailed]=useState(false);
 const [revision,retry]=useState(0);
 useEffect(()=>{
  setFailed(false);
  if(!privatePreview)return;
  let active=true,url='';
  setSrc('');
  getPrivateMediaObjectUrl('SITE_ASSET',block.assetId).then(value=>{
   if(!active){releasePrivateMediaUrl(value);return}
   url=value;setSrc(value);
  }).catch(()=>{if(active)setFailed(true)});
  return()=>{active=false;if(url)releasePrivateMediaUrl(url);setSrc('')};
 },[block.assetId,privatePreview,revision]);
 const photo=privatePreview?src:getPublicGaragePhotoUrl(block.assetId);
 const Container=thumbnail?'span':'figure';
 return <Container className="garage-article-photo">
  {photo&&!failed?<img src={photo} alt={block.alt} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:
   failed?<span className="garage-photo-error">Фото недоступно{privatePreview&&!thumbnail&&<button type="button" className="secondary-button" onClick={()=>retry(n=>n+1)}>Повторить</button>}</span>:<span className="garage-photo-placeholder" aria-hidden="true"/>}
  {!thumbnail&&block.caption&&<figcaption>{block.caption}</figcaption>}
 </Container>;
}

function editorialHref(input:string){
 try{
  const url=new URL(input);
  return url.protocol==='https:'&&url.hostname&&!url.username&&!url.password?url.href:undefined;
 }catch{return undefined}
}

function InlineText({text,runs}:{text:string;runs?:RichRun[]}){
 if(!runs?.length||runs.map(run=>run.text).join('').trim()!==text)return <>{text}</>;
 return <>{runs.map((run,index)=>{
  let content:ReactNode=run.text;
  if(run.italic)content=<em>{content}</em>;
  if(run.bold)content=<strong>{content}</strong>;
  const href=run.href?editorialHref(run.href):undefined;
  if(href)content=<a href={href} target="_blank" rel="noopener noreferrer">{content}</a>;
  return <Fragment key={index}>{content}</Fragment>;
 })}</>;
}

function groupEditorialRows(blocks:RichArticleBlock[]){
 const groups:RichArticleBlock[][]=[];
 for(const block of blocks){
  const previous=groups.at(-1),first=previous?.[0];
  if(block.kind==='image'&&block.galleryId&&first?.kind==='image'&&first.galleryId===block.galleryId)previous?.push(block);
  else groups.push([block]);
 }
 return groups;
}

export default function ArticleBody({blocks,body='',privatePreview=false,headingLevel=4,renderPhoto,articleFormat}:{blocks?:RichArticleBlock[]|null;body?:string;privatePreview?:boolean;headingLevel?:2|4;renderPhoto?:(photo:ArticlePhoto)=>ReactNode;articleFormat?:2}){
 const Heading=headingLevel===2?'h2':'h4';
 const Subheading=headingLevel===2?'h3':'h5';
 const allBlocks:RichArticleBlock[]=blocks??[{kind:'paragraph',text:body}];
 const rich=articleFormat===2;
 const photo=(block:ArticlePhoto)=>renderPhoto?<div key={block.assetId}>{renderPhoto(block)}</div>:
  <JournalPhoto key={block.assetId} block={block} privatePreview={privatePreview}/>;
 const groups=rich?groupEditorialRows(allBlocks):allBlocks.map(block=>[block]);
 return <div className={'garage-article-body'+(rich?' garage-article-body--editorial':'')}>{groups.map(([block,...rest],index)=>{
  if(block.kind==='image')return rest.length?<div className="garage-article-gallery" role="group" aria-label="Галерея фотографий" key={block.assetId}>
   {photo(block)}{rest.map(row=>row.kind==='image'?photo(row):null)}
  </div>:photo(block);
  if(block.kind==='heading'){
   const Tag=rich&&block.level===3?Subheading:Heading;
   return <Tag key={index}><InlineText text={block.text} runs={rich?block.runs:undefined}/></Tag>;
  }
  if(block.kind==='quote')return <blockquote key={index} className="garage-article-quote"><InlineText text={block.text} runs={rich?block.runs:undefined}/></blockquote>;
  if(block.kind==='list'){
   const List=rich&&block.ordered?'ol':'ul';
   return <List key={index} className="garage-article-points">{block.items.map((text,i)=>text?<li key={i}>
    <InlineText text={text} runs={rich?block.itemRuns?.[i]:undefined}/>
   </li>:null)}</List>;
  }
  if(block.kind==='link')return <p key={index}>{/^https:\/\//i.test(block.href)&&safeHref(block.href)?
   <a className="u-text-link garage-article-link" href={safeHref(block.href)} target="_blank" rel="noopener noreferrer">{block.text}<ArrowUpRight size={16} aria-hidden/></a>:block.text}</p>;
  if(rich&&block.variant==='divider'&&block.text==='—')return <hr key={index}/>;
  return <p key={index} className="garage-journal-text"><InlineText text={block.text} runs={rich?block.runs:undefined}/></p>;
 })}</div>;
}
