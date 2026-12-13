import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,Equals,IsArray,IsInt,IsOptional,IsUUID,Matches,Max,Min,ValidateNested} from 'class-validator';
import {issuePinPattern} from './market-issue-policy';

export class MarketIssueLineDto{
 @IsUUID('4') lineId!:string;
 @IsInt() @Min(1) @Max(25) quantity!:number;
}
export class MarketIssueDto{
 @Matches(issuePinPattern) pin!:string;
 @Equals(true) confirmed!:true;
 @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({each:true}) @Type(()=>MarketIssueLineDto)
 items?:MarketIssueLineDto[];
}
