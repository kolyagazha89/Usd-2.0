import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {parseUsdIdToken} from './intake-model';
/** Local camera only; never forwards frames or non-USD codes to an API. */
export default function IntakeQrCamera({onRead,onClose}:{onRead:(token:string)=>void;onClose:()=>void}){
 const video=useRef<HTMLVideoElement>(null),readRef=useRef(onRead);readRef.current=onRead;
 const [error,setError]=useState(''),[starting,setStarting]=useState(true);
 useEffect(()=>{let active=true,stream:MediaStream|null=null,timer=0;
  const stop=()=>{active=false;window.clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null};
  async function start(){
   if(!navigator.mediaDevices?.getUserMedia){setStarting(false);setError('Камера недоступна. Вставьте USD ID вручную.');return}
   try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(!active){stream.getTracks().forEach(t=>t.stop());return}
    const element=video.current;if(!element){stop();return}element.srcObject=stream;await element.play();
    if(!active)return;
    const {default:scanQr}=await import('jsqr');if(!active)return;
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Camera processing unavailable');
    setStarting(false);
    const tick=()=>{if(!active)return;if(element.readyState>=2&&element.videoWidth){const w=Math.min(element.videoWidth,960),h=Math.max(1,Math.round(w*element.videoHeight/element.videoWidth));canvas.width=w;canvas.height=h;
      let raw='';try{ctx.drawImage(element,0,0,w,h);raw=scanQr(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'dontInvert'})?.data??''}catch{/* camera frame unavailable */}
      if(raw){const token=parseUsdIdToken(raw,window.location.origin);if(token){stop();readRef.current(token);return}setError('Этот QR не является предъявленным USD ID.')}
    }timer=window.setTimeout(tick,180)};
    tick();
   }catch{if(active){setStarting(false);setError('Не удалось включить камеру. Используйте ручной ввод.');stop()}}
  }
  void start();return stop;
 },[]);
 return <div className="intake-camera" role="region" aria-label="Сканирование USD ID"><div className="intake-camera-heading"><strong>Сканирование USD ID</strong><button className="secondary-button compact" type="button" onClick={onClose}><X size={15}/>Закрыть</button></div><video ref={video} muted playsInline autoPlay aria-label="Камера для QR-кода"/>{starting&&<p role="status">Включаем камеру…</p>}{error?<p role="alert">{error}</p>:<p>Поместите QR USD ID в кадр. Видео обрабатывается только на этом устройстве.</p>}</div>;
}
