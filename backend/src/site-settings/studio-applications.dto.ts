import {ArrayMaxSize,ArrayMinSize,Equals,IsArray,IsIn,IsOptional,IsString,MaxLength} from 'class-validator';
export class StudioApplyDto{
 @IsString() @MaxLength(120) name!:string;
 @IsString() @MaxLength(80) city!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(8) @IsString({each:true}) @MaxLength(64,{each:true}) services!:string[];
 @IsString() @MaxLength(500) contactUrl!:string;
 @IsOptional() @IsString() @MaxLength(500) portfolioUrl?:string;
 @IsOptional() @IsString() @MaxLength(1000) description?:string;
 @Equals(true) acknowledged!:true;
}
export class StudioDecisionDto{
 @IsIn(['ACCEPT','DECLINE']) action!:'ACCEPT'|'DECLINE';
 @IsString() @MaxLength(400) reason!:string;
}

export class StudioCabinetDto{
 @IsString() @MaxLength(1000) description!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(8) @IsString({each:true}) @MaxLength(64,{each:true}) services!:string[];
 @IsArray() @ArrayMaxSize(8) works!:unknown[];
}
