import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,Equals,IsArray,IsString,IsUUID,Matches,ValidateNested} from 'class-validator';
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
}
export class MarketEventPickupIssueDto extends MarketEventPickupLookupDto{
 @IsUUID('4') orderId!:string;
 @Equals(true) confirmed!:true;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({each:true}) @Type(()=>MarketIssueLineDto)
 items!:MarketIssueLineDto[];
}
