import { MediaTargetType as LegacyMediaTargetType } from '../generated/prisma/enums';

// API discriminator, not a new value in the legacy database enum.
// The wire contract remains compatible with existing participant clients.
export const MediaTargetType = {
  ...LegacyMediaTargetType,
  EXTERNAL_ACHIEVEMENT_PROOF: 'EXTERNAL_ACHIEVEMENT_PROOF',
} as const;
export type MediaTargetType = typeof MediaTargetType[keyof typeof MediaTargetType];
