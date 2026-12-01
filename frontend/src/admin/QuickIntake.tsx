import {useEffect,useRef,useState} from 'react';
import {Mic,Square,AudioLines,Keyboard,Check,AlertTriangle,X} from 'lucide-react';
import {apiPost} from '../api';
import {parseQuickIntake,pcm16Base64,type IntakeCatalog,type IntakeFields} from './quick-intake-model';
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
 const [text,T]=useState(''),[permission,P]=useState(false),[phase,S]=useState<'idle'|'requesting'|'recording'|'processing'>('idle'),[error,E]=useState(''),[notice,N]=useState('');
 const capture=useRef<Capture|null>(null),generation=useRef(0),phaseRef=useRef<typeof phase>('idle'),mounted=useRef(true);
 const setPhase=(next:typeof phase)=>{phaseRef.current=next;S(next)};
 const cancel=()=>{generation.current++;release(capture.current);capture.current=null;setPhase('idle')};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;release(capture.current);capture.current=null}},[]);
 useEffect(()=>{if(disabled&&phaseRef.current!=='idle')cancel()},[disabled]);
 const supported=typeof window!=='undefined'&&window.isSecureContext===true&&typeof window.AudioContext==='function'&&typeof window.AudioWorkletNode==='function'&&typeof window.navigator.mediaDevices?.getUserMedia==='function';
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
   T(result.text.slice(0,500));N('Проверьте распознанную фразу и нажмите «Заполнить поля».');
  }catch(e){if(mounted.current&&generation.current===id)E(e instanceof Error&&e.name!=='AbortError'?e.message:'Распознавание недоступно. Введите данные текстом.')}
  finally{c.chunks.length=0;if(mounted.current&&generation.current===id){P(false);setPhase('idle')}}
 };
 const start=async()=>{
  if(disabled||!permission||!supported||phaseRef.current!=='idle')return;
  const id=++generation.current;E('');N('');setPhase('requesting');
  let stream:MediaStream|undefined,context:AudioContext|undefined;
  const current=()=>mounted.current&&generation.current===id;
  try{
   // Only the user's explicit click opens the microphone. Never call browser
   // SpeechRecognition (which may send names and plates to a cloud provider).
   context=new AudioContext();
   const resume=context.resume();void resume.catch(()=>undefined);
   stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!current()){stream.getTracks().forEach(t=>t.stop());void context.close().catch(()=>undefined);return}
   const c:Capture={stream,context,chunks:[],samples:0};capture.current=c;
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
   setPhase('recording');c.timer=window.setTimeout(()=>void stop(),15000);
  }catch{
   if(capture.current?.context===context){release(capture.current);capture.current=null}
   else{stream?.getTracks().forEach(t=>t.stop());if(context&&context.state!=='closed')void context.close().catch(()=>undefined)}
   if(current()){P(false);setPhase('idle');E('Микрофон недоступен. Проверьте разрешение браузера и HTTPS или используйте текст.')}
  }
 };
 const preview=text.trim()?parseQuickIntake(text,catalog):null;
 const ready=Boolean(preview&&Object.values(preview.fields).some(Boolean));
 const apply=()=>{if(!preview||!ready||disabled||phase!=='idle')return;onApply(preview.fields);N('Поля заполнены. Проверьте данные и совпадения перед сохранением.');T('');P(false)};
 return <section className="quick-intake" aria-label="Экспресс-регистрация">
  <header><span className="quick-intake-icon"><AudioLines size={23}/></span><div><h3>Экспресс-регистрация</h3><p>Продиктуйте или введите одной строкой. USD распределит данные по полям.</p></div></header>
  <div className="quick-intake-controls">
   {supported&&<label className="quick-intake-permission"><input type="checkbox" checked={permission} disabled={disabled||phase!=='idle'} onChange={e=>P(e.target.checked)}/><span>Участник разрешил голосовой ввод. Запись обрабатывается на сервере USD и не сохраняется.</span></label>}
   <div className="quick-intake-actions">
    {supported&&phase==='idle'&&<button type="button" className="primary-button quick-intake-record" disabled={disabled||!permission} onClick={()=>void start()}><Mic size={19}/> Начать запись</button>}
    {phase==='recording'&&<button type="button" className="primary-button quick-intake-record is-recording" onClick={()=>void stop()}><Square size={17}/> Завершить запись</button>}
    {phase!=='idle'&&<button type="button" className="secondary-button" onClick={()=>{cancel();P(false);N('Запись отменена.')}}><X size={16}/> Отмена</button>}
    {phase==='requesting'&&<span role="status">Ожидаем разрешение микрофона…</span>}
    {phase==='recording'&&<span className="quick-intake-listening" role="status"><i/> Запись · до 15 секунд</span>}
    {phase==='processing'&&<span role="status">Распознаём речь на сервере USD…</span>}
   </div>
   {!supported&&<small>Микрофон недоступен в этом браузере или соединении. Быстрый текстовый ввод работает независимо.</small>}
  </div>
  <label className="quick-intake-text"><span><Keyboard size={16}/> ФИО, автомобиль, госномер</span><textarea rows={2} maxLength={500} autoComplete="off" spellCheck={false} value={text} disabled={disabled||phase!=='idle'} onChange={e=>{T(e.target.value);N('');E('')}} placeholder="Иванов Иван Сергеевич, Лада Приора, А123ВЕ93"/></label>
  {preview&&<div className="quick-intake-preview"><dl>{[['ФИО',[preview.fields.lastName,preview.fields.firstName,preview.fields.middleName].filter(Boolean).join(' ')],['Автомобиль',[preview.fields.brand,preview.fields.model].filter(Boolean).join(' ')],['Госномер',preview.fields.plate]].map(([label,value])=><div key={label} data-unresolved={!value}><dt>{label}</dt><dd>{value||'Уточнить вручную'}</dd></div>)}</dl>{preview.warnings.map(w=><p key={w}><AlertTriangle size={14}/>{w}</p>)}</div>}
  {error&&<p className="quick-intake-error" role="alert">{error}</p>}
  {notice&&<p role="status" className="quick-intake-notice">{notice}</p>}
  <button type="button" className="secondary-button quick-intake-apply" disabled={!ready||disabled||phase!=='idle'} onClick={apply}><Check size={18}/> Заполнить поля</button>
 </section>;
}
