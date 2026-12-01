import {BadRequestException,ServiceUnavailableException,HttpException} from '@nestjs/common';
import {spawn} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {freemem} from 'node:os';
import {MAX_VOICE_PCM_BYTES,MAX_VOICE_BASE64_LENGTH} from './dto/on-site-voice.dto';

const WORKER='/opt/usd-voice/recognize.py';
let busy=false;
export function decodeVoicePcm(value:unknown):Buffer {
 if(typeof value!=='string'||value.length>MAX_VOICE_BASE64_LENGTH||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))
  throw new BadRequestException('Некорректная запись');
 const audio=Buffer.from(value,'base64');
 if(audio.length<3200||audio.length>MAX_VOICE_PCM_BYTES||audio.length%2!==0||audio.toString('base64')!==value)
  throw new BadRequestException('Запись должна быть от 0,1 до 15 секунд');
 return audio;
}
/** Voice is best-effort, never compete with essential registrations or measurements. */
export function hasVoiceMemory():boolean {
 const reserve=540*1024*1024;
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
export async function transcribeOnSiteVoice(pcm:unknown,consent:unknown):Promise<{text:string}>{
 if(consent!==true)throw new BadRequestException('Нужно разрешение участника на голосовой ввод');
 const audio=decodeVoicePcm(pcm);
 if(process.env.USD_VOICE_DISABLED==='true'||!existsSync(WORKER)||!hasVoiceMemory())
  throw new ServiceUnavailableException('Голосовой ввод недоступен. Используйте быстрый текстовый ввод.');
 if(busy)throw new HttpException('Голосовой сервис занят. Используйте текст или повторите попытку.',429);
 busy=true;
 try{
  return await new Promise<{text:string}>((resolve,reject)=>{
   // The child receives no database credentials or private environment.
   const child=spawn('/usr/bin/nice',['-n','10','/usr/bin/python3',WORKER],{
    stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',LD_LIBRARY_PATH:'/opt/usd-voice'},
   });
   let output='',failed=false;
   const timer=setTimeout(()=>{failed=true;child.kill('SIGKILL')},20000);
   child.stdout.setEncoding('utf8');
   child.stdout.on('data',(chunk:string)=>{output+=chunk;if(output.length>4096){failed=true;child.kill('SIGKILL')}});
   child.stdin.on('error',()=>{failed=true;child.kill('SIGKILL')});
   child.once('error',()=>{failed=true});
   child.once('close',code=>{
    clearTimeout(timer);
    try{
     if(failed||code!==0)throw new Error('recognition failed');
     const parsed=JSON.parse(output);
     if(typeof parsed.text!=='string'||parsed.text.length>500)throw new Error('invalid result');
     resolve({text:parsed.text.trim()});
    }catch{reject(new ServiceUnavailableException('Не удалось распознать речь. Введите данные текстом.'))}
   });
   child.stdin.end(audio);
  });
 }finally{audio.fill(0);busy=false}
}
