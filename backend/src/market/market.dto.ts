import {marketReceivingMethods,type MarketReceivingMethod} from './market-receiving-intent';
import {sandboxDestinations,type SandboxDestination} from './market-sandbox-policy';
import {ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,ValidateIf} from 'class-validator';

export const marketCategories=['CLOTHING','ACCESSORIES','COLLECTIONS','SETS'] as const;

export class MarketProductDto{
 @IsString() @MaxLength(120) title!:string;
 @IsOptional() @IsString() @MaxLength(2400) description?:string;
 @IsIn(marketCategories) category!:typeof marketCategories[number];
 @IsBoolean() isActive!:boolean;
}
class MarketSkuFieldsDto{
 @IsString() @MaxLength(100) variant!:string;
 @IsOptional() @IsString() @MaxLength(54) color?:string|null;
 @IsOptional() @IsString() @MaxLength(32) size?:string|null;
 @IsOptional() @IsString() @Matches(/^[0-9]{6,40}$/) barcode?:string|null;
 @IsInt() @Min(1) @Max(10_000_000) priceMinor!:number;
 @IsBoolean() isActive!:boolean;
}
export class MarketSkuDto extends MarketSkuFieldsDto{
 @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{0,63}$/) code!:string;
}
export class MarketCreateSkuDto extends MarketSkuFieldsDto{
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{0,63}$/) code?:string;
 @ValidateIf((o,v)=>o.code===undefined||v!==undefined) @IsUUID('4') requestKey?:string;
}
export class MarketSizeRunDto{
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{0,47}$/) prefix?:string;
 @IsString() @MaxLength(54) color!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ArrayUnique()
 @IsString({each:true}) @Matches(/^[A-Z0-9][A-Z0-9_-]{0,11}$/,{each:true}) sizes!:string[];
 @IsInt() @Min(1) @Max(10_000_000) priceMinor!:number;
}
export class MarketSizeRunCommitDto extends MarketSizeRunDto{
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
}
export class MarketWarehouseDto{
 @IsString() @MaxLength(120) name!:string;
 @IsOptional() @IsString() @MaxLength(240) pickupNote?:string;
 @IsBoolean() isActive!:boolean;
}
export class MarketAdjustDto{
 @IsString() @MaxLength(128) skuId!:string;
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsInt() @Min(-1_000_000) @Max(1_000_000) delta!:number;
 @IsString() @MaxLength(240) reason!:string;
 @IsUUID('4') requestKey!:string;
}
export class MarketReserveDto{
 @IsOptional() @IsIn(marketReceivingMethods) receivingMethod?:MarketReceivingMethod;
 @IsOptional() @Matches(/^[a-z0-9_-]{1,128}$/i) receivingStageId?:string;
 @IsOptional() @IsIn(Object.keys(sandboxDestinations)) receivingDestination?:SandboxDestination;
 @IsOptional() @IsInt() @Min(1) @Max(100_100_000) expectedReceivingTotalMinor?:number;
 @IsInt() @Min(1) @Max(100_000_000) quotedTotalMinor!:number;
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsUUID('4') requestKey!:string;
 @IsArray() @ArrayMaxSize(60) items!:unknown[];
}

export class MarketColorMediaDto{
 @IsString() @MaxLength(54) color!:string;
 @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) swatchHex?:string|null;
 @IsOptional() @IsString() @MaxLength(100) photoAssetId?:string|null;
}
export class MarketCoverDto{
 @IsOptional() @IsString() @MaxLength(100) assetKey?:string|null;
}
