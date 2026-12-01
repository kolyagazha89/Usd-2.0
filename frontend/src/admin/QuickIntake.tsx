import {useEffect,useRef,useState} from 'react';
import {Mic,Square,AudioLines,Keyboard,Check,AlertTriangle,X} from 'lucide-react';
import {apiPost} from '../api';
import {parseQuickIntake,parseRussianPlate,pcm16Base64,type IntakeCatalog,type IntakeFields} from './quick-intake-model';
import './quick-intake.css';

type Capture={stream:MediaStream;context:AudioContext;source?:MediaStreamAudioSourceNode;node?:AudioWorkletNode;mute?:GainNode;chunks:Float32Array[];samples:number;timer?:number};
function release(c:Capture|null){
 if(!c)return;
 if(c.timer!==undefined)window.clearTimeout(c.timer);
 if(c.node){c.node.port.onmessage=null;c.node.port.close();c.node.disconnect()}
 c.source?.disconnect();c.mute?.disconnect();c.stream.getTracks().forEach(t=>t.stop());
 void c.context.close().catch(()=>undefined);
}
export default function QuickIntake({catalog,disabled=false,onApply}:{catalog:IntakeCatalog;disabled?:boolean;onApply:(fields:IntakeFields)=>void}){
 const [text,T]=useState(''),[plateEdit,setPlateEdit]=useState<string|null>(null),[permission,P]=useState(false),[voiceState,V]=useState<'idle'|'starting'|'ready'|'unavailable'>('idle'),[prepareAttempt,A]=useState(0),[phase,S]=useState<'idle'|'requesting'|'recording'|'processing'>('idle'),[error,E]=useState(''),[notice,N]=useState('');
 const pendingContext=useRef<AudioContext|null>(null),capture=useRef<Capture|null>(null),generation=useRef(0),phaseRef=useRef<typeof phase>('idle'),mounted=useRef(true);
 const setPhase=(next:typeof phase)=>{phaseRef.current=next;S(next)};
 const clearCapture=()=>{
  const pending=pendingContext.current;pendingContext.current=null;
  const c=capture.current;capture.current=null;
  if(c){release(c);c.chunks.length=0}
  if(pending&&pending!==c?.context&&pending.state!=='closed')void pending.close().catch(()=>undefined);
 };
 const cancel=()=>{generation.current++;clearCapture();P(false);V('idle');setPhase('idle')};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;clearCapture()}},[]);
 useEffect(()=>{if(disabled&&phaseRef.current!=='idle')cancel()},[disabled]);
 const supported=typeof window!=='undefined'&&window.isSecureContext===true&&typeof window.AudioContext==='function'&&typeof window.AudioWorkletNode==='function'&&typeof window.navigator.mediaDevices?.getUserMedia==='function';
 // Warm up on explicit permission, without transmitting audio. Keep text usable.
 useEffect(()=>{
  if(!permission||!supported||disabled||phase!=='idle')return;
  let active=true,timer:number|undefined;const started=Date.now();
  V('starting');
  const prepare=async()=>{
   try{
    const response=await apiPost<{state:'ready'|'starting'}>('/registrations/on-site/voice/prepare',{});
    if(!active)return;
    if(response?.state==='ready'){V('ready');timer=window.setTimeout(()=>void prepare(),15000);return}
    if(response?.state!=='starting'||Date.now()-started>=50000)throw new Error('Голосовой сервис не готов');
    timer=window.setTimeout(()=>void prepare(),5000);
   }catch{if(active)V('unavailable')}
  };
  void prepare();
  return()=>{active=false;window.clearTimeout(timer)};
 },[permission,supported,disabled,phase,prepareAttempt]);
 const stop=async()=>{
  if(phaseRef.current!=='recording')return;
  const c=capture.current;if(!c)return;
  const id=generation.current;capture.current=null;release(c);setPhase('processing');E('');N('');
  try{
   const pcm=pcm16Base64(c.chunks,c.context.sampleRate);c.chunks.length=0;
   if(pcm.length<4268)throw new Error('Запись слишком короткая. Повторите или введите текст.');
   const result=await apiPost<{text:string}>('/registrations/on-site/voice',{pcm,consent:true});
   if(!mounted.current||generation.current!==id)return;
   if(typeof result?.text!=='string'||!result.text.trim())throw new Error('Речь не распознана. Попробуйте ближе к микрофону или введите данные текстом.');
   setPlateEdit(null);T(result.text.slice(0,500));N('Проверьте распознанную фразу. Можно заполнить только распознанные поля, а остальные уточнить вручную.');
  }catch(e){if(mounted.current&&generation.current===id)E(e instanceof Error&&e.name!=='AbortError'?e.message:'Распознавание недоступно. Введите данные текстом.')}
  finally{c.chunks.length=0;if(mounted.current&&generation.current===id){P(false);V('idle');setPhase('idle')}}
 };
 const start=async()=>{
  if(disabled||!permission||!supported||voiceState!=='ready'||phaseRef.current!=='idle')return;
  const id=++generation.current;E('');N('');setPhase('requesting');
  let stream:MediaStream|undefined,context:AudioContext|undefined;
  const current=()=>mounted.current&&generation.current===id;
  try{
   // Only the user's explicit click opens the microphone. Never call browser
   // SpeechRecognition (which may send names and plates to a cloud provider).
   context=new AudioContext();pendingContext.current=context;
   const resume=context.resume();void resume.catch(()=>undefined);
   stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!current()){stream.getTracks().forEach(t=>t.stop());if(context.state!=='closed')void context.close().catch(()=>undefined);return}
   const c:Capture={stream,context,chunks:[],samples:0};capture.current=c;pendingContext.current=null;
   await resume;
   await context.audioWorklet.addModule(new URL('./voice-capture.worklet.js?no-inline',import.meta.url));
   if(!current())return;
   c.source=context.createMediaStreamSource(stream);c.node=new AudioWorkletNode(context,'usd-voice-capture',{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit'});
   c.mute=context.createGain();c.mute.gain.value=0;
   c.node.port.onmessage=(event:MessageEvent<Float32Array>)=>{
    if(!current()||phaseRef.current!=='recording'||!(event.data instanceof Float32Array))return;
    const remaining=Math.max(0,Math.floor(c.context.sampleRate*15)-c.samples);
    const chunk=event.data.subarray(0,remaining);if(chunk.length){c.chunks.push(chunk);c.samples+=chunk.length}
    if(c.samples>=c.context.sampleRate*15)void stop();
   };
   c.source.connect(c.node);c.node.connect(c.mute);c.mute.connect(context.destination);
   for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>{if(current()&&phaseRef.current==='recording'){cancel();E('Микрофон отключён. Повторите запись или используйте текст.')}},{once:true});
   setPhase('recording');c.timer=window.setTimeout(()=>void stop(),15000);
  }catch{
   if(pendingContext.current===context)pendingContext.current=null;
   if(capture.current?.context===context){release(capture.current);capture.current=null}
   else{stream?.getTracks().forEach(t=>t.stop());if(context&&context.state!=='closed')void context.close().catch(()=>undefined)}
   if(current()){P(false);V('idle');setPhase('idle');E('Микрофон недоступен. Проверьте разрешение браузера и HTTPS или используйте текст.')}
  }
 };
 const preview=text.trim()?parseQuickIntake(text,catalog):null;
 const plateValue=plateEdit??preview?.plateDraft??'';
 const plate=plateEdit===null?preview?.fields.plate??'':parseRussianPlate(plateEdit);
 const fields=preview?{...preview.fields,plate}:null;
 const name=[fields?.lastName,fields?.firstName,fields?.middleName].filter(Boolean).join(' ');
 const car=[fields?.brand,fields?.model].filter(Boolean).join(' ');
 const complete=Number(Boolean(fields?.lastName&&fields?.firstName))+Number(Boolean(fields?.brand&&fields?.model))+Number(Boolean(plate));
 const ready=Boolean(fields&&Object.values(fields).some(Boolean));
 const apply=()=>{if(!fields||!ready||disabled||phase!=='idle')return;onApply(fields);N(complete<3?'Распознанные поля заполнены. Уточните оставшиеся данные вручную.':'Поля заполнены. Проверьте данные перед сохранением.');T('');setPlateEdit(null);P(false)};
 return <section className="quick-intake" aria-label="Экспресс-регистрация">
  <header><span className="quick-intake-icon"><AudioLines size={23}/></span><div><h3>Экспресс-регистрация</h3><p>Продиктуйте или введите одной строкой. USD распределит данные по полям.</p></div></header>
  <div className="quick-intake-controls">
   {supported&&<label className="quick-intake-permission"><input type="checkbox" checked={permission} disabled={disabled||phase!=='idle'} onChange={e=>{V(e.target.checked?'starting':'idle');P(e.target.checked)}}/><span>Участник разрешил голосовой ввод. Запись обрабатывается на сервере USD и не сохраняется.</span></label>}
   <div className="quick-intake-actions">
    {supported&&phase==='idle'&&<button type="button" className="primary-button quick-intake-record" disabled={disabled||!permission||voiceState!=='ready'} onClick={()=>void start()}><Mic size={19}/> Начать запись</button>}
    {phase==='recording'&&<button type="button" className="primary-button quick-intake-record is-recording" onClick={()=>void stop()}><Square size={17}/> Завершить запись</button>}
    {phase!=='idle'&&<button type="button" className="secondary-button" onClick={()=>{cancel();P(false);N('Запись отменена.')}}><X size={16}/> Отмена</button>}
    {permission&&phase==='idle'&&voiceState==='starting'&&<span role="status">Подготавливаем голосовой сервис… Текстовый ввод доступен.</span>}
    {permission&&phase==='idle'&&voiceState==='unavailable'&&<><span role="status">Голос временно недоступен. Можно продолжить текстом.</span><button type="button" className="secondary-button" disabled={disabled} onClick={()=>A(n=>n+1)}>Повторить подключение</button></>}
    {phase==='requesting'&&<span role="status">Ожидаем разрешение микрофона…</span>}
    {phase==='recording'&&<span className="quick-intake-listening" role="status"><i/> Запись · до 15 секунд</span>}
    {phase==='processing'&&<span role="status">Распознаём речь на сервере USD…</span>}
   </div>
   {!supported&&<small>Микрофон недоступен в этом браузере или соединении. Быстрый текстовый ввод работает независимо.</small>}
  </div>
  <label className="quick-intake-text"><span><Keyboard size={16}/> ФИО, автомобиль, госномер</span><textarea rows={2} maxLength={500} autoComplete="off" spellCheck={false} value={text} disabled={disabled||phase!=='idle'} onChange={e=>{T(e.target.value);setPlateEdit(null);N('');E('')}} placeholder="Иванов Иван Сергеевич, Лада Приора, А123ВЕ93"/></label>
  {preview&&<section className="quick-intake-preview" aria-label="Распознанные данные">
   <div className="quick-intake-review-heading"><strong>Проверка данных</strong><span>{complete} из 3</span></div>
   <div className="quick-intake-progress" aria-hidden="true">{[0,1,2].map(n=><i key={n} data-filled={n<complete}/>)}</div>
   <dl>
    <div data-unresolved={!fields?.lastName||!fields?.firstName}><dt>ФИО</dt><dd>{name||'Уточнить вручную'}</dd><span className="quick-intake-field-icon" aria-hidden="true">{fields?.lastName&&fields?.firstName?<Check size={18}/>:<AlertTriangle size={18}/>}</span></div>
    <div data-unresolved={!fields?.brand||!fields?.model}><dt>Автомобиль</dt><dd>{car||'Уточнить вручную'}</dd><span className="quick-intake-field-icon" aria-hidden="true">{fields?.brand&&fields?.model?<Check size={18}/>:<AlertTriangle size={18}/>}</span></div>
   </dl>
   <div className="quick-intake-plate" data-unresolved={!plate}>
    <label htmlFor="quick-intake-plate-edit">Госномер <span>{plate?'Распознан':'Проверьте символы'}</span></label>
    <div className="quick-intake-plate-box"><input id="quick-intake-plate-edit" aria-label="Уточнить распознанный госномер" aria-invalid={!plate&&Boolean(plateValue)} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={16} disabled={disabled||phase!=='idle'} value={plateValue} placeholder="А000АА00" onChange={e=>{setPlateEdit(e.target.value.toUpperCase());N('')}}/><span aria-hidden="true">{plate?<Check size={20}/>:<AlertTriangle size={20}/>}</span></div>
    {!plate&&<small>{plateValue.includes('?')?'Замените знаки «?» нужными буквами. Цифры уже сохранены.':'Введите номер русскими или латинскими буквами.'}</small>}
   </div>
   {complete<3&&<p className="quick-intake-review-help">Можно продолжить с распознанными данными. Недостающие поля заполните вручную.</p>}
  </section>}
  {error&&<p className="quick-intake-error" role="alert">{error}</p>}
  {notice&&<p role="status" className="quick-intake-notice">{notice}</p>}
  <button type="button" className="primary-button quick-intake-apply" disabled={!ready||disabled||phase!=='idle'} onClick={apply}><Check size={18}/> Заполнить поля</button>
 </section>;
}
