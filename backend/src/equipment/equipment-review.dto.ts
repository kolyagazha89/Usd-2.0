import {Equals,IsIn,IsInt,IsOptional,IsString,Max,MaxLength,Min} from 'class-validator';
export class ReviewInputDto{
 @IsInt() @Min(1) @Max(5) rating!:number;
 @IsString() @MaxLength(2000) body!:string;
 @Equals(true) consent!:true;
}
export class ReviewDecisionDto{
 @IsIn(['PUBLISH','HIDE']) action!:'PUBLISH'|'HIDE';
 @IsInt() @Min(1) revision!:number;
 @IsOptional() @IsString() @MaxLength(240) reason?:string;
}
