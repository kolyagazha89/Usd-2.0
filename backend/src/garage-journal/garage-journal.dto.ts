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

/** Changes the working copy only. Neither a debounce nor a network retry can publish. */
export class GarageJournalRichDraftDto {
 @IsIn([2]) format!:2;
 @IsInt() @Min(1) legacyVersion!:number;
 @IsInt() @Min(0) draftRevision!:number;
 @IsString() @MaxLength(120) title!:string;
 @IsArray() @ArrayMaxSize(40) blocks!:unknown[];
}
export class GarageJournalRichPublishDto {
 @IsIn([2]) format!:2;
 @IsInt() @Min(1) legacyVersion!:number;
 @IsInt() @Min(1) draftRevision!:number;
 @IsUUID('4') requestKey!:string;
}
