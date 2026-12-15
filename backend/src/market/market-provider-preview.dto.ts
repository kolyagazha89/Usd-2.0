import { IsIn, IsInt, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';

export class MarketProviderPreviewStartDto {
  @IsIn(['PICKUP','EVENT']) method!: 'PICKUP' | 'EVENT';
  @ValidateIf((_object, value) => value !== null) @IsString() @Matches(/^[a-z0-9_-]{1,128}$/i) eventId!: string | null;
  @IsInt() @Min(1) @Max(100_000_000) expectedTotalMinor!: number;
}

export class MarketProviderPreviewResolveDto {
  @IsIn(['APPROVE','DECLINE']) decision!: 'APPROVE' | 'DECLINE';
}
