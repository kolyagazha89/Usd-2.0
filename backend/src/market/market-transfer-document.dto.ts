import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,IsArray,IsIn,IsInt,IsString,IsUUID,Max,MaxLength,Min,ValidateNested} from 'class-validator';

export const TRANSFER_DOCUMENT_MAX_LINES=20;
class QuantityDto {
 @IsInt() @Min(1) @Max(1_000_000) quantity!:number;
}
export class DispatchLineDto extends QuantityDto {
 @IsString() @MaxLength(128) skuId!:string;
}
export class OperationLineDto extends QuantityDto {
 @IsString() @MaxLength(128) lineId!:string;
}
class TransferRequestDto {
 @IsUUID('4') requestKey!:string;
 @IsString() @MaxLength(240) reason!:string;
}
export class MarketTransferDocumentDto extends TransferRequestDto {
 @IsString() @MaxLength(128) fromId!:string;
 @IsString() @MaxLength(128) toId!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(TRANSFER_DOCUMENT_MAX_LINES)
 @ValidateNested({each:true}) @Type(()=>DispatchLineDto) lines!:DispatchLineDto[];
}
export class MarketTransferOperationDto extends TransferRequestDto {
 @IsIn(['RECEIVE','RETURN']) kind!:'RECEIVE'|'RETURN';
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(TRANSFER_DOCUMENT_MAX_LINES)
 @ValidateNested({each:true}) @Type(()=>OperationLineDto) lines!:OperationLineDto[];
}
