import {BadRequestException} from '@nestjs/common';
export const isMarketPhotoTarget=(targetId:string)=>targetId.startsWith('market-product-');
export const marketPhotoContentTypes=['image/jpeg','image/png','image/webp'];
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const pattern=new RegExp('^market-product-('+uuid+')-('+uuid+')$','i');
export function marketPhotoProduct(targetId:string){
 return pattern.exec(targetId)?.[1]?.toLowerCase()??null;
}
export function attachMarketPhoto(productId:string,targetId:string){
 if(marketPhotoProduct(targetId)!==productId.toLowerCase())throw new BadRequestException('Фото принадлежит другой карточке товара.');
}
