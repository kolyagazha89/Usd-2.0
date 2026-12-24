import {IsISO8601,IsInt,IsString,IsUUID,Max,MaxLength,Min} from 'class-validator';

export class MarketCountDto{
 @IsString() @MaxLength(128) inventoryId!:string;
 @IsISO8601({strict:true,strictSeparator:true}) @MaxLength(24) version!:string;
 @IsInt() @Min(0) @Max(1000000) expectedOnHand!:number;
 @IsInt() @Min(0) @Max(1000000) expectedReserved!:number;
 @IsInt() @Min(0) @Max(1000000) countedOnHand!:number;
 @IsString() @MaxLength(240) reason!:string;
 @IsUUID('4') requestKey!:string;
}
