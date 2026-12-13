import {BadRequestException} from '@nestjs/common';
import {mayPublish} from '../participants/publication-consent';

export type JournalStatus='DRAFT'|'PENDING'|'PUBLISHED';
export type JournalAction='EDIT'|'SUBMIT'|'WITHDRAW'|'APPROVE'|'REJECT';
type Owner=NonNullable<Parameters<typeof mayPublish>[0]>&{mergeAsSource?:unknown};
type Car={isPublic:boolean;isActive:boolean;participant:Owner};
export function canPublishGarageJournal(car:Car|null,version:string|null){
 return Boolean(car?.isPublic&&car.isActive&&!car.participant.mergeAsSource&&
  mayPublish(car.participant,'identity',version)&&mayPublish(car.participant,'car',version));
}

export function journalTransition(status:JournalStatus,actor:'owner'|'moderator',action:JournalAction):JournalStatus|null{
 if(actor==='owner'){
  if(action==='EDIT'||(action==='WITHDRAW'&&status!=='DRAFT'))return 'DRAFT';
  if(action==='SUBMIT'&&status==='DRAFT')return 'PENDING';
  return null;
 }
 if(action==='APPROVE'&&status==='PENDING')return 'PUBLISHED';
 if(action==='REJECT'&&status!=='DRAFT')return 'DRAFT';
 return null;
}

function clean(input:unknown,limit:number){
 if(typeof input!=='string')throw new BadRequestException('Укажите заголовок и текст записи');
 const value=input.replace(/\r\n?/g,'\n').trim();
 if(!value||value.length>limit||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)){
  throw new BadRequestException('Проверьте длину и содержимое записи');
 }
 return value;
}
export function normalizeJournalText(title:unknown,body:unknown){
 return {title:clean(title,120).replace(/\s+/gu,' '),body:clean(body,4000)};
}
