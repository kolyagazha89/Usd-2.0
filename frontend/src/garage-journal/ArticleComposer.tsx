import {useEffect,useId,useLayoutEffect,useRef,useState,type ClipboardEvent,type KeyboardEvent,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,Heading2,ImagePlus,Link2,List,Quote,Trash2} from 'lucide-react';
import type {ArticleBlock,ArticlePhoto} from './journal-api';
import {ARTICLE_BLOCK_LIMIT,PARAGRAPH_LIMIT,isText,paragraph,pasteParagraphs,replaceArticleBlocks} from './journal-editing';
import {JournalPhoto} from './ArticleBody';
import './garage-journal.css';

export type EditorDocument={title:string;blocks:ArticleBlock[]};
export function ArticleComposer({document,change,addPhotos,busy,incomplete,renderImage,autoFocus=true,titleLimit=120}:{
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[],position:number,preparedDocument?:EditorDocument)=>void;
 busy:boolean;incomplete:boolean;renderImage?:(photo:ArticlePhoto)=>ReactNode;autoFocus?:boolean;titleLimit?:number;
}){
 const [active,setActive]=useState<number|null>(null),[tip,setTip]=useState('');
 const {title,blocks}=document;
 const hintId=useId(),titleInput=useRef<HTMLInputElement>(null),canvas=useRef<HTMLDivElement>(null);
 const requestedFocus=useRef<{index:number;caret?:number}|null>(null);
 const structuralLock=busy||incomplete;
 const last=blocks.at(-1),hasTail=blocks.length<ARTICLE_BLOCK_LIMIT&&last?.kind!=='paragraph';
 const rows=hasTail?[...blocks,paragraph()]:blocks;
 const current=Math.min(active??Math.max(0,blocks.length-1),rows.length-1);
 const insertionIndex=Math.min(blocks.length,current+1);
 const replaceEmpty=rows[current]?.kind==='paragraph'&&isText(rows[current])&&rows[current].text.trim()==='';
 const insertLocked=structuralLock||(blocks.length>=ARTICLE_BLOCK_LIMIT&&!replaceEmpty);
 useEffect(()=>{
  const input=titleInput.current;
  if(!autoFocus||!input||!input.getClientRects().length)return;
  input.focus({preventScroll:true});
  const rect=input.getBoundingClientRect();
  if(rect.top<96||rect.bottom>window.innerHeight-96)input.scrollIntoView({block:'center',behavior:'instant'});
 },[]);
 useLayoutEffect(()=>{
  const target=requestedFocus.current;
  if(!target||busy)return;
  requestedFocus.current=null;
  const field=canvas.current?.querySelector<HTMLInputElement|HTMLTextAreaElement>('[data-composer-row="'+target.index+'"] :is(textarea,input:not([type=file]))');
  field?.focus();
  if(field&&target.caret!==undefined&&field.type!=='url')field.setSelectionRange(target.caret,target.caret);
 });
 const apply=(next:ArticleBlock[],index?:number,caret?:number)=>{
  if(index!==undefined){requestedFocus.current={index,caret};setActive(index)}
  setTip('');change({...document,blocks:next});
 };
 const update=(index:number,block:ArticleBlock)=>apply(replaceArticleBlocks(blocks,index,1,[block]));
 const move=(index:number,delta:number)=>{
  if(structuralLock)return;
  const next=blocks.slice();[next[index],next[index+delta]]=[next[index+delta],next[index]];
  apply(next,index+delta);
 };
 const add=(kind:'heading'|'quote'|'list'|'link')=>{
  if(insertLocked)return;
  const block:ArticleBlock=kind==='list'?{kind,items:['']}:kind==='link'?{kind,text:'',href:''}:{kind,text:''};
  const index=replaceEmpty?Math.min(current,blocks.length):insertionIndex;
  apply(replaceArticleBlocks(blocks,index,replaceEmpty?1:0,[block]),index);
 };
 const photo=(files:File[],afterBlock?:number,target?:EventTarget|null)=>{
  if(!files.length||structuralLock||blocks.length>=ARTICLE_BLOCK_LIMIT)return;
  // Drop belongs to the nearest block edge. The picker and image paste use
  // the caret from the active paragraph (even after focus moves to the picker).
  const targetRow=target instanceof window.Element?target.closest<HTMLElement>('[data-composer-row]'):null;
  const index=targetRow?Number(targetRow.dataset.composerRow):current;
  let position=afterBlock??Math.min(blocks.length,index+1),preparedDocument:EditorDocument|undefined;
  const block=blocks[index];
  const field=afterBlock===undefined?(target instanceof window.HTMLTextAreaElement?target:
   canvas.current?.querySelector<HTMLTextAreaElement>('[data-composer-row="'+current+'"] .garage-editor-row-text')):null;
  if(field&&block?.kind==='paragraph'){
   const pos=field.selectionStart??block.text.length;
   if(pos===0)position=index;
   else if(pos<block.text.length){
    if(blocks.length+1>=ARTICLE_BLOCK_LIMIT){setTip('Чтобы вставить фото внутри абзаца, освободите два места в статье.');return}
    position=index+1;
    preparedDocument={...document,blocks:replaceArticleBlocks(blocks,index,1,[paragraph(block.text.slice(0,pos)),paragraph(block.text.slice(pos))])};
   }
  }
  setActive(position);addPhotos(files,position,preparedDocument);
 };
 const enter=(index:number,block:ArticleBlock,target:HTMLInputElement|HTMLTextAreaElement)=>{
  if(!isText(block))return;
  if(structuralLock||blocks.length+(index===blocks.length?2:1)>ARTICLE_BLOCK_LIMIT){
   setTip(incomplete?'Завершите или пропустите загрузку фото, чтобы добавить абзац.':'В статье помещается до 40 блоков.');return;
  }
  const start=target.selectionStart??block.text.length,end=target.selectionEnd??start;
  apply(replaceArticleBlocks(blocks,index,1,[{...block,text:block.text.slice(0,start)},paragraph(block.text.slice(end))]),index+1,0);
 };
 const onTextKey=(event:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>,index:number,block:ArticleBlock)=>{
  if(event.nativeEvent.isComposing||!isText(block))return;
  if(event.key==='Enter'&&(!event.shiftKey||block.kind==='heading')){event.preventDefault();enter(index,block,event.currentTarget);return}
  if(event.key!=='Backspace'||structuralLock||index===0||block.kind!=='paragraph'||event.currentTarget.selectionStart!==0||event.currentTarget.selectionEnd!==0)return;
  const previous=blocks[index-1];
  if(previous?.kind==='paragraph'&&isText(previous)&&previous.text.length+block.text.length<=PARAGRAPH_LIMIT){
   event.preventDefault();apply(replaceArticleBlocks(blocks,index-1,2,[paragraph(previous.text+block.text)]),index-1,previous.text.length);
  }else if(!block.text&&index<blocks.length){
   event.preventDefault();apply(replaceArticleBlocks(blocks,index,1,[]),index-1);
  }
 };
 const pasteText=(event:ClipboardEvent<HTMLTextAreaElement>,index:number,block:ArticleBlock)=>{
  if(!isText(block)||block.kind!=='paragraph'||event.clipboardData.files.length)return;
  const text=event.clipboardData.getData('text/plain');
  if(!/[\r\n]/.test(text))return;
  event.preventDefault();
  const field=event.currentTarget,end=field.selectionEnd??0;
  const parts=pasteParagraphs(block.text,field.selectionStart??0,end,text);
  if(structuralLock){setTip('Завершите или пропустите загрузку фото, чтобы вставить несколько абзацев.');return}
  if(blocks.length+parts.length-(index<blocks.length?1:0)>ARTICLE_BLOCK_LIMIT||parts.some(part=>isText(part)&&part.text.length>PARAGRAPH_LIMIT)){
   setTip('Вставьте текст частями: до 2 500 символов в абзаце и до 40 блоков в статье.');return;
  }
  const tail=parts.at(-1);
  apply(replaceArticleBlocks(blocks,index,1,parts),index+parts.length-1,isText(tail)?tail.text.length-(block.text.length-end):0);
 };
 const names={paragraph:'Абзац',heading:'Подзаголовок',quote:'Цитата',list:'Список',link:'Ссылка',image:'Фотография'} as const;
 const toolbar=<div className="garage-editor-composer-tools" role="group" aria-label="Вставка в статью">
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить подзаголовок" title="Подзаголовок" onClick={()=>add('heading')}><Heading2 size={18}/></button>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить цитату" title="Цитата" onClick={()=>add('quote')}><Quote size={18}/></button>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить список" title="Список" onClick={()=>add('list')}><List size={18}/></button>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить ссылку" title="Ссылка" onClick={()=>add('link')}><Link2 size={18}/></button>
  <label className="secondary-button garage-editor-file"><ImagePlus size={18}/>Фото<input type="file" aria-label="Добавить фото" multiple accept="image/jpeg,image/png,image/webp" disabled={structuralLock||blocks.length>=ARTICLE_BLOCK_LIMIT} onChange={event=>{photo(Array.from(event.target.files??[]));event.target.value=''}}/></label>
 </div>;
 return <div className="garage-editor-composer" onDragOver={event=>{
  if(event.dataTransfer.types.includes('Files'))event.preventDefault();
 }} onDrop={event=>{
  if(!event.dataTransfer.files.length)return;
  event.preventDefault();
  const images=Array.from(event.dataTransfer.files).filter(file=>file.type.startsWith('image/'));
  const row=(event.target instanceof window.Element?event.target:null)?.closest<HTMLElement>('[data-composer-row]');
  photo(images,row?Math.min(blocks.length,Number(row.dataset.composerRow)+1):insertionIndex);
 }} onPaste={event=>{
  const images=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'));
  if(images.length){event.preventDefault();photo(images,undefined,event.target)}
 }}>
   <div className="garage-editor-document" ref={canvas}>
   <label className="garage-editor-title">Заголовок статьи<input className="garage-editor-prose garage-editor-prose--title" ref={titleInput} maxLength={titleLimit} value={title} disabled={busy} placeholder="Моя история" onChange={event=>change({...document,title:event.target.value})}
    onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();canvas.current?.querySelector<HTMLElement>('[data-composer-row="0"] :is(input,textarea)')?.focus()}}}/></label>
   <div className="garage-editor-blocks">{rows.map((block,index)=><div className={'garage-editor-row garage-editor-row--'+block.kind} key={block.kind==='image'?block.assetId:index}
    data-composer-row={index} onFocus={()=>setActive(index)}>
    {block.kind==='image'?<>
     {renderImage?renderImage(block):<JournalPhoto block={{...block,caption:''}} privatePreview/>}
     <label>Подпись к фото<input value={block.caption} maxLength={240} disabled={busy} onChange={event=>update(index,{...block,caption:event.target.value})}/></label>
     <details className="garage-editor-extra"><summary>Описание для доступности</summary>
      <label>Описание фото для доступности<input value={block.alt} maxLength={180} disabled={busy} onChange={event=>update(index,{...block,alt:event.target.value})}/></label>
     </details>
    </>:block.kind==='list'?<>
     {block.items.map((value,pos)=><div className="garage-editor-list-row" key={pos}><label className="garage-editor-bullet"><span aria-hidden>•</span><input aria-label={'Пункт '+(pos+1)+' блока '+(index+1)} value={value}
      placeholder="Пункт списка" maxLength={240} disabled={busy} onChange={event=>update(index,{...block,items:block.items.map((row,k)=>k===pos?event.target.value:row)})}/></label>
      <button type="button" className="secondary-button" disabled={busy||block.items.length<=1} aria-label={'Убрать пункт '+(pos+1)+' блока '+(index+1)}
       onClick={()=>update(index,{...block,items:block.items.filter((_,k)=>k!==pos)})}><Trash2 size={16} aria-hidden/></button></div>)}
     <button type="button" className="secondary-button" disabled={busy||block.items.length>=12}
      onClick={()=>update(index,{...block,items:[...block.items,'']})}>Добавить пункт</button>
    </>:block.kind==='link'?<>
     <label>Текст ссылки {index+1}<input value={block.text} maxLength={140} disabled={busy}
      onChange={event=>update(index,{...block,text:event.target.value})}/></label>
     <label>Адрес ссылки {index+1}<input type="url" aria-describedby={hintId+index} placeholder="https://…" value={block.href} maxLength={1000} disabled={busy}
      onChange={event=>update(index,{...block,href:event.target.value})}/></label>
     <small id={hintId+index}>Вставьте полную ссылку, начиная с https://.</small>
    </>:block.kind==='heading'?<input className="garage-editor-prose garage-editor-prose--heading" aria-label={'Подзаголовок '+(index+1)} value={block.text} maxLength={120} disabled={busy}
      placeholder="Подзаголовок" onKeyDown={event=>onTextKey(event,index,block)} onChange={event=>update(index,{...block,text:event.target.value})}/>:
     <textarea className="garage-editor-prose garage-editor-row-text" aria-label={names[block.kind]+' '+(index+1)} rows={1} maxLength={block.kind==='quote'?1000:PARAGRAPH_LIMIT} value={block.text} disabled={busy}
      placeholder={block.kind==='quote'?'Цитата':index===0?'Начните писать историю…':'Продолжите историю…'} onKeyDown={event=>onTextKey(event,index,block)}
      onPaste={event=>pasteText(event,index,block)}
      onChange={event=>{
       if((event.nativeEvent as InputEvent).inputType==='insertLineBreak'){
        const target=event.currentTarget,pos=target.selectionStart??0,value=target.value;
        if(!structuralLock&&blocks.length+(index===blocks.length?2:1)<=ARTICLE_BLOCK_LIMIT){
         apply(replaceArticleBlocks(blocks,index,1,[{...block,text:value.slice(0,Math.max(0,pos-1))},paragraph(value.slice(pos))]),index+1,0);
        }else setTip(incomplete?'Завершите загрузку фото, чтобы добавить абзац.':'В статье помещается до 40 блоков.');
       }else update(index,{...block,text:event.target.value});
      }}/>}
    {current===index&&<>
     {toolbar}
     {index<blocks.length&&(block.kind!=='paragraph'||blocks.length>1)&&<details className="garage-editor-extra">
      <summary>Действия с фрагментом</summary>
      <div className="garage-editor-tools">
       <button type="button" disabled={structuralLock||index===0} aria-label={'Переместить блок '+(index+1)+' выше'} onClick={()=>move(index,-1)}><ArrowUp size={17}/></button>
       <button type="button" disabled={structuralLock||index===blocks.length-1} aria-label={'Переместить блок '+(index+1)+' ниже'} onClick={()=>move(index,1)}><ArrowDown size={17}/></button>
       <button type="button" disabled={structuralLock} aria-label={'Удалить блок '+(index+1)} onClick={()=>apply(replaceArticleBlocks(blocks,index,1,[]),Math.max(0,index-1))}><Trash2 size={17}/></button>
      </div>
     </details>}
    </>}
   </div>)}</div>
   </div>
   <small>Enter — новый абзац. Фото можно перетащить в нужное место или вставить из буфера. До 8 фото по 10 МБ.</small>
   {tip&&<p role="status">{tip}</p>}
 </div>;
}
