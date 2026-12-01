import {BadRequestException} from '@nestjs/common';
import {decodeVoicePcm,transcribeOnSiteVoice} from './on-site-voice';
describe('bounded on-site voice input',()=>{
 it('decodes only canonical, even-length raw PCM without trimming bytes',()=>{
  const audio=Buffer.alloc(3200);audio[10]=42;
  expect(decodeVoicePcm(audio.toString('base64'))).toEqual(audio);
  for(const input of ['', 'invalid!',Buffer.alloc(3198).toString('base64'),Buffer.alloc(3201).toString('base64'),Buffer.alloc(480002).toString('base64')])
   expect(()=>decodeVoicePcm(input)).toThrow(BadRequestException);
 });
 it('rejects unknown recognition modes before starting a worker',async()=>{
  await expect(transcribeOnSiteVoice(Buffer.alloc(3200).toString('base64'),true,'other' as never)).rejects.toBeInstanceOf(BadRequestException);
 });
 it('requires explicit consent before decoding or starting a worker',async()=>{
  await expect(transcribeOnSiteVoice(Buffer.alloc(3200).toString('base64'),false)).rejects.toBeInstanceOf(BadRequestException);
 });
});
