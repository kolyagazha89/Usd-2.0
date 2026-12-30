import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export enum SeasonStatusDto {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

export class CreateSeasonDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(32)
  scope?: string;

  @IsInt()
  @Min(2000)
  @Max(3000)
  year!: number;

  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

export class UpdateSeasonDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(32)
  scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsEnum(SeasonStatusDto)
  status?: SeasonStatusDto;
}