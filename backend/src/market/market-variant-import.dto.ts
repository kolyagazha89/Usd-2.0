import {IsBoolean,IsOptional,IsString,Matches,MaxLength} from 'class-validator';
import {variantCsvMaxBytes} from './market-variant-csv';
export class MarketVariantCsvDto{
 @IsString() @MaxLength(variantCsvMaxBytes) csv!:string;
}
export class MarketVariantCsvCommitDto extends MarketVariantCsvDto{
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
 @IsOptional() @IsBoolean() appendOnly?:boolean;
}
