import {Equals,Matches} from 'class-validator';
import {issuePinPattern} from './market-issue-policy';

export class MarketIssueDto{
 @Matches(issuePinPattern) pin!:string;
 @Equals(true) confirmed!:true;
}
