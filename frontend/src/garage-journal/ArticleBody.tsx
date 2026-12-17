import {ArrowUpRight} from 'lucide-react';
import {safeHref} from '../public/premium-model';
import {useEffect,useState,type ReactNode} from 'react';
import {getPrivateMediaObjectUrl,getPublicGaragePhotoUrl,releasePrivateMediaUrl} from '../api';
import type {ArticleBlock,ArticlePhoto} from './journal-api';

export function JournalPhoto({block,privatePreview=false}:{block:ArticlePhoto;privatePreview?:boolean}){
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
 return <figure className="garage-article-photo">
  {photo&&!failed?<img src={photo} alt={block.alt} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:
   failed?<span className="garage-photo-error">Фото недоступно{privatePreview&&<button type="button" className="secondary-button" onClick={()=>retry(n=>n+1)}>Повторить</button>}</span>:<span className="garage-photo-placeholder" aria-hidden="true"/>}
  {block.caption&&<figcaption>{block.caption}</figcaption>}
 </figure>;
}

export default function ArticleBody({blocks,body='',privatePreview=false,headingLevel=4,renderPhoto}:{blocks?:ArticleBlock[]|null;body?:string;privatePreview?:boolean;headingLevel?:2|4;renderPhoto?:(photo:ArticlePhoto)=>ReactNode}){
 const Heading=headingLevel===2?'h2':'h4';
 return <div className="garage-article-body">{(blocks??[{kind:'paragraph' as const,text:body}]).map((block,index)=>
  block.kind==='image'?(renderPhoto?<div key={block.assetId}>{renderPhoto(block)}</div>:<JournalPhoto key={block.assetId} block={block} privatePreview={privatePreview}/>):
  block.kind==='heading'?<Heading key={index}>{block.text}</Heading>:
  block.kind==='quote'?<blockquote key={index} className="garage-article-quote">{block.text}</blockquote>:
  block.kind==='list'?<ul key={index} className="garage-article-points">{block.items.filter(Boolean).map((text,index)=><li key={index}>{text}</li>)}</ul>:
  block.kind==='link'?<p key={index}>{/^https:\/\//i.test(block.href)&&safeHref(block.href)?
   <a className="u-text-link garage-article-link" href={safeHref(block.href)} target="_blank" rel="noopener noreferrer">{block.text}<ArrowUpRight size={16} aria-hidden/></a>:block.text}</p>:
  <p key={index} className="garage-journal-text">{block.text}</p>,
 )}</div>;
}
