import {ArrayMaxSize,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min} from 'class-validator';

export const marketCategories=['CLOTHING','ACCESSORIES','COLLECTIONS','SETS'] as const;

export class MarketProductDto{
 @IsString() @MaxLength(120) title!:string;
 @IsOptional() @IsString() @MaxLength(2400) description?:string;
 @IsIn(marketCategories) category!:typeof marketCategories[number];
 @IsBoolean() isActive!:boolean;
}
export class MarketSkuDto{
 @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{0,63}$/) code!:string;
 @IsString() @MaxLength(100) variant!:string;
 @IsOptional() @IsString() @Matches(/^[0-9]{6,40}$/) barcode?:string|null;
 @IsInt() @Min(1) @Max(10_000_000) priceMinor!:number;
 @IsBoolean() isActive!:boolean;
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
 @IsInt() @Min(1) @Max(100_000_000) quotedTotalMinor!:number;
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsUUID('4') requestKey!:string;
 @IsArray() @ArrayMaxSize(60) items!:unknown[];
}

export class MarketCoverDto{
 @IsOptional() @IsString() @MaxLength(100) assetKey?:string|null;
}
