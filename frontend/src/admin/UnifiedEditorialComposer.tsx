import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {getPrivateMediaObjectUrl,releasePrivateMediaUrl,uploadSiteAsset} from '../api';
import {UnifiedArticleDocument} from '../garage-journal/UnifiedArticleDocument';
import type {DocumentBlock} from '../garage-journal/document-engine/model';
import type {mountDocument} from '../garage-journal/document-engine/view';
import {editorialPhoto,newEditorialAssetId} from './news-article-model';
import {validateImageUpload} from './upload-validation';
import './editorial-article.css';

type Engine=ReturnType<typeof mountDocument>;
type Photo=Extract<DocumentBlock,{kind:'image'}>;
type Pending={anchor:string;files:File[];ready?:Photo};
type Props={
 id:string;title:string;blocks:DocumentBlock[];readOnly:boolean;theme?:'light'|'dark';
 onTitle:(s:string)=>void;onBody:(b:DocumentBlock[])=>void;onPending:(v:boolean)=>void;
 photoAdapter?:{upload:(file:File)=>Promise<string>;read:(assetId:string)=>Promise<string>};
};

/** The authoring surface is shared; editorial media still uses the ADMIN-only,
 * article-scoped upload contract, never a garage endpoint or a public preview URL. */
export default function UnifiedEditorialComposer(props:Props){
 const current=useRef(props),engine=useRef<Engine|null>(null),pending=useRef<Pending|null>(null),following=useRef<Pending|null>(null),busy=useRef(false);
 const mounted=useRef(true),container=useRef<HTMLDivElement>(null),headline=useRef<HTMLTextAreaElement>(null);
 useLayoutEffect(()=>{
  const el=headline.current;if(!el)return;
  const fit=()=>{el.style.height='auto';el.style.height=el.scrollHeight+'px'};
  fit();window.addEventListener('resize',fit);return()=>window.removeEventListener('resize',fit);
 },[props.title]);
 const [message,setMessage]=useState(''),[failed,setFailed]=useState(false);
 current.current=props;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const cancel=()=>{
  if(pending.current)engine.current?.cancelPhotos(pending.current.anchor);
  pending.current=null;current.current.onPending(false);setFailed(false);setMessage('');
 };
 const flush=async()=>{
  const job=pending.current,e=engine.current;
  if(!job||!e||busy.current||current.current.readOnly)return;
  busy.current=true;setFailed(false);setMessage('Загружаем фотографии…');
  try{
   while(job.files.length){
    const file=job.files[0],blocks=e.blocks();
    if(blocks.length>=40||blocks.filter(b=>b.kind==='image').length>=8)
     throw Error('Освободите место: в статье до 40 блоков и 8 фото.');
    if(!job.ready){
     const adapter=current.current.photoAdapter;
     const id=adapter?await adapter.upload(file):await newEditorialAssetId(current.current.id);
     if(!adapter)await uploadSiteAsset(id,file);
     if(!mounted.current||engine.current!==e||pending.current!==job)return;
     job.ready=editorialPhoto(id,file);
    }
    const photo=job.ready;
    if(!e.insertPhotos(job.anchor,[photo]))throw Error('Место вставки больше недоступно. Уберите загрузку и выберите новое место.');
    // Commit each completed photo to the manuscript (and therefore tab recovery)
    // before waiting for the next file. A later error/cancel cannot discard it.
    job.files.shift();job.ready=undefined;
    if(job.files.length){
     const position=e.blocks().findIndex(b=>b.kind==='image'&&b.assetId===photo.assetId);
     following.current=job;
     try{
      if(position<0||!e.startPhotos(job.files,position+1))throw Error('Выберите место для оставшихся фото заново.');
     }finally{following.current=null}
    }
   }
   pending.current=null;current.current.onPending(false);setMessage('Фотографии добавлены.');
  }catch(err){
   if(mounted.current){setFailed(true);setMessage(err instanceof Error?err.message:'Не удалось загрузить фото.')}
  }finally{busy.current=false}
 };
 const add=(files:File[],anchor:string)=>{
  const e=engine.current;if(!e)return;
  if(following.current){following.current.anchor=anchor;return}
  if(pending.current||busy.current){e.cancelPhotos(anchor);setMessage('Сначала завершите текущую загрузку.');return}
  const bad=files.map(validateImageUpload).find(Boolean);
  if(bad||e.blocks().filter(b=>b.kind==='image').length+files.length>8){
   e.cancelPhotos(anchor);setMessage(bad||'Можно добавить до 8 фотографий.');return;
  }
  pending.current={anchor,files:[...files]};current.current.onPending(true);void flush();
 };
 const renderPhoto=(photo:Photo)=>{
  let active=true,url='';
  const el=document.createElement('div'),image=document.createElement('img'),notice=document.createElement('span');
  el.className='editorial-document-photo';image.alt=photo.alt;image.hidden=true;
  const details=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='Настройки фото';details.append(summary);
  const label=document.createElement('label'),alt=document.createElement('input');
  label.textContent='Описание фото';alt.value=photo.alt;alt.maxLength=180;label.append(alt);details.append(label);
  const action=(parent:HTMLElement,name:string,fn:()=>void)=>{
   const b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=fn;parent.append(b);return b;
  };
  const change=(op:'alt'|'delete'|'up'|'down')=>{
   const e=engine.current;if(!e||current.current.readOnly||e.view.isDestroyed)return;
   const tr=e.view.state.tr;let pos=-1;
   tr.doc.forEach((node,offset)=>{if(node.type.name==='photo'&&node.attrs.assetId===photo.assetId)pos=offset});
   const node=pos<0?null:tr.doc.nodeAt(pos);if(!node)return;
   if(op==='alt'){
    if(!alt.value.trim()){setMessage('Укажите описание фотографии.');alt.focus();return;}
    tr.setNodeMarkup(pos,undefined,{...node.attrs,alt:alt.value.trim()});
   }else if(op==='delete')tr.delete(pos,pos+node.nodeSize);
   else{
    const index=tr.doc.resolve(pos).index(0),i=op==='up'?index-1:index;
    if(i<0||i+1>=tr.doc.childCount)return;
    const a=tr.doc.child(i),b=tr.doc.child(i+1),start=op==='up'?pos-a.nodeSize:pos;
    tr.replaceWith(start,start+a.nodeSize+b.nodeSize,[b,a]);
   }
   e.view.dispatch(tr);e.view.focus();
  };
  action(details,'Сохранить описание',()=>change('alt'));action(details,'Выше',()=>change('up'));
  action(details,'Ниже',()=>change('down'));action(details,'Удалить фото',()=>change('delete'));
  const load=()=>{notice.textContent='Загружаем фото…';retry.hidden=true;
   void (current.current.photoAdapter?.read(photo.assetId)??getPrivateMediaObjectUrl('SITE_ASSET',photo.assetId)).then(src=>{
    if(!active){releasePrivateMediaUrl(src);return}
    if(url)releasePrivateMediaUrl(url);url=src;image.src=src;image.hidden=false;notice.textContent='';
   }).catch(()=>{if(active){notice.textContent='Фото не загрузилось.';retry.hidden=false}});
  };
  el.append(image,notice);const retry=action(el,'Повторить просмотр фото',load);
  image.onerror=()=>{if(active){image.hidden=true;notice.textContent='Фото не загрузилось.';retry.hidden=false}};
  el.append(details);load();
  return {element:el,dispose:()=>{active=false;if(url)releasePrivateMediaUrl(url)}};
 };
 return <div ref={container} className="settings-field-wide editorial-composer editorial-unified">
  <textarea ref={headline} rows={1} className="editorial-unified-title" aria-label="Заголовок статьи" placeholder="Заголовок статьи"
   value={props.title} maxLength={160} readOnly={props.readOnly} onChange={ev=>props.onTitle(ev.currentTarget.value.replace(/[\n\r]+/g,' '))} onKeyDown={ev=>{if(ev.key==='Enter'&&!ev.nativeEvent.isComposing){ev.preventDefault();engine.current?.view.focus()}}}/>
  <UnifiedArticleDocument blocks={props.blocks} readOnly={props.readOnly} onMount={value=>{engine.current=value}}
   theme={props.theme??'light'} stickyHeader={()=>container.current?.closest('.main')?.querySelector<HTMLElement>(':scope > .topbar')??null}
   onChange={props.onBody} onFiles={add} renderPhoto={renderPhoto}/>
  {message&&<div role="status" className="editorial-photo-status">{message}{failed&&<>
   <button type="button" className="secondary-button compact" onClick={()=>void flush()}>Повторить загрузку</button>
   <button type="button" className="secondary-button compact" onClick={cancel}>Убрать загрузку</button>
  </>}</div>}
 </div>;
}
