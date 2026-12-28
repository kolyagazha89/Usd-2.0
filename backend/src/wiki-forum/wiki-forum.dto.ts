import {ArrayMaxSize,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min} from 'class-validator';

export class ForumCreateThreadDto {
 @IsUUID('4') requestKey!:string;
 @IsString() @Matches(/^[a-z0-9][a-z0-9-]{0,63}$/) category!:string;
 @IsString() @MaxLength(140) title!:string;
 @IsArray() @ArrayMaxSize(40) document!:unknown[];
 @IsOptional() @IsArray() @ArrayMaxSize(6) @IsString({each:true}) @MaxLength(24,{each:true}) tags?:string[];
}
export class ForumCreatePostDto {
 @IsUUID('4') requestKey!:string;
 @IsOptional() @IsUUID('4') replyToId?:string;
 @IsArray() @ArrayMaxSize(40) document!:unknown[];
}
export class ForumEditThreadDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['EDIT','REMOVE']) action!:'EDIT'|'REMOVE';
 @IsOptional() @IsString() @MaxLength(140) title?:string;
 @IsOptional() @IsArray() @ArrayMaxSize(40) document?:unknown[];
 @IsOptional() @IsArray() @ArrayMaxSize(6) @IsString({each:true}) @MaxLength(24,{each:true}) tags?:string[];
}
export class ForumEditPostDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['EDIT','REMOVE']) action!:'EDIT'|'REMOVE';
 @IsOptional() @IsArray() @ArrayMaxSize(40) document?:unknown[];
}
export class ForumBestDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['SET','CLEAR']) action!:'SET'|'CLEAR';
 @IsOptional() @IsUUID('4') postId?:string;
 @IsOptional() @IsInt() @Min(1) postVersion?:number;
}
export class ForumReportDto {
 @IsOptional() @IsUUID('4') postId?:string;
 @IsIn(['SPAM','ABUSE','UNSAFE','OTHER']) reason!:'SPAM'|'ABUSE'|'UNSAFE'|'OTHER';
 @IsOptional() @IsString() @MaxLength(600) note?:string;
}
export class ForumReportResolveDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['DISMISS','HIDE']) action!:'DISMISS'|'HIDE';
 @IsOptional() @IsInt() @Min(1) targetVersion?:number;
 @IsString() @MaxLength(600) note!:string;
}
export class ForumModerateDto {
 @IsInt() @Min(1) version!:number;
 @IsIn(['HIDE','RESTORE','LOCK','UNLOCK']) action!:'HIDE'|'RESTORE'|'LOCK'|'UNLOCK';
 @IsString() @MaxLength(600) note!:string;
}
export class ForumCategoryDto {
 @IsString() @Matches(/^[a-z0-9][a-z0-9-]{0,63}$/) slug!:string;
 @IsString() @MaxLength(80) title!:string;
 @IsString() @MaxLength(300) description!:string;
 @IsInt() @Min(0) @Max(1000) sortOrder!:number;
 @IsBoolean() isActive!:boolean;
 @IsOptional() @IsInt() @Min(1) version?:number;
}

export class ForumPromoteDto {
 @IsInt() @Min(1) threadVersion!:number;
 @IsUUID('4') postId!:string;
 @IsInt() @Min(1) postVersion!:number;
}
