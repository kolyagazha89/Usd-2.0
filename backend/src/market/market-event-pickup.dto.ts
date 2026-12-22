import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,Equals,IsArray,IsString,IsUUID,Length,Matches,ValidateIf,ValidateNested} from 'class-validator';
import {MarketIssueLineDto} from './market-issue.dto';
import {eventPickupProofPattern} from './market-event-pickup.policy';

const scopeKey=/^[a-z0-9_-]{1,128}$/i;
export class MarketEventPickupScopeDto{
 @IsString() @Matches(scopeKey) stageId!:string;
 @IsString() @Matches(scopeKey) warehouseId!:string;
}
export class MarketEventPickupReadinessDto extends MarketEventPickupScopeDto{
 @Equals(true) confirmed!:true;
}
export class MarketEventPickupLookupDto extends MarketEventPickupScopeDto{
 @IsString() @Matches(eventPickupProofPattern) proof!:string;
 // Legacy Market and spectator USD ID carry only a private pickup proof.
 @ValidateIf((_dto,value)=>value!==undefined)
 @IsString() @Length(48,48) @Matches(/^[a-f0-9]{48}$/) sportsToken?:string;
}
export class MarketEventPickupIssueDto extends MarketEventPickupLookupDto{
 @IsUUID('4') orderId!:string;
 @Equals(true) confirmed!:true;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({each:true}) @Type(()=>MarketIssueLineDto)
 items!:MarketIssueLineDto[];
}
