import {IsEmail,IsIn,IsString,MaxLength} from 'class-validator';

export class MarketIssueGrantDto{
 @IsEmail() @MaxLength(254) email!:string;
 @IsString() @MaxLength(128) warehouseId!:string;
 @IsIn(['PICKUP','EVENT']) method!:'PICKUP'|'EVENT';
}
