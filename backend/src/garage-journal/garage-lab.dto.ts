import {Equals,IsIn,IsInt,IsOptional,IsString,MaxLength,Min} from 'class-validator';

export class GarageLabRequestDto{
 @IsInt() @Min(1) version!:number;
 @IsIn(['BEFORE','AFTER']) side!:'BEFORE'|'AFTER';
 @IsString() @MaxLength(500) evidenceUrl!:string;
 @IsOptional() @IsString() @MaxLength(400) note?:string;
 @Equals(true) acknowledged!:true;
}
export class GarageLabDecisionDto{
 @IsIn(['CONFIRMED','DECLINED']) state!:'CONFIRMED'|'DECLINED';
 @IsString() @MaxLength(400) note!:string;
}
