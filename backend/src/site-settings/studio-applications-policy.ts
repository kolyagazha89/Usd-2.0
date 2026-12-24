import {BadRequestException} from '@nestjs/common';
import type {StudioApplyDto} from './studio-applications.dto';
import {readStudioProfile} from './studio-profile';
const normalize=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru').replaceAll('ё','е');
export function studioApplicationIdentity(name:string,city:string){
 return (normalize(name)+'@'+normalize(city)).slice(0,220);
}
export function normalizeStudioApplication(input:StudioApplyDto,now=Date.now()){
 const {name:rawName,description:rawDescription,...rest}=input,name=rawName?.trim(),description=rawDescription?.trim()??'';
 if(rest.acknowledged!==true||!name||name.length>120||/[\x00-\x1f\x7f]/.test(name)||
  description.length>1000||/[\x00-\x1f\x7f]/.test(description))throw new BadRequestException('Укажите название студии и подтвердите отправку данных организатору.');
 const result=readStudioProfile({...rest,verifiedOn:new Date(now).toISOString().slice(0,10)},now);
 if(!result)throw new BadRequestException('Проверьте город, список услуг и ссылки: укажите от 1 до 8 разных услуг, а ссылки должны начинаться с https://.');
 const {verifiedOn:_,...profile}=result;
 return {name,nameKey:studioApplicationIdentity(name,profile.city),profile,description};
}
