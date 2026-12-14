import {IsArray,ArrayMaxSize,IsIn,IsInt,IsOptional,IsString,MaxLength,Min,IsUUID} from 'class-validator';

export class GarageJournalDraftDto {
 @IsUUID('4') requestKey!:string;
 @IsString() @MaxLength(120) title!:string;
 @IsString() @MaxLength(4000) body!:string;
}
export class GarageJournalOwnerDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['EDIT','PUBLISH','WITHDRAW']) action!:'EDIT'|'PUBLISH'|'WITHDRAW';
 @IsOptional() @IsArray() @ArrayMaxSize(40) blocks?:unknown[];
 @IsOptional() @IsString() @MaxLength(120) title?:string;
 @IsOptional() @IsString() @MaxLength(4000) body?:string;
}
export class GarageJournalReviewDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['HIDE']) action!:'HIDE';
 @IsOptional() @IsString() @MaxLength(600) reason?:string;
}
