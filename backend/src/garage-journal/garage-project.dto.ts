import {IsInt,IsObject,IsOptional,IsString,IsUUID,MaxLength,Min} from 'class-validator';

class GarageProjectStepDto {
 @IsString() @MaxLength(120) title!:string;
 @IsString() @MaxLength(10) happenedOn!:string;
 @IsOptional() @IsString() @MaxLength(1200) note?:string;
 @IsOptional() @IsString() @MaxLength(128) beforeVersionId?:string|null;
 @IsOptional() @IsString() @MaxLength(128) afterVersionId?:string|null;
 @IsOptional() @IsObject() before?:Record<string,unknown>|null;
 @IsOptional() @IsObject() after?:Record<string,unknown>|null;
}
export class CreateGarageProjectStepDto extends GarageProjectStepDto {
 @IsUUID('4') requestKey!:string;
}
export class UpdateGarageProjectStepDto extends GarageProjectStepDto {
 @IsInt() @Min(1) version!:number;
}
