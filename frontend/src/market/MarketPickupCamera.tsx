import {useEffect,useRef,useState} from 'react';
import {ScanLine} from 'lucide-react';
import {readCommercialPickupQr,readMarketPickupProof,type CommercialPickupCode} from './market-pickup-proof-model';

type Props={disabled:boolean;secondary?:boolean}&({onProof:(proof:string)=>void;onCommercialProof?:never}|{onProof?:never;onCommercialProof:(code:CommercialPickupCode)=>void});
export default function MarketPickupCamera({onProof,onCommercialProof,disabled,secondary=false}:Props){
 const player=useRef<HTMLVideoElement>(null),stopRef=useRef<null|(()=>void)>(null);
 const [active,setActive]=useState(false),[error,setError]=useState('');
 const current=useRef({onProof,onCommercialProof});current.current={onProof,onCommercialProof};
 function close(){stopRef.current?.();setActive(false)}
 useEffect(()=>{
  const hide=()=>{if(document.hidden)close()};
  window.addEventListener('pagehide',close);document.addEventListener('visibilitychange',hide);
  window.addEventListener('usd:auth-context-changed',close);
  return()=>{stopRef.current?.();window.removeEventListener('pagehide',close);document.removeEventListener('visibilitychange',hide);
   window.removeEventListener('usd:auth-context-changed',close)};
 },[]);
 useEffect(()=>{if(disabled&&stopRef.current)close()},[disabled]);
 async function start(){
  if(stopRef.current||disabled)return;
  setError('');
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
   setError('Камера недоступна на этом устройстве. Откройте онлайн-точку на устройстве с камерой.');return
  }
  let live=true,timer=0,stream:MediaStream|null=null;
  stopRef.current=()=>{
   live=false;stopRef.current=null;window.clearTimeout(timer);
   stream?.getTracks().forEach(track=>track.stop());
   if(player.current)player.current.srcObject=null;
  };
  setActive(true);
  try{
   stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
   if(!live){stream.getTracks().forEach(track=>track.stop());return}
   const video=player.current;if(!video)throw new Error('No camera preview');
   video.srcObject=stream;await video.play();
   const {default:decode}=await import('jsqr');
   if(!live)return;
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
   if(!ctx)throw new Error('No camera frame');
   const tick=()=>{
    if(!live)return;
    try{
     if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
      const scale=Math.min(1,1050/Math.max(video.videoWidth,video.videoHeight));
      const w=Math.ceil(video.videoWidth*scale),h=Math.ceil(video.videoHeight*scale);
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
      ctx.drawImage(video,0,0,w,h);
      const info=decode(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'dontInvert'});
      if(info){
       const {onProof,onCommercialProof}=current.current;
       if(onCommercialProof){
        const code=readCommercialPickupQr(info.data,window.location.origin);
        if(code){close();setError('');onCommercialProof(code);return}
       }else{
        const proof=readMarketPickupProof(info.data,window.location.origin);
        if(proof){close();setError('');onProof?.(proof);return}
       }
       setError('Это не QR для выдачи. Попросите покупателя открыть или обновить «Мой USD ID».');
      }
     }
     timer=window.setTimeout(tick,180);
    }catch{if(live){close();setError('Не удалось прочитать изображение. Откройте камеру ещё раз.')}}
   };
   tick();
  }catch(error){if(live){close();setError(error instanceof DOMException&&error.name==='NotAllowedError'
   ?'Разрешите камеру этому сайту и нажмите «Сканировать USD ID» ещё раз.'
   :'Не удалось включить камеру. Проверьте подключение и повторите сканирование.')}}
 }
 return <div className="usd-market-pickup-camera">
  <button type="button" className={onCommercialProof?(active||secondary?'usd-co-button':'usd-co-button usd-co-primary'):active||secondary?'secondary-button u-btn u-quiet':'primary-button usd-retail-cta'} onClick={()=>active?close():void start()} disabled={disabled}>{!active&&<ScanLine aria-hidden="true" size={19}/>} {active?'Закрыть камеру':'Сканировать USD ID'}</button>
  <div hidden={!active}>
   <video ref={player} muted playsInline autoPlay aria-label="Камера для QR выдачи" style={{width:'100%',maxWidth:480,maxHeight:'40vh',objectFit:'contain',background:'#111'}}/>
   <p role="status">Наведите камеру на открытый USD ID покупателя.</p>
  </div>
  {error&&<p role="alert">{error}</p>}
 </div>;
}
