import {IsIn,IsInt,IsString,IsUUID,Max,MaxLength,Min} from 'class-validator';
export class MarketTransferDto{
 @IsString() @MaxLength(128) skuId!:string;
 @IsString() @MaxLength(128) fromId!:string;
 @IsString() @MaxLength(128) toId!:string;
 @IsInt() @Min(1) @Max(1000000) quantity!:number;
 @IsUUID('4') requestKey!:string;
 @IsString() @MaxLength(240) reason!:string;
}
export class MarketTransferDecisionDto{
 @IsIn(['RECEIVE','RETURN']) action!:'RECEIVE'|'RETURN';
 @IsString() @MaxLength(240) reason!:string;
}
