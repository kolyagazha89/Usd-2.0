import {ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsISO8601,IsObject,IsString,MaxLength} from 'class-validator';
import type {SignedClosure,SignedReceipt} from './market-offline-proof';
export class MarketCustodyDto{
 @IsString() @MaxLength(128) stageId!:string;
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsString() @MaxLength(128) terminalId!:string;
 @IsString() @MaxLength(1024) stationPem!:string;
 @IsISO8601({strict:true,strictSeparator:true}) @MaxLength(24) expiresAt!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsString({each:true}) @MaxLength(128,{each:true}) orderIds!:string[];
}
export class MarketCustodyCloseDto{
 @IsArray() @ArrayMaxSize(100) @IsObject({each:true}) journal!:SignedReceipt[];
 @IsObject() seal!:SignedClosure;
}
