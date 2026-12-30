import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  IsString,
  Max,
  MaxLength,
  Matches,
  Min,
  ValidateIf,
} from 'class-validator';

const stageKinds = ['OPENING','REGULAR','FINAL','WINTER_CUP'] as const;
type StageKind = (typeof stageKinds)[number];

export class CreateStageDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(32)
  scope?: string;

  @IsOptional()
  @IsUUID()
  templateStageId?: string;

  /** Compatibility input for older clients. New forms leave it unset. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  stageNumber?: number;

  @IsOptional()
  @IsIn(stageKinds)
  stageKind?: StageKind;

  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsDateString()
  date!: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTimeMsk?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  venue?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED', 'COMPLETED', 'CANCELLED'])
  status?: 'DRAFT' | 'PUBLISHED' | 'COMPLETED' | 'CANCELLED';

  @IsOptional()
  @IsBoolean()
  registrationOpen?: boolean;

  @IsOptional()
  @IsDateString()
  registrationStartsAt?: string;

  @IsOptional()
  @IsDateString()
  registrationEndsAt?: string;

  @IsOptional()
  @IsInt()
  @Min(2000)
  @Max(3000)
  seasonYear?: number;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  seasonName?: string;

  @IsOptional()
  @IsUUID()
  seasonId?: string;
}

export class UpdateStageDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(32)
  scope?: string;

  @IsOptional()
  @IsIn(stageKinds)
  stageKind?: StageKind;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  stageNumber?: number;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTimeMsk?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  venue?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsNumber()
  latitude?: number | null;

  @IsOptional()
  @IsNumber()
  longitude?: number | null;

  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED', 'COMPLETED', 'CANCELLED'])
  status?: 'DRAFT' | 'PUBLISHED' | 'COMPLETED' | 'CANCELLED';

  @IsOptional()
  @IsBoolean()
  registrationOpen?: boolean;

  @IsOptional()
  @IsDateString()
  registrationStartsAt?: string | null;

  @IsOptional()
  @IsDateString()
  registrationEndsAt?: string | null;
}
