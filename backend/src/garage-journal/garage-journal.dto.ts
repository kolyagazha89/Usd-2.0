import {IsBoolean,IsIn,IsInt,IsOptional,IsString,MaxLength,Min,IsUUID} from 'class-validator';

export class GarageJournalDraftDto {
 @IsUUID('4') requestKey!:string;
 @IsString() @MaxLength(120) title!:string;
 @IsString() @MaxLength(4000) body!:string;
}
export class GarageJournalOwnerDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['EDIT','SUBMIT','WITHDRAW']) action!:'EDIT'|'SUBMIT'|'WITHDRAW';
 @IsOptional() @IsBoolean() publicationConfirmed?:boolean;
 @IsOptional() @IsString() @MaxLength(120) title?:string;
 @IsOptional() @IsString() @MaxLength(4000) body?:string;
}
export class GarageJournalReviewDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['APPROVE','REJECT']) action!:'APPROVE'|'REJECT';
 @IsOptional() @IsString() @MaxLength(600) reason?:string;
}
