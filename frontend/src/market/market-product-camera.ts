import {parseMarketScan,type MarketSkuLookup} from './market-product-scan';
import type {CameraCode} from './market-camera-decoder';

type NativeCode={rawValue:string;format:string};
type Detector={detect(video:HTMLVideoElement):Promise<NativeCode[]>};
type NativeDetector={new(options:{formats:string[]}):Detector;getSupportedFormats?:()=>Promise<string[]>};
const kinds=['code_128','ean_13','qr_code'];
function lookup(codes:ReadonlyArray<NativeCode>){
 for(const {rawValue,format} of codes){
  if(format==='code_128'||format==='ean_13'||format==='qr_code'){
   const parsed=parseMarketScan(rawValue,format);
   if(parsed)return parsed;
  }
 }
 return null;
}

/** One successful read per explicit capture. Caller owns the MediaStream and stops it. */
export async function readMarketCamera(video:HTMLVideoElement,signal:AbortSignal,onFound:(key:MarketSkuLookup)=>void,onOther:()=>void,onFailure:()=>void){
 let native:Detector|null=null;
 const Native=(globalThis as {BarcodeDetector?:NativeDetector}).BarcodeDetector;
 if(Native)try{
  const supported=await Native.getSupportedFormats?.();
  if(supported&&kinds.every(k=>supported.includes(k)))native=new Native({formats:kinds});
 }catch{/* Unsupported native format: use the bundled decoder. */}
 if(signal.aborted)return;
 let software:typeof import('./market-camera-decoder')|undefined,rotation=false;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const stopDelay=()=>window.clearTimeout(timer);
 let timer=0;
 signal.addEventListener('abort',stopDelay,{once:true});
 async function tick(){
  if(signal.aborted)return;
  try{
   if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
    let codes:ReadonlyArray<NativeCode>=[];
    if(native)try{codes=await native.detect(video)}catch{native=null}
    if(signal.aborted)return;
    if(!native){
     if(!ctx)throw new Error('canvas unavailable');
     software??=await import('./market-camera-decoder');
     if(signal.aborted)return;
     // Keep sufficient horizontal resolution for dense labels on a portrait phone.
     // Alternate the sampled orientation so vertical linear codes also read.
     const scale=Math.min(1,1280/video.videoWidth,1280/video.videoHeight);
     const w=Math.max(1,Math.round(video.videoWidth*scale)),h=Math.max(1,Math.round(video.videoHeight*scale));
     const cw=rotation?h:w,ch=rotation?w:h;
     if(canvas.width!==cw)canvas.width=cw;
     if(canvas.height!==ch)canvas.height=ch;
     ctx.setTransform(1,0,0,1,0,0);
     if(rotation){ctx.translate(h,0);ctx.rotate(Math.PI/2)}
     ctx.drawImage(video,0,0,w,h); rotation=!rotation;
     const code:CameraCode|null=software.decodeMarketPixels(ctx.getImageData(0,0,cw,ch));
     if(code)codes=[code];
    }
    const match=lookup(codes);
    if(match){onFound(match);return}
    if(codes.length)onOther();
   }
   if(!signal.aborted)timer=window.setTimeout(()=>void tick(),220);
  }catch{if(!signal.aborted)onFailure()}
 }
 await tick();
}
