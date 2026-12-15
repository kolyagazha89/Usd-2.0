import {Matches} from 'class-validator';

export class MarketDeliveryPreviewDto {
 @Matches(/^PREVIEW-[A-Z]{1,6}$/u)
 pointCode!:string;
}
