// Audio never leaves the browser except as bounded PCM submitted by the operator.
class UsdVoiceCapture extends AudioWorkletProcessor {
 constructor(){super();this.chunk=new Float32Array(2048);this.offset=0;}
 process(inputs){
  const samples=inputs[0]?.[0];if(!samples)return true;
  for(let i=0;i<samples.length;i++){
   this.chunk[this.offset++]=samples[i];
   if(this.offset===this.chunk.length){this.port.postMessage(this.chunk,[this.chunk.buffer]);this.chunk=new Float32Array(2048);this.offset=0;}
  }
  return true;
 }
}
registerProcessor('usd-voice-capture',UsdVoiceCapture);
