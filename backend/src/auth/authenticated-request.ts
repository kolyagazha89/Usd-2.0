import type { Request } from 'express';

export interface AuthenticatedRequest extends Request {
  /** Guard grants self-service fallback without conferring operational RBAC rights. */
  personalAccountAccess?: boolean;
  /** Guard-only verified access-token family/expiry, for transaction-bound authority checks. */
  authenticatedSessionFamilyId?: string;
  authenticatedAccessExpiresAt?: number;
  user: {
    sub: string;
    email?: string;
    role: 'ADMIN' | 'PARTICIPANT';
    /** Fresh DB-backed mode from JwtAuthGuard; internal test actors may omit it. */
    sportAuthorityMode?: 'LEGACY_RU' | 'SCOPED';
    participantId?: string;
    customRoleId?: string;
    customRole?: { id: string; key: string; name: string; permissions: unknown } | null;
  };
}
