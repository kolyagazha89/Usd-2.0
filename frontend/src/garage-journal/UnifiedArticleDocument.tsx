import {useEffect,useId,useRef,useState,type FormEvent,type PointerEvent} from 'react';
import {Bold,ImagePlus,Italic,Link2,Redo2,Undo2} from 'lucide-react';
import {applyLink,commands,mountDocument,type DocumentEngineOptions} from './document-engine/view';
import {safeDocumentLink,type DocumentBlock} from './document-engine/model';
import {followUnifiedEditorEdits} from './unified-editor-viewport';
import './unified-article-document.css';

type Engine=ReturnType<typeof mountDocument>;
export type UnifiedArticleDocumentProps={
 blocks:readonly DocumentBlock[];
 readOnly?:boolean;
 suspended?:boolean;
 stickyHeader?:()=>HTMLElement|null;
 theme?:'light'|'dark';
 onChange:(blocks:DocumentBlock[])=>void;
 onFiles?:DocumentEngineOptions['onFiles'];
 renderPhoto?:DocumentEngineOptions['renderPhoto'];
 onMount?:(editor:Engine|null)=>void;
};

/** One EditorView per working document. A deliberate author/recovery change remounts this
 * component with a new key; echoes of editor state never replace the in-progress selection. */
export function UnifiedArticleDocument(props:UnifiedArticleDocumentProps){
 const options=useRef(props),engine=useRef<Engine|null>(null),mount=useRef<HTMLDivElement>(null),picker=useRef<HTMLInputElement>(null);
 const [panel,setPanel]=useState<'format'|'link'|null>(null),[href,setHref]=useState(''),[error,setError]=useState('');
 const linkId=useId();
 const linkTrigger=useRef<HTMLButtonElement>(null),linkField=useRef<HTMLInputElement>(null),formatTrigger=useRef<HTMLButtonElement>(null);
 options.current=props;
 useEffect(()=>{
  if(!mount.current)return;
  const editor=mountDocument(mount.current,{
   blocks:options.current.blocks,onChange:blocks=>options.current.onChange(blocks),
   onFiles:(files,anchor)=>options.current.onFiles?.(files,anchor),
   renderPhoto:photo=>options.current.renderPhoto?.(photo)??{element:window.document.createElement('span')},
  });
  const stopFollowing=followUnifiedEditorEdits(editor.view,{
   header:()=>options.current.stickyHeader?.()??mount.current?.closest('.journal-writer')?.querySelector<HTMLElement>('.journal-writer-header')??null,
   formattingBar:()=>mount.current?.closest('.usd-unified-article')?.querySelector<HTMLElement>('.usd-unified-toolbar')??null,
   isSuspended:()=>!!options.current.suspended,
  });
  editor.view.setProps({
   editable:()=>!options.current.readOnly,
   handleScrollToSelection:()=>{
    const viewport=window.visualViewport;
    return !!options.current.stickyHeader||(!!viewport&&window.innerHeight-viewport.height>=120);
   },
  });
  engine.current=editor;options.current.onMount?.(editor);
  return()=>{stopFollowing();options.current.onMount?.(null);engine.current=null;editor.destroy()};
 },[]);
 useEffect(()=>{engine.current?.view.setProps({editable:()=>!options.current.readOnly})},[props.readOnly]);
 useEffect(()=>{if(panel==='link')linkField.current?.focus({preventScroll:true})},[panel]);
 const keepFocus=(event:PointerEvent<HTMLButtonElement>)=>{
  if(engine.current?.view.hasFocus())event.preventDefault();
 };
 const run=(type:keyof typeof commands)=>{
  if(engine.current?.run(commands[type]))setError('');
  setPanel(null);
 };
 const openLink=()=>{
  const editor=engine.current;
  if(!editor)return;
  if(editor.view.state.selection.empty){setError('Выделите текст, который станет ссылкой.');return}
  editor.saveSelection();setHref('');setError('');setPanel('link');
 };
 const setLink=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  const url=safeDocumentLink(href.trim());
  if(!url){setError('Введите HTTPS-ссылку без логина и пароля.');return}
  const editor=engine.current;
  if(!editor?.restoreSelection()||!editor.run(applyLink(url))){
   setPanel(null);setError('Текст изменился. Выделите его ещё раз.');return;
  }
  setPanel(null);setError('');
 };
 const dismiss=()=>{
  if(panel==='link')linkTrigger.current?.focus({preventScroll:true});
  if(panel==='format')formatTrigger.current?.focus({preventScroll:true});
  setPanel(null);setError('');
 };
 return <section className="usd-unified-article" data-article-theme={props.theme} aria-label="Текст и оформление статьи" onKeyDown={event=>{
  if(event.key==='Escape'&&panel){event.preventDefault();dismiss()}
 }}>
  <div className="usd-unified-toolbar" role="group" aria-label="Оформление текста">
   <button ref={formatTrigger} type="button" disabled={props.readOnly} onPointerDown={keepFocus} aria-expanded={panel==='format'}
    aria-label="Другие инструменты форматирования" onClick={()=>{setError('');setPanel(panel==='format'?null:'format')}}>Aa</button>
   <button type="button" aria-label="Полужирный" title="Полужирный" disabled={props.readOnly} onPointerDown={keepFocus} onClick={()=>run('strong')}><Bold aria-hidden size={17}/></button>
   <button type="button" aria-label="Курсив" title="Курсив" disabled={props.readOnly} onPointerDown={keepFocus} onClick={()=>run('emphasis')}><Italic aria-hidden size={17}/></button>
   <button ref={linkTrigger} type="button" aria-label="Добавить ссылку" title="Добавить ссылку" disabled={props.readOnly} onPointerDown={keepFocus} onClick={openLink}><Link2 aria-hidden size={17}/></button>
   <button type="button" aria-label="Вставить фотографии" title="Вставить фотографии" disabled={props.readOnly||!props.onFiles} onPointerDown={keepFocus} onClick={()=>picker.current?.click()}><ImagePlus aria-hidden size={18}/></button>
   <button type="button" aria-label="Отменить действие" title="Отменить действие" disabled={props.readOnly} onPointerDown={keepFocus} onClick={()=>run('undo')}><Undo2 aria-hidden size={18}/></button>
   <button className="usd-unified-redo-wide" type="button" aria-label="Повторить действие" title="Повторить действие" disabled={props.readOnly} onPointerDown={keepFocus} onClick={()=>run('redo')}><Redo2 aria-hidden size={18}/></button>
   <input ref={picker} aria-label="Выбрать фотографии" type="file" accept="image/*" hidden multiple onChange={event=>{
    const files=[...(event.currentTarget.files??[])];event.currentTarget.value='';engine.current?.startPhotos(files);
   }}/>
   {panel==='format'&&<div className="usd-unified-popover" role="group" aria-label="Виды блоков">
    {([
     ['paragraph','Обычный текст'],['heading','Заголовок'],['subheading','Подзаголовок'],['quote','Цитата'],
     ['bullets','Маркированный список'],['numbering','Нумерованный список'],['divider','Разделитель'],['clearMarks','Очистить форматирование'],
    ] as const).map(([command,label])=><button type="button" key={command} onPointerDown={keepFocus} onClick={()=>run(command)}>{label}</button>)}
    <button className="usd-unified-redo-compact" type="button" onPointerDown={keepFocus} onClick={()=>run('redo')}>Повторить действие</button>
   </div>}
   {panel==='link'&&<form className="usd-unified-popover usd-unified-link-form" onSubmit={setLink}>
    <label htmlFor={linkId}>Адрес ссылки</label>
    <input id={linkId} aria-label="Адрес ссылки" ref={linkField} type="text" inputMode="url" aria-invalid={Boolean(error)}
     value={href} onChange={event=>{setHref(event.currentTarget.value);setError('')}} placeholder="https://"/>
    <div><button type="button" onClick={dismiss}>Отмена</button><button type="submit">Вставить</button></div>
    {error&&<p role="status">{error}</p>}
   </form>}
  </div>
  {error&&panel!=='link'&&<span className="usd-unified-editor-notice" role="status">{error}</span>}
  <div className="usd-unified-column" ref={mount}/>
 </section>;
}
