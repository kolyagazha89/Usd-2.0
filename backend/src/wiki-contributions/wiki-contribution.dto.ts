import {IsBoolean,IsIn,IsInt,IsObject,IsOptional,IsString,IsUUID,Max,MaxLength,Min} from 'class-validator';

export class WikiCreateDto {
 @IsUUID('4') requestKey!:string;
}
export class WikiSaveDto {
 @IsInt() @Min(1) @Max(2147483646) revision!:number;
 @IsObject() draft!:Record<string,unknown>;
}
export class WikiRevisionDto {
 @IsInt() @Min(1) @Max(2147483646) revision!:number;
}
export class WikiDecisionDto extends WikiRevisionDto {
 @IsIn(['ACCEPT','RETURN','REJECT']) action!:'ACCEPT'|'RETURN'|'REJECT';
 @IsOptional() @IsString() @MaxLength(1000) reason?:string;
 @IsOptional() @IsBoolean() sourcesChecked?:boolean;
}

export class WikiWithdrawDto extends WikiRevisionDto {
 @IsString() @MaxLength(1000) reason!:string;
}
