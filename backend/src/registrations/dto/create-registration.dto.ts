import { RegistrationCountry } from '../../generated/prisma/enums';
import { Allow, ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Matches, ValidateIf } from 'class-validator';

export class CreateRegistrationDto {
  @Allow()
  scope?: unknown;
  @IsUUID()
  stageId!: string;

  @IsOptional()
  @IsUUID()
  participantId?: string;

  @IsUUID()
  carId!: string;

  @IsArray()
  @ArrayMinSize(1)
  // 5 per PRIMARY sticker; additional BassRace classes use new numbers.
  // Fine-grained classification and numbering are validated by the service.
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  classIds!: string[];

  @IsOptional()
  @IsUUID()
  configurationVersionId?: string;

  /** Explicit staff acknowledgment of unfilled equipment for these selected classes. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  deferredEquipmentClassIds?: string[];

  @IsOptional()
  @IsBoolean()
  rulesAccepted?: boolean;

  @IsOptional()
  @IsBoolean()
  privacyConsent?: boolean;

  @IsOptional()
  @IsBoolean()
  termsAccepted?: boolean;

  @IsOptional()
  @IsBoolean()
  protocolConsent?: boolean;

  @ValidateIf((_obj,value)=>value!==undefined)
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  @MaxLength(64)
  feeQuoteDigest?: string;

  @IsOptional()
  @IsIn(['PRE_REGISTRATION', 'ON_SITE', 'IMPORT'])
  source?: 'PRE_REGISTRATION' | 'ON_SITE' | 'IMPORT';
}

/** Only a fee estimate. No client amount, currency, policy or source accepted. */
export class RegistrationFeeQuoteDto {
  @Allow()
  scope?:unknown;
  @IsUUID()
  stageId!:string;
  @IsUUID()
  carId!:string;
  @IsOptional()
  @IsUUID()
  participantId?:string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('4',{each:true})
  classIds!:string[];
}

/** Read-only availability scoped to an existing stage visit. */
export class AvailableOnSiteCarsDto {
  @Allow()
  scope?: unknown;
  @IsUUID()
  stageId!: string;

  @IsUUID()
  participantId!: string;
}

/** Gate staff only; does not create an account or assert ownership of an old profile. */
export class CreateOnSiteProfileDto {
  @Allow()
  scope?: unknown;
  @IsBoolean()
  privacyConsent!: boolean;

  @IsBoolean()
  termsAccepted!: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  lastName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  firstName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  middleName?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  brand!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model!: string;

  @IsEnum(RegistrationCountry)
  registrationCountry!: RegistrationCountry;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  registrationNumber!: string;
}

/** Existing finished equipment version for a gate draft before results are entered. */
export class ConfirmOnSiteConfigurationDto {
  @Allow()
  scope?: unknown;
  @IsUUID()
  configurationVersionId!: string;
}

/** An existing historical or USD participant can arrive with a new car. */
export class CreateOnSiteCarDto {
  @Allow()
  scope?: unknown;
  @IsUUID()
  participantId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  brand!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model!: string;

  @IsEnum(RegistrationCountry)
  registrationCountry!: RegistrationCountry;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  registrationNumber!: string;

  @IsBoolean()
  privacyConsent!: boolean;

  @IsBoolean()
  termsAccepted!: boolean;
}
