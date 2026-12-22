import {useEffect,useRef,useState,type FormEvent} from 'react';
import {parseMarketScan,type MarketSkuLookup} from './market-product-scan';
import {readMarketCamera} from './market-product-camera';

type Props={onLookup:(input:MarketSkuLookup)=>Promise<void>|void};
type Phase='idle'|'starting'|'camera'|'lookup';

export default function MarketProductScanner({onLookup}:Props){
 const [phase,setPhase]=useState<Phase>('idle'),[value,setValue]=useState(''),[error,setError]=useState('');
 const [ambiguous,setAmbiguous]=useState<string|null>(null);
 const video=useRef<HTMLVideoElement>(null),input=useRef<HTMLInputElement>(null);
 const capture=useRef<AbortController|null>(null),media=useRef<MediaStream|null>(null),request=useRef(0),working=useRef(false);
 const onLookupRef=useRef(onLookup);onLookupRef.current=onLookup;

 function stopCapture(){
  capture.current?.abort();capture.current=null;
  media.current?.getTracks().forEach(track=>track.stop());media.current=null;
  if(video.current)video.current.srcObject=null;
 }
 function closeCamera(){stopCapture();setPhase('idle');setError('')}
 useEffect(()=>{
  const hide=()=>{if(capture.current&&(document.hidden)){stopCapture();setPhase('idle')}};
  const pageHide=()=>{if(capture.current){stopCapture();setPhase('idle')}};
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',pageHide);
  return ()=>{stopCapture();request.current++;working.current=false;document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',pageHide)};
 },[]);
 async function submit(key:MarketSkuLookup){
  if(working.current)return;
  working.current=true;const id=++request.current;
  stopCapture();setPhase('lookup');setError('');setAmbiguous(null);
  try{await onLookupRef.current(key);if(request.current===id)setValue('')}
  catch(e){
   if(request.current===id){
    if(key.kind==='manual'&&/^\d{6,40}$/.test(key.value)&&typeof e==='object'&&e!==null&&'status' in e&&e.status===409){
     setAmbiguous(key.value);setError('Этот номер совпал со штрихкодом одного товара и артикулом другого. Как искать?');
    }else setError(e instanceof Error?e.message:'Не удалось найти товар. Попробуйте ещё раз.');
   }
  }
  finally{if(request.current===id){working.current=false;setPhase('idle')}}
 }
 function manual(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const key=parseMarketScan(value,'manual');
  if(!key){setError('Введите артикул или штрихкод товара. Код заказа здесь не подходит.');return}
  void submit(key);
 }
 async function start(){
  if(capture.current||working.current)return;
  setAmbiguous(null);setError('');
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
   setError('Камера недоступна. Введите код с этикетки или используйте ручной сканер.');input.current?.focus();return;
  }
  const controller=new AbortController();capture.current=controller;setPhase('starting');
  const fail=(message:string)=>{if(controller.signal.aborted)return;stopCapture();setPhase('idle');setError(message);input.current?.focus()};
  try{
   const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
   if(controller.signal.aborted){stream.getTracks().forEach(t=>t.stop());return}
   media.current=stream;
   const player=video.current;if(!player)throw new Error('camera element is unavailable');
   stream.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>fail('Камера отключилась. Введите код или откройте камеру снова.'),{once:true,signal:controller.signal}));
   player.srcObject=stream;await player.play();
   if(controller.signal.aborted)return;
   setPhase('camera');
   await readMarketCamera(player,controller.signal,key=>void submit(key),
    ()=>setError('Это не этикетка товара. Наведите камеру на код рядом с артикулом.'),
    ()=>fail('Не удалось распознать изображение. Введите код с этикетки.'));
  }catch(e){const name=(e as DOMException)?.name;
   fail(name==='NotAllowedError'?'Нет доступа к камере. Разрешите камеру для сайта или введите код с этикетки.':
    'Не удалось включить камеру. Введите код с этикетки или подключите ручной сканер.')}
 }
 const active=phase==='camera'||phase==='starting';
 return <section className="usd-market-scanner" aria-label="Сканер товаров">
  <button type="button" className="secondary-button" disabled={phase==='lookup'} onClick={()=>active?closeCamera():void start()}>{active?'Закрыть камеру':'Сканировать товар'}</button>
  <div hidden={!active}>
   <video ref={video} muted playsInline autoPlay aria-label="Камера этикеток" style={{width:'100%',maxWidth:460,maxHeight:'40vh',objectFit:'contain',background:'#111'}}/>
   <p role="status">{phase==='starting'?'Открываем камеру…':'Наведите камеру на этикетку товара.'}</p>
  </div>
  <form className="usd-market-admin-form" onSubmit={manual} aria-label="Поиск по этикетке">
   <label>Артикул или штрихкод<input ref={input} value={value} onChange={event=>{setValue(event.target.value);if(ambiguous){setAmbiguous(null);setError('')}}} maxLength={128}
    enterKeyHint="search" autoCapitalize="characters" autoComplete="off" spellCheck={false} readOnly={phase==='lookup'}/></label>
   <button type="submit" className="secondary-button" disabled={!value.trim()||phase==='lookup'}>{phase==='lookup'?'Ищем…':'Найти товар'}</button>
  </form>
  {error&&<p role="alert">{error}</p>}
  {ambiguous&&<div role="group" aria-label="Что указано на этикетке" className="garage-journal-actions">
   <button type="button" className="secondary-button" onClick={()=>void submit({kind:'barcode',value:ambiguous})}>Как штрихкод</button>
   <button type="button" className="secondary-button" onClick={()=>void submit({kind:'sku',value:ambiguous})}>Как артикул</button>
  </div>}
 </section>;
}
