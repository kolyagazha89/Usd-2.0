import {Fragment,useEffect,useId,useLayoutEffect,useRef,useState,type ClipboardEvent,type ChangeEvent,type KeyboardEvent,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,Heading2,ImagePlus,Link2,List,Quote,Trash2} from 'lucide-react';
import type {ArticleBlock,ArticlePhoto} from './journal-api';
import {ARTICLE_BLOCK_LIMIT,LIST_ITEM_LIMIT,PARAGRAPH_LIMIT,editListOnKey,isText,paragraph,pasteParagraphs,replaceArticleBlocks,shiftPhotoGap} from './journal-editing';
import {followComposerEdits} from './composer-caret';
import {JournalPhoto} from './ArticleBody';
import JournalFragmentActions from './JournalFragmentActions';
import './garage-journal.css';

export type EditorDocument={title:string;blocks:ArticleBlock[]};
export type PendingPhotoGap={at:number;count:number;nextName?:string;retryLabel?:string;retry:()=>void;skip:()=>void;shift:(at:number)=>void};
export function ArticleComposer({document,change,addPhotos,busy,uploading=false,incomplete,pending,renderImage,autoFocus=true,titleLimit=120,wrapTitle=false,workspaceTools=false,allowUpload=true}:{
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[],position:number,preparedDocument?:EditorDocument)=>void;
 busy:boolean;uploading?:boolean;incomplete:boolean;pending?:PendingPhotoGap;renderImage?:(photo:ArticlePhoto)=>ReactNode;autoFocus?:boolean;titleLimit?:number;wrapTitle?:boolean;workspaceTools?:boolean;allowUpload?:boolean;
}){
 const [active,setActive]=useState<string|null>(null),[tip,setTip]=useState('');
 const [selectedFragment,setSelectedFragment]=useState<string|null>(null);
 const {title,blocks}=document;
 const hintId=useId(),titleInput=useRef<HTMLInputElement>(null),wrappedTitle=useRef<HTMLTextAreaElement>(null),canvas=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>canvas.current?followComposerEdits(canvas.current):undefined,[]);
 const requestedFocus=useRef<{index:number;caret?:number;item?:number}|null>(null);
 // Row ids are UI-only: a photo landing earlier in the document must not
 // remount the field that currently owns the keyboard/IME selection.
 const identities=useRef(new WeakMap<ArticleBlock,string>()),sequence=useRef(0),tail=useRef(paragraph());
 const rowId=(block:ArticleBlock)=>{
  const prior=identities.current.get(block);
  if(prior)return prior;
  const id='row-'+(++sequence.current);
  identities.current.set(block,id);return id;
 };
 const activeId=(block:ArticleBlock,index:number)=>workspaceTools?rowId(block):String(index);
 const structuralLock=busy;
 const capacity=ARTICLE_BLOCK_LIMIT-(pending?.count??0);
 const moveBlocked=(index:number,delta:number)=>busy||pending?.at===Math.max(index,index+delta);
 const failedPhoto=(index:number)=>!busy&&!uploading&&pending?.at===index&&<div className="garage-editor-pending garage-journal-warning" aria-label="Незагруженное фото" role="group" tabIndex={-1}>
  <p role="status">Не загружено фото: {pending.count}. {pending.nextName&&<bdi style={{overflowWrap:'anywhere'}}>{pending.nextName}</bdi>}</p>
  <div className="garage-journal-actions">
   <button type="button" className="secondary-button" onClick={pending.retry}>{pending.retryLabel??'Повторить загрузку'}</button>
   <button type="button" className="secondary-button" onClick={pending.skip}>Пропустить это фото</button>
  </div>
 </div>;

 const last=blocks.at(-1),hasTail=blocks.length<capacity&&last?.kind!=='paragraph';
 const rows=hasTail?[...blocks,tail.current]:blocks;
 const activeIndex=active===null?-1:rows.findIndex((row,index)=>activeId(row,index)===active);
 const current=activeIndex>=0?activeIndex:Math.min(Math.max(0,blocks.length-1),rows.length-1);
 const insertionIndex=Math.min(blocks.length,current+1);
 const replaceEmpty=rows[current]?.kind==='paragraph'&&isText(rows[current])&&rows[current].text.trim()==='';
 const insertLocked=structuralLock||(blocks.length>=capacity&&!replaceEmpty);
 // The journal can show the full headline on a narrow phone. It remains
 // one logical line: pasted line breaks are spaces and Enter moves to the body.
 useLayoutEffect(()=>{
  const field=wrappedTitle.current;
  if(!field)return;
  let width=0,frame:number|undefined;
  const fit=()=>{
   frame=undefined;
   const next=field.clientWidth;
   if(!next||next===width)return;
   width=next;
   field.style.height='auto';
   field.style.height=field.scrollHeight+'px';
  };
  fit();
  if(typeof ResizeObserver==='undefined')return;
  // Garage keeps inactive panels mounted. Ignore their zero width and avoid
  // changing layout inside ResizeObserver delivery when a panel reopens.
  const observer=new ResizeObserver(()=>{
   const next=field.clientWidth;
   if(next&&next!==width&&frame===undefined)frame=requestAnimationFrame(fit);
  });
  observer.observe(field);
  return()=>{observer.disconnect();if(frame!==undefined)cancelAnimationFrame(frame)};
 },[title,wrapTitle]);
 useEffect(()=>{
  const input=wrappedTitle.current??titleInput.current;
  if(!autoFocus||!input||!input.getClientRects().length)return;
  input.focus({preventScroll:true});
  const rect=input.getBoundingClientRect();
  if(rect.top<96||rect.bottom>window.innerHeight-96)input.scrollIntoView({block:'center',behavior:'instant'});
 },[]);
 useLayoutEffect(()=>{
  const target=requestedFocus.current;
  if(!target||busy)return;
  requestedFocus.current=null;
  const selector=target.item===undefined?':is(textarea,input:not([type=file]))':'[data-composer-list-item="'+target.item+'"]';
  const field=canvas.current?.querySelector<HTMLInputElement|HTMLTextAreaElement>('[data-composer-row="'+target.index+'"] '+selector);
  const managed=workspaceTools&&canvas.current?.hasAttribute('data-writing-keyboard');
  field?.focus(managed?{preventScroll:true}:undefined);
  if(field&&target.caret!==undefined&&field.type!=='url')field.setSelectionRange(target.caret,target.caret);
  if(managed&&field)field.dispatchEvent(new Event('usd:composer-edit',{bubbles:true}));
 });
 useEffect(()=>{
  if(!busy&&!uploading&&incomplete&&!canvas.current?.contains(window.document.activeElement))canvas.current?.querySelector<HTMLElement>('.garage-editor-pending')?.focus();
 },[busy,uploading,incomplete]);
 const apply=(next:ArticleBlock[],index?:number,caret?:number,item?:number)=>{
  if(index!==undefined){requestedFocus.current={index,caret,item};setActive(activeId(next[index]??tail.current,index))}
  setTip('');change({title,blocks:next});
 };
 const splice=(index:number,remove:number,replacement:ArticleBlock[],focus?:number,caret?:number,item?:number)=>{
  const removed=Math.max(0,Math.min(remove,blocks.length-index));
  const previous=rows[index];
  if(previous&&(removed>0||previous===tail.current)&&replacement[0]?.kind===previous.kind)identities.current.set(replacement[0],rowId(previous));
  if(previous===tail.current&&replacement.length)tail.current=paragraph();
  if(pending)pending.shift(shiftPhotoGap(pending.at,index,removed,replacement.length));
  apply(replaceArticleBlocks(blocks,index,removed,replacement),focus,caret,item);
 };
 const update=(index:number,block:ArticleBlock)=>splice(index,1,[block]);
 const move=(index:number,delta:number)=>{
  if(moveBlocked(index,delta))return;
  const next=blocks.slice();[next[index],next[index+delta]]=[next[index+delta],next[index]];
  apply(next,index+delta);
 };
 const proseAt=(index:number)=>canvas.current?.querySelector<HTMLTextAreaElement>('[data-composer-row="'+index+'"] .garage-editor-row-text');
 const openInsert=(event:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
  if(!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.code!=='KeyI')return false;
  const controls=workspaceTools?canvas.current:event.currentTarget.closest('[data-composer-row]');
  const control=controls?.querySelector<HTMLElement>('.garage-editor-composer-tools :is(button,input):not([disabled])');
  if(!control)return false;
  event.preventDefault();control.focus();return true;
 };
 const add=(kind:'heading'|'quote'|'list'|'link')=>{
  if(insertLocked)return;
  const block:ArticleBlock=kind==='list'?{kind,items:['']}:kind==='link'?{kind,text:'',href:''}:{kind,text:''};
  const index=replaceEmpty?Math.min(current,blocks.length):insertionIndex;
  const currentBlock=blocks[current],caret=proseAt(current)?.selectionStart;
  if(!replaceEmpty&&currentBlock?.kind==='paragraph'&&caret!==undefined){
   if(caret===0){splice(current,0,[block],current);return}
   if(caret<currentBlock.text.length){
    if(blocks.length+2>capacity){setTip('Чтобы вставить блок внутри абзаца, освободите два места в статье.');return}
    splice(current,1,[paragraph(currentBlock.text.slice(0,caret)),block,paragraph(currentBlock.text.slice(caret))],current+1);
    return;
   }
  }
  splice(index,replaceEmpty?1:0,[block],index);
 };
 const photo=(files:File[],afterBlock?:number,target?:EventTarget|null)=>{
  if(!allowUpload||!files.length||structuralLock||uploading||incomplete||blocks.length>=capacity)return;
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
    if(blocks.length+1>=capacity){setTip('Чтобы вставить фото внутри абзаца, освободите два места в статье.');return}
    position=index+1;
    const left=paragraph(block.text.slice(0,pos));
    identities.current.set(left,rowId(block));
    preparedDocument={title,blocks:replaceArticleBlocks(blocks,index,1,[left,paragraph(block.text.slice(pos))])};
   }
  }
  if(!workspaceTools)setActive(String(position));
  addPhotos(files,position,preparedDocument);
 };
 const enter=(index:number,block:ArticleBlock,target:HTMLInputElement|HTMLTextAreaElement)=>{
  if(!isText(block))return;
  if(structuralLock||blocks.length+(index===blocks.length?2:1)>capacity){
   setTip('В статье помещается до 40 блоков, включая выбранные фото.');return;
  }
  const start=target.selectionStart??block.text.length,end=target.selectionEnd??start;
  splice(index,1,[{...block,text:block.text.slice(0,start)},paragraph(block.text.slice(end))],index+1,0);
 };
 const onTextKey=(event:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>,index:number,block:ArticleBlock)=>{
  if(event.nativeEvent.isComposing||!isText(block)||openInsert(event))return;
  if(event.key==='Enter'&&(!event.shiftKey||block.kind==='heading')){event.preventDefault();enter(index,block,event.currentTarget);return}
  if(event.key!=='Backspace'||structuralLock||index===0||block.kind!=='paragraph'||event.currentTarget.selectionStart!==0||event.currentTarget.selectionEnd!==0)return;
  const previous=blocks[index-1];
  if(pending?.at!==index&&previous?.kind==='paragraph'&&isText(previous)&&previous.text.length+block.text.length<=PARAGRAPH_LIMIT){
   event.preventDefault();splice(index-1,2,[paragraph(previous.text+block.text)],index-1,previous.text.length);
  }else if(!block.text&&index<blocks.length){
   event.preventDefault();splice(index,1,[],index-1);
  }
 };
 const onListKey=(event:KeyboardEvent<HTMLInputElement>,index:number,items:string[],item:number)=>{
  if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||openInsert(event)||structuralLock||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  const field=event.currentTarget,start=field.selectionStart??0,end=field.selectionEnd??start;
  const edit=editListOnKey(items,item,start,end,event.key,capacity-blocks.length);
  if(edit){
   event.preventDefault();
   splice(index,1,edit.blocks,index+edit.rowOffset,edit.caret,edit.item);
  }else if(event.key==='Enter'){
   event.preventDefault();
   setTip(items[item]?.trim()?'В одном списке помещается до 12 пунктов.':'Чтобы продолжить статью после списка, освободите место для новых блоков.');
  }
 };
 const pasteText=(event:ClipboardEvent<HTMLTextAreaElement>,index:number,block:ArticleBlock)=>{
  if(!isText(block)||block.kind!=='paragraph'||event.clipboardData.files.length)return;
  const text=event.clipboardData.getData('text/plain');
  if(!/[\r\n]/.test(text))return;
  event.preventDefault();
  const field=event.currentTarget,end=field.selectionEnd??0;
  const parts=pasteParagraphs(block.text,field.selectionStart??0,end,text);
  if(structuralLock)return
  if(blocks.length+parts.length-(index<blocks.length?1:0)>capacity||parts.some(part=>isText(part)&&part.text.length>PARAGRAPH_LIMIT)){
   setTip('Вставьте текст частями: до 2 500 символов в абзаце и до 40 блоков в статье.');return;
  }
  const tail=parts.at(-1);
  splice(index,1,parts,index+parts.length-1,isText(tail)?tail.text.length-(block.text.length-end):0);
 };
 const names={paragraph:'Абзац',heading:'Подзаголовок',quote:'Цитата',list:'Список',link:'Ссылка',image:'Фотография'} as const;
 const selected=blocks[current]&&selectedFragment===rowId(blocks[current])?blocks[current]:undefined;
 const excerpt=selected?(selected.kind==='list'?selected.items.join(' · '):selected.kind==='image'?selected.caption||selected.alt:selected.text).trim():'';
 const fragmentDescription=selected?names[selected.kind]+(excerpt?': '+Array.from(excerpt).slice(0,56).join('')+(Array.from(excerpt).length>56?'…':''):''):'';
 const toolbar=<div className={workspaceTools?"garage-editor-composer-tools garage-editor-writer-tools":"garage-editor-composer-tools"} data-writing-toolbar={workspaceTools||undefined} role="group" aria-label="Вставка в статью" onPointerDown={event=>{
  const target=event.target,field=window.document.activeElement;
  // A tap on formatting should not first hand focus, and the keyboard, to an icon.
  if(workspaceTools&&target instanceof window.Element&&target.closest('button:not([disabled])')&&
   field?.matches('textarea,input:not([type=file])')&&canvas.current?.contains(field))event.preventDefault();
 }} onKeyDown={event=>{
  if(event.key!=='Escape')return;
  const row=workspaceTools?canvas.current?.querySelector('[data-composer-row="'+current+'"]'):event.currentTarget.parentElement;
  const field=row?.querySelector<HTMLElement>(':is(textarea,input:not([type=file])):not(.garage-editor-composer-tools *)');
  if(field){event.preventDefault();field.focus();}
 }}>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить подзаголовок" title="Подзаголовок" onClick={()=>add('heading')}><Heading2 size={18}/></button>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить цитату" title="Цитата" onClick={()=>add('quote')}><Quote size={18}/></button>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить список" title="Список" onClick={()=>add('list')}><List size={18}/></button>
  <button type="button" className="secondary-button" disabled={insertLocked} aria-label="Добавить ссылку" title="Ссылка" onClick={()=>add('link')}><Link2 size={18}/></button>
  <label className="secondary-button garage-editor-file"><ImagePlus size={18} aria-hidden="true"/><span className={workspaceTools?"journal-writer-icon-label":undefined}>Фото</span><input type="file" aria-label="Добавить фото" multiple accept="image/jpeg,image/png,image/webp" disabled={!allowUpload||structuralLock||uploading||incomplete||blocks.length>=capacity} onChange={event=>{photo(Array.from(event.target.files??[]));event.target.value=''}}/></label>
  {workspaceTools&&<JournalFragmentActions index={current} description={fragmentDescription} available={Boolean(selected)&&!structuralLock&&current>=0&&current<blocks.length&&(blocks[current]?.kind!=='paragraph'||blocks.length>1)}
   canMoveUp={current>0&&!moveBlocked(current,-1)} canMoveDown={current<blocks.length-1&&!moveBlocked(current,1)}
   move={delta=>move(current,delta)} remove={()=>splice(current,1,[],Math.max(0,current-1))}/>}
 </div>;
 const titleProps={
  className:'garage-editor-prose garage-editor-prose--title',maxLength:titleLimit,value:title,disabled:busy,placeholder:'Моя история',
  onFocus:()=>{if(workspaceTools)setSelectedFragment(null)},
  onChange:(event:ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>change({blocks,title:event.target.value.replace(/[\r\n]+/g,' ')}),
  onKeyDown:(event:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
   if(event.key!=='Enter'||event.nativeEvent.isComposing)return;
   event.preventDefault();
   canvas.current?.querySelector<HTMLElement>('[data-composer-row="0"] :is(textarea,input:not([type=file]))')?.focus();
  },
 };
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
   {workspaceTools&&toolbar}
   <label className="garage-editor-title"><span className={workspaceTools?"journal-writer-only-label":undefined}>Заголовок статьи</span>
    {wrapTitle?<textarea aria-label="Заголовок статьи" rows={1} ref={wrappedTitle} {...titleProps}/>:<input ref={titleInput} {...titleProps}/>}
   </label>
   <div className="garage-editor-blocks">{rows.map((block,index)=><Fragment key={workspaceTools?rowId(block):block.kind==='image'?block.assetId:index}>{failedPhoto(index)}<div className={'garage-editor-row garage-editor-row--'+block.kind}
    data-composer-row={index} onFocus={()=>{const id=activeId(block,index);setActive(id);if(workspaceTools)setSelectedFragment(id)}}>
    {!workspaceTools&&current===index&&toolbar}
    {block.kind==='image'?<>
     {renderImage?renderImage(block):<JournalPhoto block={{...block,caption:''}} privatePreview/>}
     <label>Подпись к фото<input value={block.caption} maxLength={240} disabled={busy} onChange={event=>update(index,{...block,caption:event.target.value})}/></label>
     <details className="garage-editor-extra"><summary>Описание для доступности</summary>
      <label>Описание фото для доступности<input value={block.alt} maxLength={180} disabled={busy} onChange={event=>update(index,{...block,alt:event.target.value})}/></label>
     </details>
    </>:block.kind==='list'?<>
     {block.items.map((value,pos)=><div className="garage-editor-list-row" key={pos}><label className="garage-editor-bullet"><span aria-hidden>•</span><input aria-label={'Пункт '+(pos+1)+' блока '+(index+1)} value={value}
      placeholder="Пункт списка" maxLength={240} enterKeyHint="next" data-composer-list-item={pos} disabled={busy} onKeyDown={event=>onListKey(event,index,block.items,pos)} onChange={event=>update(index,{...block,items:block.items.map((row,k)=>k===pos?event.target.value:row)})}/></label>
      <button type="button" className="secondary-button" disabled={busy||block.items.length<=1} aria-label={'Убрать пункт '+(pos+1)+' блока '+(index+1)}
       onClick={()=>update(index,{...block,items:block.items.filter((_,k)=>k!==pos)})}><Trash2 size={16} aria-hidden/></button></div>)}
     <button type="button" className="secondary-button" disabled={busy||block.items.length>=LIST_ITEM_LIMIT}
      onClick={()=>splice(index,1,[{...block,items:[...block.items,'']}],index,0,block.items.length)}>Добавить пункт</button>
    </>:block.kind==='link'?<>
     <label>Текст ссылки {index+1}<input value={block.text} maxLength={140} disabled={busy}
      onChange={event=>update(index,{...block,text:event.target.value})}/></label>
     <label>Адрес ссылки {index+1}<input type="url" aria-describedby={hintId+index} placeholder="https://…" value={block.href} maxLength={1000} disabled={busy}
      onChange={event=>update(index,{...block,href:event.target.value})}/></label>
     <small id={hintId+index}>Вставьте полную ссылку, начиная с https://.</small>
    </>:block.kind==='heading'?<input className="garage-editor-prose garage-editor-prose--heading" aria-label={'Подзаголовок '+(index+1)} value={block.text} maxLength={120} disabled={busy}
      placeholder="Подзаголовок" onKeyDown={event=>onTextKey(event,index,block)} onChange={event=>update(index,{...block,text:event.target.value})}/>:
     <textarea className="garage-editor-prose garage-editor-row-text" aria-keyshortcuts="Alt+I" aria-label={names[block.kind]+' '+(index+1)} rows={1} maxLength={block.kind==='quote'?1000:PARAGRAPH_LIMIT} value={block.text} disabled={busy}
      placeholder={block.kind==='quote'?'Цитата':index===0?'Начните писать историю…':'Продолжите историю…'} onKeyDown={event=>onTextKey(event,index,block)}
      onPaste={event=>pasteText(event,index,block)}
      onChange={event=>{
       if((event.nativeEvent as InputEvent).inputType==='insertLineBreak'){
        const target=event.currentTarget,pos=target.selectionStart??0,value=target.value;
        if(!structuralLock&&blocks.length+(index===blocks.length?2:1)<=capacity){
         splice(index,1,[{...block,text:value.slice(0,Math.max(0,pos-1))},paragraph(value.slice(pos))],index+1,0);
        }else setTip('В статье помещается до 40 блоков, включая выбранные фото.');
       }else update(index,{...block,text:event.target.value});
      }}/>}
    {!workspaceTools&&current===index&&<>
     {index<blocks.length&&(block.kind!=='paragraph'||blocks.length>1)&&<details className="garage-editor-extra">
      <summary>Действия с фрагментом</summary>
      <div className="garage-editor-tools">
       <button type="button" disabled={moveBlocked(index,-1)||index===0} aria-label={'Переместить блок '+(index+1)+' выше'} onClick={()=>move(index,-1)}><ArrowUp size={17}/></button>
       <button type="button" disabled={moveBlocked(index,1)||index===blocks.length-1} aria-label={'Переместить блок '+(index+1)+' ниже'} onClick={()=>move(index,1)}><ArrowDown size={17}/></button>
       <button type="button" disabled={structuralLock} aria-label={'Удалить блок '+(index+1)} onClick={()=>splice(index,1,[],Math.max(0,index-1))}><Trash2 size={17}/></button>
      </div>
     </details>}
    </>}
   </div></Fragment>)}{failedPhoto(rows.length)}</div>
   </div>
   {!workspaceTools&&<small>Enter — новый абзац. Alt+I — инструменты вставки, Esc — обратно к тексту. Фото можно перетащить или вставить из буфера. До 8 фото по 10 МБ.</small>}
   {tip&&<p role="status">{tip}</p>}
 </div>;
}
