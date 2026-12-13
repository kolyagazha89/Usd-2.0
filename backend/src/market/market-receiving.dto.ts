import {IsBoolean,IsInt,IsString,IsUUID,Max,MaxLength,Min} from 'class-validator';
export class MarketSupplierDto{
 @IsString() @MaxLength(120) name!:string;
 @IsBoolean() isActive!:boolean;
}
export class MarketLotDto{
 @IsString() @MaxLength(128) skuId!:string;
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsString() @MaxLength(128) supplierId!:string;
 @IsString() @MaxLength(64) batchCode!:string;
 @IsString() @MaxLength(10) receivedOn!:string;
 @IsInt() @Min(1) @Max(1000000) quantity!:number;
 @IsInt() @Min(0) @Max(10000000) unitCostMinor!:number;
 @IsUUID('4') requestKey!:string;
}
