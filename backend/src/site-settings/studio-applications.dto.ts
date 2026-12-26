import {ArrayMaxSize,ArrayMinSize,Equals,IsArray,IsBoolean,IsIn,IsOptional,IsString,Matches,MaxLength,ValidateIf} from 'class-validator';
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
 @IsOptional() @IsIn(['profile','portfolio']) scope?:'profile'|'portfolio';
 @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) revision?:string;
 @ValidateIf((value:StudioCabinetDto)=>value.scope!=='profile'||value.works!==undefined)
 @IsArray() @ArrayMaxSize(8) works?:unknown[];
}

export class StudioWorkDocumentDto{
 @IsIn(['create','edit']) mode!:'create'|'edit';
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
 @IsString() @MaxLength(100) title!:string;
 @IsOptional() @IsString() @MaxLength(500) url?:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) blocks!:unknown[];
}

export class StudioWorkVisibilityDto{
 @IsIn(['withdraw','restore']) action!:'withdraw'|'restore';
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
}

export class StudioOwnerVisibilityDto{
 @IsBoolean() hidden!:boolean;
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
}

export class StudioWorkOrderDto{
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
 @IsArray() @ArrayMaxSize(8) @IsString({each:true})
 @Matches(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,{each:true}) workIds!:string[];
}


export class StudioLogoDto{
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
 @ValidateIf((value:StudioLogoDto)=>value.logoPhotoId!==null)
 @IsString() @Matches(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/) logoPhotoId!:string|null;
}

export class StudioAdminVisibilityDto{
 @IsBoolean() isPublished!:boolean;
 @IsBoolean() isActive!:boolean;
 @IsString() @Matches(/^[a-f0-9]{64}$/) revision!:string;
}

const canonicalUuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const canonicalRevision=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export class StudioCanonicalDocumentDto{
 @IsIn(['create','edit']) mode!:'create'|'edit';
 @IsString() @Matches(canonicalRevision) revision!:string;
 @IsString() @MaxLength(100) title!:string;
 @IsOptional() @IsString() @MaxLength(500) url?:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) blocks!:unknown[];
 @IsString() @Matches(canonicalUuid) requestKey!:string;
 @ValidateIf((value:StudioCanonicalDocumentDto)=>value.mode==='edit'||value.workRevision!==undefined)
 @IsString() @Matches(canonicalRevision) workRevision?:string;
}
export class StudioCanonicalVisibilityDto{
 @IsIn(['withdraw','restore']) action!:'withdraw'|'restore';
 @IsString() @Matches(canonicalRevision) revision!:string;
 @IsString() @Matches(canonicalUuid) requestKey!:string;
 @IsString() @Matches(canonicalRevision) workRevision!:string;
}
export class StudioCanonicalOrderDto{
 @IsString() @Matches(canonicalUuid) requestKey!:string;
 @IsString() @Matches(canonicalUuid) workId!:string;
 @IsString() @Matches(canonicalUuid) otherId!:string;
 @IsString() @Matches(canonicalRevision) revision!:string;
}
