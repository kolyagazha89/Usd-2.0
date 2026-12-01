import {BadRequestException,ServiceUnavailableException} from '@nestjs/common';
import {spawn} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {freemem} from 'node:os';
import {MAX_VOICE_PCM_BYTES,MAX_VOICE_BASE64_LENGTH,type VoiceIntakeMode} from './dto/on-site-voice.dto';
import {VoiceWorker} from './voice-worker';

const WORKER='/opt/usd-voice/recognize.py';
const voice=new VoiceWorker(()=>{
 if(!hasVoiceMemory())throw new ServiceUnavailableException('Недостаточно памяти для голосового ввода. Продолжите текстом.');
 return spawn('/usr/bin/nice',['-n','10','/usr/bin/python3',WORKER],{
 stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',MALLOC_ARENA_MAX:'2',LD_LIBRARY_PATH:'/opt/usd-voice'},
});
},{startupMs:45000,requestMs:19000,waitMs:7000,idleMs:45000,lifetimeMs:180000,maxRequests:8});
export function decodeVoicePcm(value:unknown):Buffer {
 if(typeof value!=='string'||value.length>MAX_VOICE_BASE64_LENGTH||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))
  throw new BadRequestException('Некорректная запись');
 const audio=Buffer.from(value,'base64');
 if(audio.length<3200||audio.length>MAX_VOICE_PCM_BYTES||audio.length%2!==0||audio.toString('base64')!==value)
  throw new BadRequestException('Запись должна быть от 0,1 до 15 секунд');
 return audio;
}
/** Voice is best-effort, never compete with essential registrations or measurements. */
export function hasVoiceMemory(reserve=640*1024*1024):boolean {
 let availableHost=freemem();
 try{const match=readFileSync('/proc/meminfo','utf8').match(/^MemAvailable:\s+(\d+) kB$/m);if(match)availableHost=Number(match[1])*1024}catch{/* Non-Linux development. */}
 if(availableHost<reserve)return false;
 try{
  const maximum=readFileSync('/sys/fs/cgroup/memory.max','utf8').trim();
  if(maximum!=='max'){
   const available=Number(maximum)-Number(readFileSync('/sys/fs/cgroup/memory.current','utf8').trim());
   if(!Number.isFinite(available)||available<reserve)return false;
  }
 }catch{
  // cgroup v1: the kernel may report a huge "unlimited" number.
  try{
   const available=Number(readFileSync('/sys/fs/cgroup/memory/memory.limit_in_bytes','utf8'))-Number(readFileSync('/sys/fs/cgroup/memory/memory.usage_in_bytes','utf8'));
   if(!Number.isFinite(available)||available<reserve)return false;
  }catch{/* Non-container local development. */}
 }
 return true;
}
function assertVoiceAvailable(){
 if(process.env.USD_VOICE_DISABLED==='true'||!existsSync(WORKER)||!hasVoiceMemory(voice.active?96*1024*1024:640*1024*1024)){
  voice.close();
  throw new ServiceUnavailableException('Голосовой ввод недоступен. Используйте быстрый текстовый ввод.');
 }
}
export function prepareOnSiteVoice():{state:'ready'|'starting'}{
 assertVoiceAvailable();
 return {state:voice.prepare()};
}
export async function transcribeOnSiteVoice(pcm:unknown,consent:unknown,mode:VoiceIntakeMode='full'):Promise<{text:string}>{
 if(consent!==true)throw new BadRequestException('Нужно разрешение участника на голосовой ввод');
 if(mode!=='full'&&mode!=='plate')throw new BadRequestException('Некорректный режим записи');
 const audio=decodeVoicePcm(pcm);
 try{assertVoiceAvailable();return await voice.recognize(audio,mode)}
 finally{audio.fill(0)}
}
