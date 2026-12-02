import {useEffect,useRef,useState} from 'react';
import {Mic,Square,AudioLines,Keyboard,Check,AlertTriangle,X} from 'lucide-react';
import {apiPost} from '../api';
import {parseQuickIntake,parseRussianPlate,suggestRussianPlate,parseIntakeCorrection,pcm16Base64,type IntakeCatalog,type IntakeFields} from './quick-intake-model';
import './quick-intake.css';

type VoiceMode='full'|'plate'|'name'|'car';
type Capture={mode:VoiceMode;stream:MediaStream;context:AudioContext;source?:MediaStreamAudioSourceNode;node?:AudioWorkletNode;mute?:GainNode;chunks:Float32Array[];samples:number;timer?:number};
function release(c:Capture|null){
 if(!c)return;
 if(c.timer!==undefined)window.clearTimeout(c.timer);
 if(c.node){c.node.port.onmessage=null;c.node.port.close();c.node.disconnect()}
 c.source?.disconnect();c.mute?.disconnect();c.stream.getTracks().forEach(t=>t.stop());
 void c.context.close().catch(()=>undefined);
}
export default function QuickIntake({catalog,disabled=false,onApply,onCorrect,draft}:{catalog:IntakeCatalog;disabled?:boolean;onApply:(fields:IntakeFields)=>void;onCorrect:(patch:Partial<IntakeFields>)=>void;draft?:IntakeFields}){
 const [text,T]=useState(''),[autoApplied,setAutoApplied]=useState(false),[plateEdit,setPlateEdit]=useState<string|null>(null),[phase,S]=useState<'idle'|'requesting'|'recording'|'processing'>('idle'),[error,E]=useState(''),[notice,N]=useState('');
 const pendingContext=useRef<AudioContext|null>(null),capture=useRef<Capture|null>(null),generation=useRef(0),phaseRef=useRef<typeof phase>('idle'),mounted=useRef(true);
 const latest=useRef({onApply,onCorrect,draft});latest.current={onApply,onCorrect,draft};
 const setPhase=(next:typeof phase)=>{phaseRef.current=next;S(next)};
 const clearCapture=()=>{
  const pending=pendingContext.current;pendingContext.current=null;
  const c=capture.current;capture.current=null;
  if(c){release(c);c.chunks.length=0}
  if(pending&&pending!==c?.context&&pending.state!=='closed')void pending.close().catch(()=>undefined);
 };
 const cancel=()=>{generation.current++;clearCapture();setPhase('idle')};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;clearCapture()}},[]);
 useEffect(()=>{if(disabled&&phaseRef.current!=='idle')cancel()},[disabled]);
 const supported=typeof window!=='undefined'&&window.isSecureContext===true&&typeof window.AudioContext==='function'&&typeof window.AudioWorkletNode==='function'&&typeof window.navigator.mediaDevices?.getUserMedia==='function';
 const stop=async()=>{
  if(phaseRef.current!=='recording')return;
  const c=capture.current;if(!c)return;
  const id=generation.current;capture.current=null;release(c);setPhase('processing');E('');N('');
  try{
   const pcm=pcm16Base64(c.chunks,c.context.sampleRate);c.chunks.length=0;
   if(pcm.length<4268)throw new Error('Запись слишком короткая. Повторите или введите текст.');
   const result=await apiPost<{text:string}>('/registrations/on-site/voice',{pcm,consent:true,mode:c.mode==='plate'?'plate':'full'});
   if(!mounted.current||generation.current!==id)return;
   if(typeof result?.text!=='string'||!result.text.trim())throw new Error('Речь не распознана. Попробуйте ближе к микрофону или введите данные текстом.');
   if(c.mode==='plate'){
    const suggestion=suggestRussianPlate(result.text);
    // Keep the previous draft if retry produced no usable digits.
    if(!suggestion.draft)throw new Error('Номер не разобран. Повторите буквы полными словами: Тамара, Сергей.');
    setPlateEdit(suggestion.draft);
    if(latest.current.draft&&suggestion.plate){latest.current.onCorrect({plate:suggestion.plate});setPlateEdit(null);setAutoApplied(true)}
    N('Проверьте номер. ФИО и автомобиль не изменены.');
   }else if(c.mode==='name'||c.mode==='car'){
    const patch=parseIntakeCorrection(c.mode,result.text,catalog);
    if(!patch||!latest.current.draft)throw new Error('Не удалось однозначно распознать поле. Повторите запись или исправьте вручную.');
    latest.current.onCorrect(patch);setAutoApplied(true);N('Поле обновлено. Проверьте данные в форме.');
   }else{
    const parsed=parseQuickIntake(result.text.slice(0,500),catalog);
    T(result.text.slice(0,500));setPlateEdit(null);
    if(Object.values(parsed.fields).some(Boolean)){
     latest.current.onApply(parsed.fields);setAutoApplied(true);
     if(!parsed.fields.plate&&parsed.plateDraft)setPlateEdit(parsed.plateDraft);
     N('Данные внесены автоматически. Проверьте их перед сохранением.');
    }else{setAutoApplied(false);N('Уточните фразу или заполните поля вручную.')}
   }
  }catch(e){if(mounted.current&&generation.current===id)E(e instanceof Error&&e.name!=='AbortError'?e.message:'Распознавание недоступно. Введите данные текстом.')}
  finally{c.chunks.length=0;if(mounted.current&&generation.current===id){setPhase('idle')}}
 };
 const start=async(mode:VoiceMode='full')=>{
  if(disabled||!supported||phaseRef.current!=='idle')return;
  const id=++generation.current;E('');N('');setPhase('requesting');
  let stream:MediaStream|undefined,context:AudioContext|undefined;
  const current=()=>mounted.current&&generation.current===id;
  try{
   // Only the user's explicit click opens the microphone. Never call browser
   // SpeechRecognition (which may send names and plates to a cloud provider).
   // This click is the operator's confirmation of participant permission.
   // Warm up in parallel with capture; no microphone/PCM on preflight.
   void apiPost('/registrations/on-site/voice/prepare',{}).catch(()=>undefined);
   context=new AudioContext();pendingContext.current=context;
   const resume=context.resume();void resume.catch(()=>undefined);
   stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!current()){stream.getTracks().forEach(t=>t.stop());if(context.state!=='closed')void context.close().catch(()=>undefined);return}
   const c:Capture={mode,stream,context,chunks:[],samples:0};capture.current=c;pendingContext.current=null;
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
   if(current()){setPhase('idle');E('Микрофон недоступен. Проверьте разрешение браузера и HTTPS или используйте текст.')}
  }
 };
 const preview=text.trim()&&!autoApplied?parseQuickIntake(text,catalog):null;
 const base=autoApplied&&draft?draft:preview?.fields;
 const plateValue=plateEdit??(autoApplied?draft?.plate:preview?.plateDraft)??'';
 const plate=plateEdit===null?base?.plate??'':parseRussianPlate(plateEdit);
 const fields=base?{...base,plate}:null;
 const name=[fields?.lastName,fields?.firstName,fields?.middleName].filter(Boolean).join(' ');
 const car=[fields?.brand,fields?.model].filter(Boolean).join(' ');
 const complete=Number(Boolean(fields?.lastName&&fields?.firstName))+Number(Boolean(fields?.brand&&fields?.model))+Number(Boolean(plate));
 const ready=Boolean(fields&&Object.values(fields).some(Boolean));
 const apply=()=>{if(!fields||!ready||disabled||phase!=='idle')return;onApply(fields);N(complete<3?'Распознанные поля заполнены. Уточните оставшиеся данные вручную.':'Поля заполнены. Проверьте данные перед сохранением.');T('');setAutoApplied(false);setPlateEdit(null)};
 return <section className="quick-intake" aria-label="Экспресс-регистрация">
  <header><span className="quick-intake-icon"><AudioLines size={23}/></span><div><h3>Экспресс-регистрация</h3><p>Продиктуйте или введите одной строкой. USD распределит данные по полям.</p></div></header>
  <div className="quick-intake-controls">
   {supported&&<small className="quick-intake-permission-note">Начинайте запись только с разрешения участника. Нажатие кнопки подтверждает его получение. Аудио не сохраняется.</small>}
   <div className="quick-intake-actions">
    {supported&&phase==='idle'&&<button type="button" className="primary-button quick-intake-record" disabled={disabled} onClick={()=>void start('full')}><Mic size={19}/> Начать запись</button>}
    {phase==='recording'&&<button type="button" className="primary-button quick-intake-record is-recording" onClick={()=>void stop()}><Square size={17}/> Завершить запись</button>}
    {phase!=='idle'&&<button type="button" className="secondary-button" onClick={()=>{cancel();N('Запись отменена.')}}><X size={16}/> Отмена</button>}
    {phase==='requesting'&&<span role="status">Ожидаем разрешение микрофона…</span>}
    {phase==='recording'&&<span className="quick-intake-listening" role="status"><i/> {capture.current?.mode==='plate'?'Запись номера':capture.current?.mode==='name'?'Запись ФИО':capture.current?.mode==='car'?'Запись автомобиля':'Запись'} · до 15 секунд</span>}
    {phase==='processing'&&<span role="status">Распознаём речь на сервере USD…</span>}
   </div>
   {!supported&&<small>Микрофон недоступен в этом браузере или соединении. Быстрый текстовый ввод работает независимо.</small>}
  </div>
  <label className="quick-intake-text"><span><Keyboard size={16}/> ФИО, автомобиль, госномер</span><textarea rows={2} maxLength={500} autoComplete="off" spellCheck={false} value={text} disabled={disabled||phase!=='idle'} onChange={e=>{T(e.target.value);setAutoApplied(false);setPlateEdit(null);N('');E('')}} placeholder="Иванов Иван Сергеевич, Лада Приора, А123ВЕ93"/></label>
  {supported&&draft&&phase==='idle'&&<div className="quick-intake-field-actions"><button type="button" className="secondary-button compact" disabled={disabled} onClick={()=>void start('name')}><Mic size={15}/>ФИО</button><button type="button" className="secondary-button compact" disabled={disabled} onClick={()=>void start('car')}><Mic size={15}/>Авто</button><button type="button" className="secondary-button compact" disabled={disabled} onClick={()=>void start('plate')}><Mic size={15}/>Номер</button></div>}
  {(preview||autoApplied&&draft)&&<section className="quick-intake-preview" aria-label="Распознанные данные">
   <div className="quick-intake-review-heading"><strong>Проверка данных</strong><span>{complete} из 3</span></div>
   <div className="quick-intake-progress" aria-hidden="true">{[0,1,2].map(n=><i key={n} data-filled={n<complete}/>)}</div>
   <dl>
    <div data-unresolved={!fields?.lastName||!fields?.firstName}><dt>ФИО</dt><dd>{name||'Уточнить вручную'}</dd><span className="quick-intake-field-icon" aria-hidden="true">{fields?.lastName&&fields?.firstName?<Check size={18}/>:<AlertTriangle size={18}/>}</span></div>
    <div data-unresolved={!fields?.brand||!fields?.model}><dt>Автомобиль</dt><dd>{car||'Уточнить вручную'}</dd><span className="quick-intake-field-icon" aria-hidden="true">{fields?.brand&&fields?.model?<Check size={18}/>:<AlertTriangle size={18}/>}</span></div>
   </dl>
   <div className="quick-intake-plate" data-unresolved={!plate}>
    <label htmlFor="quick-intake-plate-edit">Госномер <span>{plate?'Распознан':'Проверьте символы'}</span></label>
    <div className="quick-intake-plate-box"><input id="quick-intake-plate-edit" aria-label="Уточнить распознанный госномер" aria-invalid={!plate&&Boolean(plateValue)} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={16} disabled={disabled||phase!=='idle'} value={plateValue} placeholder="А000АА00" onChange={e=>{setPlateEdit(e.target.value.toUpperCase());N('')}} onBlur={()=>{if(autoApplied&&draft&&plate){onCorrect({plate});setPlateEdit(null)}}}/><span aria-hidden="true">{plate?<Check size={20}/>:<AlertTriangle size={20}/>}</span></div>
    {!plate&&<small>{plateValue.includes('?')?'Замените знаки «?» нужными буквами. Цифры уже сохранены.':'Введите номер русскими или латинскими буквами.'}</small>}
   </div>
   {supported&&!draft&&!plate&&phase==='idle'&&<button type="button" className="secondary-button quick-intake-plate-retry" disabled={disabled} onClick={()=>void start('plate')}><Mic size={16}/> Продиктовать только номер</button>}
   {supported&&!plate&&phase==='idle'&&<small className="quick-intake-phonetic-hint">Например: «Анна, один восемь пять, Тамара, Сергей, девяносто три».</small>}
   {complete<3&&<p className="quick-intake-review-help">Можно продолжить с распознанными данными. Недостающие поля заполните вручную.</p>}
  </section>}
  {error&&<p className="quick-intake-error" role="alert">{error}</p>}
  {notice&&<p role="status" className="quick-intake-notice">{notice}</p>}
  {!autoApplied&&<button type="button" className="primary-button quick-intake-apply" disabled={!ready||disabled||phase!=='idle'} onClick={apply}><Check size={18}/> Заполнить поля</button>}
 </section>;
}
