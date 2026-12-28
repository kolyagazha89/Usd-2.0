import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,IsArray,IsInt,IsString,IsUUID,Max,MaxLength,Min,ValidateNested} from 'class-validator';

export const WRITEOFF_MAX_LINES=20;
export const WRITEOFF_MAX_QUANTITY=1_000_000;

export class MarketWriteoffLineDto {
 @IsString() @MaxLength(128) skuId!:string;
 @IsInt() @Min(1) @Max(WRITEOFF_MAX_QUANTITY) quantity!:number;
}
export class MarketWriteoffDto {
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsUUID('4') requestKey!:string;
 @IsString() @MaxLength(240) reason!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(WRITEOFF_MAX_LINES)
 @ValidateNested({each:true}) @Type(()=>MarketWriteoffLineDto) lines!:MarketWriteoffLineDto[];
}
