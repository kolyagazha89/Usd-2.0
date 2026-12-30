import { IsBoolean, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class DeleteResultDto {
  @ValidateIf((_object,value)=>value!==undefined)
  @IsString()
  @MaxLength(32)
  scope?:string;

  @IsBoolean()
  confirmed!: boolean;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
