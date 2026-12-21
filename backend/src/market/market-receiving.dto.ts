import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,IsArray,ValidateNested,IsBoolean,IsInt,IsString,IsUUID,Max,MaxLength,Min} from 'class-validator';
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

export class MarketReceiptLineDto {
 @IsString() @MaxLength(128) skuId!:string;
 @IsInt() @Min(1) @Max(1_000_000) quantity!:number;
 @IsInt() @Min(0) @Max(10_000_000) unitCostMinor!:number;
}

export class MarketReceiptDocumentDto {
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsString() @MaxLength(128) supplierId!:string;
 @IsString() @MaxLength(64) batchCode!:string;
 @IsString() @MaxLength(10) receivedOn!:string;
 @IsUUID('4') requestKey!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30)
 @ValidateNested({each:true}) @Type(()=>MarketReceiptLineDto) lines!:MarketReceiptLineDto[];
}
