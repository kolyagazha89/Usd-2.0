import {IsInt,IsUUID,Matches,Max,Min} from 'class-validator';

export class MarketDeliveryPreviewDto {
 @Matches(/^PREVIEW-[A-Z]{1,6}$/u)
 pointCode!:string;
}

export class MarketDeliveryRevisionDto {
 @IsUUID('4')
 revision!:string;
}

export class MarketDeliveryConfirmDto extends MarketDeliveryRevisionDto {
 @IsInt() @Min(1) @Max(2147483647)
 expectedTotalMinor!:number;
}
