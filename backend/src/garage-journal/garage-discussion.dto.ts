import {IsIn,IsInt,IsOptional,IsString,IsUUID,MaxLength,Min} from 'class-validator';

export class GarageCommentDto{
 @IsUUID('4') requestKey!:string;
 @IsOptional() @IsString() @MaxLength(128) replyToId?:string;
 @IsString() @MaxLength(1200) body!:string;
}
export class EditGarageCommentDto{
 @IsInt() @Min(1) version!:number;
 @IsIn(['EDIT','REMOVE']) action!:'EDIT'|'REMOVE';
 @IsOptional() @IsString() @MaxLength(1200) body?:string;
}
export class GarageReportDto{
 @IsIn(['SPAM','ABUSE','OTHER']) reason!:'SPAM'|'ABUSE'|'OTHER';
 @IsOptional() @IsString() @MaxLength(128) commentId?:string;
 @IsOptional() @IsString() @MaxLength(600) note?:string;
}
export class ResolveGarageReportDto{
 @IsIn(['DISMISS','HIDE']) action!:'DISMISS'|'HIDE';
 @IsString() @MaxLength(600) note!:string;
}
