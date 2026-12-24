import {IsBoolean,IsInt,IsString,IsUUID,Matches,Max,MaxLength,Min} from 'class-validator';
export class MarketPreorderOfferDto{
 @IsString() @MaxLength(128) skuId!:string;
 @IsInt() @Min(1) @Max(250) limit!:number;
 @IsString() @Matches(/^20\d{2}-\d{2}-\d{2}$/) closesOn!:string;
 @IsString() @Matches(/^20\d{2}-\d{2}-\d{2}$/) plannedOn!:string;
 @IsBoolean() isActive!:boolean;
}
export class MarketPreorderDto{
 @IsString() @MaxLength(128) offerId!:string;
 @IsInt() @Min(1) @Max(5) quantity!:number;
 @IsUUID('4') requestKey!:string;
}
