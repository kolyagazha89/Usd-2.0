import {BadRequestException,ConflictException} from '@nestjs/common';
import {availableUnits} from './market-stock-policy';

export function countVariance(onHand:number,reserved:number,counted:number,text:string){
 availableUnits({onHand,reserved});
 if(!Number.isSafeInteger(counted)||counted<0||counted>1_000_000)throw new BadRequestException('Укажите целое количество на полке.');
 if(counted<reserved)throw new ConflictException('Насчитано меньше, чем в резерве. Проверьте полку и действующие заказы.');
 const reason=text.trim().replace(/ +/g,' ');
 if(reason.length<3||reason.length>240||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Укажите причину сверки, от 3 до 240 символов.');
 return {delta:counted-onHand,reason};
}
