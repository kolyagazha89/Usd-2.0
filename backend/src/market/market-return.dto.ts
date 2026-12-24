import {IsIn,IsInt,IsOptional,IsString,IsUUID,Max,MaxLength,Min} from 'class-validator';
export class MarketReturnDto{
 @IsUUID('4') lineId!:string;
 @IsInt() @Min(1) @Max(25) quantity!:number;
 @IsString() @MaxLength(300) reason!:string;
 @IsUUID('4') requestKey!:string;
}
export class MarketReturnDecisionDto{
 @IsIn(['RECEIVE','REJECT','RESTOCK','SCRAP']) action!:'RECEIVE'|'REJECT'|'RESTOCK'|'SCRAP';
 @IsInt() @Min(1) revision!:number;
 @IsOptional() @IsString() @MaxLength(240) reason?:string;
}
