import {BadRequestException} from '@nestjs/common';

export function normalizeEquipmentReview(input:{rating:number;body:string;consent:boolean}){
 const body=typeof input.body==='string'?input.body.trim():'';
 if(input.consent!==true)throw new BadRequestException('Подтвердите публикацию отзыва без данных аккаунта.');
 if(!Number.isInteger(input.rating)||input.rating<1||input.rating>5)throw new BadRequestException('Выберите оценку от 1 до 5.');
 if(body.length<20||body.length>2000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body)){
  throw new BadRequestException('Опишите опыт использования: от 20 до 2000 символов.');
 }
 return {rating:input.rating,body};
}
export function publicEquipmentReview({id,rating,body,publishedAt}:{id:string;rating:number;body:string;publishedAt:Date|null}){
 return {id,rating,body,publishedAt};
}
