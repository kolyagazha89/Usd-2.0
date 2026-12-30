import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  IsBoolean,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateResultDto {
  @ValidateIf((_object,value)=>value!==undefined)
  @IsString()
  @MaxLength(32)
  scope?:string;
  @IsUUID()
  registrationId!: string;

  @IsUUID()
  registrationClassId!: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  value!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  place?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsBoolean()
  confirmed!: boolean;
}

export class UpdateResultDto {
  @ValidateIf((_object,value)=>value!==undefined)
  @IsString()
  @MaxLength(32)
  scope?:string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  value?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  place?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

/** Plain-text BassRace standings pasted from the measuring program. */
export class PreviewBassRaceTextDto {
  @ValidateIf((_object,value)=>value!==undefined)
  @IsString()
  @MaxLength(32)
  scope?:string;
  @IsUUID() stageId!: string;
  @IsString() @MaxLength(100000) text!: string;
}

export class CommitBassRaceTextDto extends PreviewBassRaceTextDto {
  @IsString() @MaxLength(64) previewHash!: string;
  @IsBoolean() confirmed!: boolean;
}
